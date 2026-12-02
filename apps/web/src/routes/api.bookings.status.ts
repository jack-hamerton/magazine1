import type { Route } from './+types/api.bookings.status';
import { getSupabaseAdmin, getSupabaseUser, json, readJson } from '@/lib/supabase.server';

export async function action({ request }: Route.ActionArgs) {
	if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
	const userContext = await getSupabaseUser(request);
	if (userContext.error) return json({ error: 'Sign in to update this booking.' }, userContext.error.status ?? 401);
	const body = await readJson(request);
	const bookingId = typeof body?.bookingId === 'string' ? body.bookingId : '';
	const nextStatus = body?.status;
	if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(bookingId) || (nextStatus !== 'checked_in' && nextStatus !== 'checked_out')) {
		return json({ error: 'Choose a valid booking update.' }, 400);
	}

	const adminContext = await getSupabaseAdmin();
	if (adminContext.error || !adminContext.data) return json({ error: 'Booking service is temporarily unavailable.' }, 503);
	const admin = adminContext.data;
	try {
		const { data: booking, error } = await admin.from('bookings')
			.select('id,guest_id,check_in,check_out,status')
			.eq('id', bookingId)
			.maybeSingle();
		if (error) throw error;
		if (!booking) return json({ error: 'Booking not found.' }, 404);
		if (booking.guest_id !== userContext.data.user.id) return json({ error: 'Only the booking guest can confirm check-in or checkout.' }, 403);
		if (nextStatus === 'checked_in') {
			const today = new Intl.DateTimeFormat('en-CA', {
				timeZone: 'Africa/Nairobi',
				year: 'numeric',
				month: '2-digit',
				day: '2-digit',
			}).format(new Date());
			if (booking.status !== 'confirmed' || today < booking.check_in || today >= booking.check_out) {
				return json({ error: 'Check-in can only be confirmed during the reserved stay.' }, 409);
			}
		} else if (booking.status !== 'checked_in') {
			return json({ error: 'Only a checked-in booking can be checked out.' }, 409);
		}
		const { data: updated, error: updateError } = await admin.from('bookings')
			.update({ status: nextStatus })
			.eq('id', booking.id)
			.eq('status', booking.status)
			.select('id')
			.maybeSingle();
		if (updateError) throw updateError;
		if (!updated) return json({ error: 'This booking has already changed. Refresh and try again.' }, 409);
		return json({ status: nextStatus });
	} catch (error) {
		console.error('Supabase booking status update failed:', error instanceof Error ? error.message : 'Unknown error');
		return json({ error: 'Booking status could not be updated.' }, 503);
	}
}
