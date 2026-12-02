import type { Route } from './+types/api.bookings';
import { getSupabaseAdmin, getSupabaseUser, json, readJson } from '@/lib/supabase.server';

const isValidDate = (value: string) => {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
	const date = new Date(`${value}T00:00:00Z`);
	return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
};
const kenyaToday = () => new Intl.DateTimeFormat('en-CA', {
	timeZone: 'Africa/Nairobi',
	year: 'numeric',
	month: '2-digit',
	day: '2-digit',
}).format(new Date());

export async function action({ request }: Route.ActionArgs) {
	if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
	const userContext = await getSupabaseUser(request);
	if (userContext.error) return json({ error: 'Sign in and verify your email before booking.' }, userContext.error.status ?? 401);
	const user = userContext.data.user;
	if (!user.email_verified || user.role === 'admin') return json({ error: 'A verified guest account is required to book.' }, 403);
	const body = await readJson(request);
	const listingId = typeof body?.listingId === 'string' ? body.listingId : '';
	const checkIn = typeof body?.checkIn === 'string' ? body.checkIn : '';
	const checkOut = typeof body?.checkOut === 'string' ? body.checkOut : '';
	const guests = Number(body?.guests);
	if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(listingId) || !isValidDate(checkIn) || !isValidDate(checkOut)
		|| checkIn < kenyaToday() || checkOut <= checkIn || !Number.isInteger(guests) || guests < 1 || guests > 50) {
		return json({ error: 'Choose a property, valid future dates, and a guest count.' }, 400);
	}

	const adminContext = await getSupabaseAdmin();
	if (adminContext.error || !adminContext.data) return json({ error: 'Booking service is temporarily unavailable.' }, 503);
	const { data, error } = await adminContext.data.rpc('create_booking', {
		p_listing_id: listingId,
		p_guest_id: user.id,
		p_check_in: checkIn,
		p_check_out: checkOut,
		p_guests: guests,
	});
	if (error) {
		const code = error.message;
		if (code.includes('dates_unavailable')) return json({ error: 'Those dates are no longer available.' }, 409);
		if (code.includes('listing_unavailable')) return json({ error: 'This stay is no longer available.' }, 409);
		if (code.includes('cannot_book_own_listing')) return json({ error: 'Hosts cannot book their own property.' }, 400);
		if (code.includes('guest_limit_exceeded')) return json({ error: 'Guest count is outside the property limit.' }, 400);
		if (code.includes('booking_too_long')) return json({ error: 'A booking cannot exceed 365 nights.' }, 400);
		if (code.includes('invalid_booking')) return json({ error: 'Choose valid future dates and a guest count.' }, 400);
		console.error('Supabase booking RPC failed:', error.message);
		return json({ error: 'The booking could not be created.' }, 503);
	}
	const booking = Array.isArray(data) ? data[0] : data;
	if (!booking?.id) return json({ error: 'The booking could not be created.' }, 503);
	return json({
		booking: {
			id: booking.id,
			total_kes: booking.total_kes,
			nights: booking.nights,
			guests: booking.guests,
		},
	}, 201);
}
