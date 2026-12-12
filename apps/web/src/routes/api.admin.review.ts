import type { Route } from './+types/api.admin.review';
import { getSupabaseAdmin, getSupabaseUser, json, readJson } from '@/lib/supabase.server';
import { normalizePhone } from '@/lib/phone.server';

async function authorizeAdmin(request: Request) {
	const userContext = await getSupabaseUser(request);
	if (userContext.error) return { error: json({ error: 'Admin sign-in is required.' }, userContext.error.status ?? 401) };
	if (userContext.data.user.role !== 'admin') return { error: json({ error: 'Admin access required.' }, 403) };
	const adminContext = await getSupabaseAdmin();
	if (adminContext.error || !adminContext.data) return { error: json({ error: 'Admin review service is unavailable.' }, 503) };
	return { admin: adminContext.data, adminUserId: userContext.data.user.id };
}

export async function loader({ request }: Route.LoaderArgs) {
	const authorization = await authorizeAdmin(request);
	if (authorization.error) return authorization.error;
	const admin = authorization.admin;
	try {
		const readAllListings = async () => {
			const rows = [];
			let offset = 0;
			let totalCount = 0;
			const pageSize = 500;
			while (true) {
				const page = await admin.from('listings')
					.select('id,host_id,name,category,city,county,description,photos,status,admin_hold_reason', { count: 'exact' })
					.order('created_at', { ascending: false })
					.range(offset, offset + pageSize - 1);
				if (page.error) throw page.error;
				totalCount = page.count ?? totalCount;
				rows.push(...(page.data || []));
				if (!page.data || page.data.length < pageSize) break;
				offset += page.data.length;
			}
			return { data: rows, count: totalCount, error: null };
		};
		const [verificationResult, listingResult, ownershipResult, payoutResult, verifiedHostsResult, pendingHostsResult] = await Promise.all([
			admin.from('host_verifications').select('id,host_id,document_type,created_at,document_path').eq('status', 'pending').order('created_at'),
			readAllListings(),
			admin.from('listing_ownership_documents').select('listing_id,document_type,document_paths'),
			admin.from('payouts').select('id,booking_id,host_id,amount_kes').eq('status', 'pending').order('created_at'),
			admin.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'host').eq('host_status', 'approved'),
			admin.from('profiles').select('id', { count: 'exact', head: true }).eq('host_status', 'pending'),
		]);
		for (const result of [verificationResult, listingResult, ownershipResult, payoutResult, verifiedHostsResult, pendingHostsResult]) {
			if (result.error) throw result.error;
		}
		const verifications = verificationResult.data || [];
		const listings = listingResult.data || [];
		const payouts = payoutResult.data || [];
		const bookingIds = payouts.map(item => item.booking_id);
		const allHostIds = [...new Set([
			...verifications.map(item => item.host_id),
			...listings.map(item => item.host_id),
			...payouts.map(item => item.host_id),
		])];
		const [hostsResult, bookingsResult] = await Promise.all([
			allHostIds.length
				? admin.from('profiles').select('id,full_name,phone,host_contact_phone,host_payout_phone').in('id', allHostIds)
				: Promise.resolve({ data: [], error: null }),
			bookingIds.length
				? admin.from('bookings').select('id,listing_id,guest_id,check_in,check_out,guests,total_kes,commission_kes').in('id', bookingIds)
				: Promise.resolve({ data: [], error: null }),
		]);
		if (hostsResult.error || bookingsResult.error) throw hostsResult.error || bookingsResult.error;
		const hosts = new Map((hostsResult.data || []).map(host => [host.id, host]));
		const bookings = new Map((bookingsResult.data || []).map(booking => [booking.id, booking]));
		const guestIds = [...new Set((bookingsResult.data || []).map(booking => booking.guest_id))];
		const { data: guestProfiles, error: guestProfilesError } = guestIds.length
			? await admin.from('profiles').select('id,full_name,email,phone').in('id', guestIds)
			: { data: [], error: null };
		if (guestProfilesError) throw guestProfilesError;
		const guests = new Map((guestProfiles || []).map(guest => [guest.id, guest]));
		const listingIds = [...new Set([
			...listings.map(item => item.id),
			...(bookingsResult.data || []).map(item => item.listing_id),
		])];
		const [listingDocsResult, relatedListingsResult] = await Promise.all([
			listingIds.length
				? admin.from('listing_ownership_documents').select('listing_id,document_type,document_paths').in('listing_id', listingIds)
				: Promise.resolve({ data: [], error: null }),
			listingIds.length
				? admin.from('listings').select('id,name').in('id', listingIds)
				: Promise.resolve({ data: [], error: null }),
		]);
		if (listingDocsResult.error || relatedListingsResult.error) throw listingDocsResult.error || relatedListingsResult.error;
		const ownershipDocs = new Map((listingDocsResult.data || []).map(document => [document.listing_id, document]));
		const listingNames = new Map((relatedListingsResult.data || []).map(listing => [listing.id, listing.name]));

		const serializedVerifications = await Promise.all(verifications.map(async item => {
			const { data, error } = await admin.storage.from('host-verification').createSignedUrl(item.document_path, 300);
			if (error) throw error;
			const host = hosts.get(item.host_id);
			return {
				id: item.id,
				host_id: item.host_id,
				document_type: item.document_type,
				created_at: item.created_at,
				contact_phone: host?.host_contact_phone || host?.phone || '',
				document_url: data.signedUrl,
			};
		}));
		const serializedListings = await Promise.all(listings.map(async listing => {
			const proof = ownershipDocs.get(listing.id);
			return {
				id: listing.id,
				host_id: listing.host_id,
				contact_phone: hosts.get(listing.host_id)?.host_contact_phone || hosts.get(listing.host_id)?.phone || '',
				host_name: hosts.get(listing.host_id)?.full_name || '',
				name: listing.name,
				category: listing.category,
				city: listing.city,
				county: listing.county,
				description: listing.description,
				photos: (listing.photos || []).map((path: string) => admin.storage.from('listing-photos').getPublicUrl(path).data.publicUrl),
				status: listing.status,
				admin_hold_reason: listing.admin_hold_reason || '',
				ownership_document_type: proof?.document_type || '',
				ownership_documents: await Promise.all((proof?.document_paths || []).map(async (path: string) => {
					const { data, error } = await admin.storage.from('listing-ownership').createSignedUrl(path, 300);
					if (error) throw error;
					return data.signedUrl;
				})),
			};
		}));
		const serializedPayouts = payouts.map(payout => {
			const booking = bookings.get(payout.booking_id);
			const host = hosts.get(payout.host_id);
			const guest = booking ? guests.get(booking.guest_id) : null;
			return {
				id: payout.id,
				booking_id: payout.booking_id,
				host_id: payout.host_id,
				guest_name: guest?.full_name || '',
				guest_email: guest?.email || '',
				guest_phone: guest?.phone || '',
				host_name: host?.full_name || '',
				payout_phone: host?.host_payout_phone || '',
				listing_name: booking ? listingNames.get(booking.listing_id) || 'Property' : 'Property',
				check_in: booking?.check_in || '',
				check_out: booking?.check_out || '',
				guests: booking?.guests || 0,
				total_kes: booking?.total_kes || 0,
				commission_kes: booking?.commission_kes || 0,
				amount_kes: payout.amount_kes,
			};
		});
		return json({
			verifications: serializedVerifications,
			listings: serializedListings,
			payouts: serializedPayouts,
			stats: {
				totalProperties: listingResult.count || 0,
				verifiedHosts: verifiedHostsResult.count || 0,
				pendingHosts: pendingHostsResult.count || 0,
			},
		});
	} catch (error) {
		console.error('Supabase admin review queue could not be loaded:', error instanceof Error ? error.message : 'Unknown error');
		return json({ error: 'The review queue could not be loaded.' }, 503);
	}
}

export async function action({ request }: Route.ActionArgs) {
	if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
	const authorization = await authorizeAdmin(request);
	if (authorization.error) return authorization.error;
	const admin = authorization.admin;
	const body = await readJson(request);
	const kind = body?.kind;
	const id = typeof body?.id === 'string' ? body.id : '';
	if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(id)) return json({ error: 'Provide a valid record.' }, 400);

	if (kind === 'payout') {
		const reference = typeof body?.reference === 'string' ? body.reference.trim().toUpperCase() : '';
		if (!/^[A-Z0-9-]{4,80}$/.test(reference)) return json({ error: 'Enter a valid M-Pesa transaction reference.' }, 400);
		try {
			const { data: payout, error: payoutError } = await admin.from('payouts')
				.select('id,booking_id,host_id,status')
				.eq('id', id)
				.maybeSingle();
			if (payoutError) throw payoutError;
			if (!payout || payout.status !== 'pending') return json({ error: 'This payout is no longer awaiting payment.' }, 409);
			const { data: booking, error: bookingError } = await admin.from('bookings')
				.select('id,status')
				.eq('id', payout.booking_id)
				.maybeSingle();
			if (bookingError) throw bookingError;
			if (!booking || !['confirmed', 'checked_in', 'checked_out'].includes(booking.status)) {
				return json({ error: 'The booking is not in a state eligible for host payout.' }, 409);
			}
			const { data: paidPayment, error: paymentError } = await admin.from('payments')
				.select('id')
				.eq('booking_id', booking.id)
				.eq('status', 'paid')
				.maybeSingle();
			if (paymentError) throw paymentError;
			if (!paidPayment) return json({ error: 'No confirmed guest payment was found for this booking.' }, 409);
			const { data: host, error: hostError } = await admin.from('profiles')
				.select('host_payout_phone')
				.eq('id', payout.host_id)
				.maybeSingle();
			if (hostError) throw hostError;
			if (!host || !normalizePhone(host.host_payout_phone)) {
				return json({ error: 'The host must save a valid M-Pesa payout number before payment.' }, 409);
			}
			const { data: released, error: updateError } = await admin.from('payouts').update({
				status: 'released',
				provider_reference: reference,
				released_at: new Date().toISOString(),
			}).eq('id', id).eq('status', 'pending').select('id').maybeSingle();
			if (updateError?.code === '23505') return json({ error: 'This M-Pesa reference has already been recorded.' }, 409);
			if (updateError) throw updateError;
			if (!released) return json({ error: 'This payout is no longer awaiting payment.' }, 409);
			return json({ released: true });
		} catch (error) {
			console.error('Supabase host payout confirmation failed:', error instanceof Error ? error.message : 'Unknown error');
			return json({ error: 'The host payout could not be recorded.' }, 503);
		}
	}

	if (kind === 'listing_hold' || kind === 'listing_restore') {
		const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
		if (kind === 'listing_hold' && (reason.length < 10 || reason.length > 1000)) {
			return json({ error: 'Provide a reason between 10 and 1,000 characters.' }, 400);
		}
		try {
			const { error } = kind === 'listing_hold'
				? await admin.rpc('admin_hold_listing', {
					p_listing_id: id,
					p_reason: reason,
					p_admin_id: authorization.adminUserId,
				})
				: await admin.rpc('admin_restore_listing', {
					p_listing_id: id,
					p_admin_id: authorization.adminUserId,
				});
			if (error) throw error;
			return json(kind === 'listing_hold' ? { held: true } : { restored: true });
		} catch (error) {
			console.error('Supabase listing moderation failed:', error instanceof Error ? error.message : 'Unknown error');
			return json({
				error: kind === 'listing_hold'
					? 'The property could not be taken off the guest market. Refresh the dashboard and try again.'
					: 'The property could not be restored to the guest market. Check that the host is still verified and try again.',
			}, 503);
		}
	}

	const decision = body?.decision;
	if ((kind !== 'host_verification' && kind !== 'listing')
		|| (decision !== 'approved' && decision !== 'rejected')) {
		return json({ error: 'Provide a record and a valid decision.' }, 400);
	}
	try {
		if (kind === 'host_verification') {
			const { data: verification, error: verificationError } = await admin.from('host_verifications')
				.select('id,host_id,status')
				.eq('id', id)
				.maybeSingle();
			if (verificationError) throw verificationError;
			if (!verification || verification.status !== 'pending') return json({ error: 'This document was already reviewed.' }, 409);
			const { error: updateError } = await admin.from('host_verifications')
				.update({ status: decision })
				.eq('id', id)
				.eq('status', 'pending');
			if (updateError) throw updateError;
			const { data: documents, error: documentsError } = await admin.from('host_verifications')
				.select('document_type,status')
				.eq('host_id', verification.host_id);
			if (documentsError) throw documentsError;
			const approvedTypes = new Set((documents || []).filter(item => item.status === 'approved').map(item => item.document_type));
			const hasIdentity = approvedTypes.has('national_id') || approvedTypes.has('passport');
			const hostApproved = hasIdentity && approvedTypes.has('selfie')
				&& (approvedTypes.has('ownership') || approvedTypes.has('lease'));
			const anyRejected = (documents || []).some(item => item.status === 'rejected');
			const hostStatus = hostApproved ? 'approved' : anyRejected ? 'rejected' : 'pending';
			const { error: profileError } = await admin.from('profiles').update({
				role: hostApproved ? 'host' : 'guest',
				host_status: hostStatus,
			}).eq('id', verification.host_id);
			if (profileError) throw profileError;
			if (hostApproved) {
				const { data: profile, error: loadError } = await admin.from('profiles').select('full_name').eq('id', verification.host_id).single();
				if (loadError) throw loadError;
				const { error: hostProfileError } = await admin.from('host_profiles').upsert({
					host_id: verification.host_id,
					display_name: profile.full_name,
				}, { onConflict: 'host_id' });
				if (hostProfileError) throw hostProfileError;
			}
			return json({ reviewed: true, hostApproved });
		}

		const { data: listing, error: listingError } = await admin.from('listings')
			.select('id,host_id,status,photos,admin_hold_reason')
			.eq('id', id)
			.maybeSingle();
		if (listingError) throw listingError;
		if (!listing || listing.status !== 'pending_review') return json({ error: 'This property is not awaiting review.' }, 409);
		if (listing.admin_hold_reason) return json({ error: 'This property is on an admin hold and cannot be published from the review queue.' }, 409);
		if (decision === 'approved') {
			const { data: host, error: hostError } = await admin.from('profiles').select('host_status').eq('id', listing.host_id).single();
			if (hostError) throw hostError;
			if (host.host_status !== 'approved') return json({ error: 'The property owner must be verified before publication.' }, 409);
			if ((listing.photos || []).length < 5) return json({ error: 'A property needs at least five photos before approval.' }, 400);
		}
		const { error: updateError } = await admin.from('listings')
			.update({ status: decision === 'approved' ? 'published' : 'rejected' })
			.eq('id', id)
			.eq('status', 'pending_review');
		if (updateError) throw updateError;
		return json({ reviewed: true });
	} catch (error) {
		console.error('Supabase admin review action failed:', error instanceof Error ? error.message : 'Unknown error');
		return json({ error: 'Review decision could not be saved.' }, 503);
	}
}
