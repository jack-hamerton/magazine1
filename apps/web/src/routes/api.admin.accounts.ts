import { timingSafeEqual } from 'node:crypto';
import type { Route } from './+types/api.admin.accounts';
import { normalizePhone } from '@/lib/phone.server';
import { getSupabaseAdmin, getSupabaseUser, json, readJson } from '@/lib/supabase.server';
type AccountInput = { fullName: string; phone: string; email: string; password: string };

function parseAccountInput(body: Record<string, unknown> | null): AccountInput | null {
	const fullName = typeof body?.fullName === 'string' ? body.fullName.trim() : '';
	const phone = normalizePhone(body?.phone);
	const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
	const password = typeof body?.password === 'string' ? body.password : '';
	if (fullName.length < 2 || fullName.length > 120 || !phone
		|| !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
		|| password.length < 10 || password.length > 72) return null;
	return { fullName, phone, email, password };
}

function matchesBootstrapSecret(value: unknown) {
	const configured = process.env.ADMIN_BOOTSTRAP_SECRET || '';
	if (configured.length < 32 || typeof value !== 'string') return false;
	const expected = Buffer.from(configured, 'utf8');
	const supplied = Buffer.from(value, 'utf8');
	return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

async function removeBootstrapClaim(admin: NonNullable<Awaited<ReturnType<typeof getSupabaseAdmin>>['data']>) {
	try {
		await admin.from('admin_bootstrap_claims').delete().eq('key', 'first-admin');
	} catch (error) {
		console.error('Failed to release Supabase admin bootstrap claim:', error instanceof Error ? error.message : 'Unknown error');
	}
}

export async function loader() {
	if (!process.env.ADMIN_BOOTSTRAP_SECRET || process.env.ADMIN_BOOTSTRAP_SECRET.length < 32) {
		return json({ bootstrapAvailable: false, bootstrapConfigured: false });
	}
	const adminContext = await getSupabaseAdmin();
	if (adminContext.error || !adminContext.data) return json({ error: 'Admin account service is unavailable.' }, 503);
	try {
		const [admins, claims] = await Promise.all([
			adminContext.data.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'admin'),
			adminContext.data.from('admin_bootstrap_claims').select('key').eq('key', 'first-admin').maybeSingle(),
		]);
		if (admins.error || claims.error) throw admins.error || claims.error;
		return json({ bootstrapAvailable: admins.count === 0 && !claims.data, bootstrapConfigured: true });
	} catch (error) {
		console.error('Supabase admin bootstrap status could not be loaded:', error instanceof Error ? error.message : 'Unknown error');
		return json({ error: 'Admin account setup is unavailable until the database migration has been applied.' }, 503);
	}
}

export async function action({ request }: Route.ActionArgs) {
	if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
	const body = await readJson(request);
	if (!body) return json({ error: 'Invalid request body.' }, 400);
	const action = body.action;
	if (action !== 'bootstrap' && action !== 'create') return json({ error: 'Unsupported admin account action.' }, 400);
	if (action === 'bootstrap' && !matchesBootstrapSecret(body.bootstrapSecret)) {
		return json({ error: 'The setup code is invalid.' }, 403);
	}
	if (action === 'create') {
		const userContext = await getSupabaseUser(request);
		if (userContext.error) return json({ error: 'Sign in as an admin to create accounts.' }, userContext.error.status ?? 401);
		if (userContext.data.user.role !== 'admin') return json({ error: 'Admin access required.' }, 403);
	}
	const account = parseAccountInput(body);
	if (!account) {
		return json({ error: 'Enter a name, international phone number, valid email, and password between 10 and 72 characters.' }, 400);
	}
	const adminContext = await getSupabaseAdmin();
	if (adminContext.error || !adminContext.data) return json({ error: 'Admin account service is unavailable.' }, 503);
	const admin = adminContext.data;

	if (action === 'bootstrap') {
		let claimAcquired = false;
		let createdUserId = '';
		try {
			const [admins, existingPhone, existingEmail] = await Promise.all([
				admin.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'admin'),
				admin.from('profiles').select('id').eq('phone', account.phone).maybeSingle(),
				admin.from('profiles').select('id').eq('email', account.email).maybeSingle(),
			]);
			if (admins.error || existingPhone.error || existingEmail.error) throw admins.error || existingPhone.error || existingEmail.error;
			if (admins.count) {
				return json({ error: 'First-admin setup has already been used. Sign in with an admin account.' }, 409);
			}
			if (existingPhone.data || existingEmail.data) return json({ error: 'An account already uses that phone or email address.' }, 409);
			const { error: claimError } = await admin.from('admin_bootstrap_claims').insert({ key: 'first-admin' });
			if (claimError?.code === '23505') return json({ error: 'First-admin setup has already been used. Sign in with an admin account.' }, 409);
			if (claimError) throw claimError;
			claimAcquired = true;
			const { data: created, error: createError } = await admin.auth.admin.createUser({
				email: account.email,
				password: account.password,
				email_confirm: true,
				user_metadata: { full_name: account.fullName, phone: account.phone, email_verified: true },
			});
			if (createError || !created.user) throw createError || new Error('Supabase did not return the new admin user.');
			createdUserId = created.user.id;
			const { error: profileError } = await admin.from('profiles').update({
				role: 'admin',
				email_verified: true,
			}).eq('id', createdUserId);
			if (profileError) throw profileError;
			const { data: signedIn, error: signInError } = await admin.auth.signInWithPassword({
				email: account.email,
				password: account.password,
			});
			if (signInError || !signedIn.session) throw signInError || new Error('Could not sign in the first admin.');
			const { data: record, error: profileLoadError } = await admin.from('profiles').select('*').eq('id', createdUserId).single();
			if (profileLoadError) throw profileLoadError;
			return json({
				access_token: signedIn.session.access_token,
				refresh_token: signedIn.session.refresh_token,
				record,
			}, 201);
		} catch (error) {
			console.error('Supabase admin bootstrap failed:', error instanceof Error ? error.message : 'Unknown error');
			if (createdUserId) await admin.auth.admin.deleteUser(createdUserId);
			if (claimAcquired) await removeBootstrapClaim(admin);
			return json({ error: 'First-admin setup could not be completed. Verify the account details and try again.' }, 503);
		}
	}

	try {
		const [existingPhone, existingEmail] = await Promise.all([
			admin.from('profiles').select('id').eq('phone', account.phone).maybeSingle(),
			admin.from('profiles').select('id').eq('email', account.email).maybeSingle(),
		]);
		if (existingPhone.error || existingEmail.error) throw existingPhone.error || existingEmail.error;
		if (existingPhone.data || existingEmail.data) return json({ error: 'An account already uses that phone or email address.' }, 409);
		const { data: created, error: createError } = await admin.auth.admin.createUser({
			email: account.email,
			password: account.password,
			email_confirm: true,
			user_metadata: { full_name: account.fullName, phone: account.phone, email_verified: true },
		});
		if (createError || !created.user) throw createError || new Error('Supabase did not return the admin user.');
		const { error: profileError } = await admin.from('profiles').update({
			role: 'admin',
			email_verified: true,
		}).eq('id', created.user.id);
		if (profileError) {
			await admin.auth.admin.deleteUser(created.user.id);
			throw profileError;
		}
		return json({ created: true }, 201);
	} catch (error) {
		console.error('Supabase admin account creation failed:', error instanceof Error ? error.message : 'Unknown error');
		return json({ error: 'Admin account could not be created. Check the email and phone number, then try again.' }, 409);
	}
}
