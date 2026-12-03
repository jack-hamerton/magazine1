import type { Route } from './+types/api.host.apply';
import { getSupabaseAdmin, getSupabaseUser, json } from '@/lib/supabase.server';
import { normalizePhone } from '@/lib/phone.server';

const requiredFiles = ['nationalId', 'selfie', 'ownership'] as const;
const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

export async function action({ request }: Route.ActionArgs) {
	if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
	let userContext: Awaited<ReturnType<typeof getSupabaseUser>>;
	try {
		userContext = await getSupabaseUser(request);
	} catch (error) {
		console.error('Supabase host application authentication failed:', error instanceof Error ? error.message : 'Unknown error');
		return json({ error: 'Host verification is temporarily unavailable. Please refresh and try again.' }, 503);
	}
	if (userContext.error) {
		const status = userContext.error.status ?? 401;
		return json({
			error: status === 503 ? 'Host verification is temporarily unavailable. Please try again later.' : 'Sign in to apply as a host.',
		}, status);
	}
	const user = userContext.data.user;
	if (!user.email_verified) return json({ error: 'Verify your email address before applying as a host.' }, 403);
	if (user.host_status === 'approved' || user.host_status === 'pending') {
		return json({ error: 'A host application is already active for this account.' }, 409);
	}
	if (user.host_status === 'suspended') return json({ error: 'Host access is suspended. Contact AIR H&L support.' }, 403);

	let form: FormData;
	try {
		form = await request.formData();
	} catch (error) {
		console.error('Host verification form parsing failed:', error instanceof Error ? error.message : 'Unknown error');
		return json({ error: 'The uploaded documents could not be read. Check the files and try again.' }, 400);
	}
	const contactPhone = normalizePhone(form.get('contactPhone'));
	if (!contactPhone) return json({ error: 'Enter an international phone number where AIR H&L administrators can contact you.' }, 400);
	const payoutPhone = normalizePhone(form.get('payoutPhone'));
	if (!payoutPhone) return json({ error: 'Enter an international M-Pesa payout phone number.' }, 400);
	const ownershipType = form.get('ownershipType') === 'lease' ? 'lease' : 'ownership';
	const documentTypes = new Map([
		['nationalId', 'national_id'],
		['selfie', 'selfie'],
		['ownership', ownershipType],
		['kraPin', 'kra_pin'],
	]);
	const uploads = [...documentTypes].flatMap(([field, documentType]) => {
		const value = form.get(field);
		return value instanceof File && value.size > 0 ? [{ documentType, file: value }] : [];
	});
	if (requiredFiles.some(field => !uploads.some(upload => upload.file === form.get(field)))
		|| uploads.some(upload => upload.file.size > 10 * 1024 * 1024 || !allowedTypes.has(upload.file.type))) {
		return json({ error: 'Upload your ID, selfie, and proof of ownership or lease. Files must be JPG, PNG, WebP, or PDF under 10 MB.' }, 400);
	}

	const adminContext = await getSupabaseAdmin();
	if (adminContext.error || !adminContext.data) return json({ error: 'Host verification service is unavailable.' }, 503);
	const admin = adminContext.data;
	const uploadedPaths: string[] = [];
	let documentsInserted = false;
	try {
		const rows = [];
		for (const upload of uploads) {
			const extension = upload.file.name.split('.').pop()?.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin';
			const path = `${user.id}/${crypto.randomUUID()}.${extension}`;
			const { error: uploadError } = await admin.storage.from('host-verification').upload(path, upload.file, {
				contentType: upload.file.type,
				upsert: false,
			});
			if (uploadError) throw uploadError;
			uploadedPaths.push(path);
			rows.push({ host_id: user.id, document_type: upload.documentType, document_path: path, status: 'pending' });
		}
		const { error: insertError } = await admin.from('host_verifications').insert(rows);
		if (insertError) throw insertError;
		documentsInserted = true;
		const { error: profileError } = await admin.from('profiles').update({
			host_status: 'pending',
			host_contact_phone: contactPhone,
			host_payout_phone: payoutPhone,
		}).eq('id', user.id);
		if (profileError) throw profileError;
		return json({ submitted: true }, 201);
	} catch (error) {
		if (documentsInserted) {
			const { error: deleteError } = await admin.from('host_verifications').delete()
				.eq('host_id', user.id)
				.in('document_path', uploadedPaths);
			if (deleteError) console.error('Host verification record cleanup failed:', deleteError.message);
		}
		if (uploadedPaths.length) {
			const { error: cleanupError } = await admin.storage.from('host-verification').remove(uploadedPaths);
			if (cleanupError) console.error('Host verification file cleanup failed:', cleanupError.message);
		}
		console.error('Supabase host verification submission failed:', error instanceof Error ? error.message : 'Unknown error');
		return json({ error: 'Your verification documents could not be submitted.' }, 503);
	}
}
