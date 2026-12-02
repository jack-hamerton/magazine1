import type { Route } from './+types/api.reviews';
import { getSupabaseAdmin, getSupabaseUser, json, readJson } from '@/lib/supabase.server';

const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(value);
const scoreKeys = ['cleanliness', 'security', 'communication', 'value_for_money', 'location'] as const;

export async function loader({ request }: Route.LoaderArgs) {
	const bookingId = new URL(request.url).searchParams.get('bookingId') || '';
	if (!isUuid(bookingId)) return json({ error: 'A valid booking is required.' }, 400);
	const userContext = await getSupabaseUser(request);
	if (userContext.error) return json({ error: 'Sign in to review this booking.' }, userContext.error.status ?? 401);
	const adminContext = await getSupabaseAdmin();
	if (adminContext.error || !adminContext.data) return json({ error: 'Review service is temporarily unavailable.' }, 503);
	const admin = adminContext.data;
	try {
		const { data: booking, error: bookingError } = await admin.from('bookings')
			.select('id,listing_id,guest_id,status')
			.eq('id', bookingId)
			.maybeSingle();
		if (bookingError) throw bookingError;
		if (!booking) return json({ error: 'Booking not found.' }, 404);
		const { data: listing, error: listingError } = await admin.from('listings')
			.select('host_id')
			.eq('id', booking.listing_id)
			.single();
		if (listingError) throw listingError;
		if (booking.guest_id !== userContext.data.user.id && listing.host_id !== userContext.data.user.id) {
			return json({ error: 'You are not part of this booking.' }, 403);
		}
		if (booking.status !== 'checked_out') return json({ targetId: '', submitted: false });
		const { data: existing, error: existingError } = await admin.from('review_submissions')
			.select('reviewee_id')
			.eq('booking_id', bookingId)
			.eq('reviewer_id', userContext.data.user.id)
			.maybeSingle();
		if (existingError) throw existingError;
		if (existing) return json({ targetId: existing.reviewee_id, submitted: true });
		return json({
			targetId: booking.guest_id === userContext.data.user.id ? listing.host_id : booking.guest_id,
			submitted: false,
		});
	} catch (error) {
		console.error('Supabase booking review state could not be loaded:', error instanceof Error ? error.message : 'Unknown error');
		return json({ error: 'Review options could not be loaded.' }, 503);
	}
}

export async function action({ request }: Route.ActionArgs) {
	if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
	const userContext = await getSupabaseUser(request);
	if (userContext.error) return json({ error: 'Sign in to submit a review.' }, userContext.error.status ?? 401);
	const body = await readJson(request);
	const bookingId = typeof body?.bookingId === 'string' ? body.bookingId : '';
	const revieweeId = typeof body?.revieweeId === 'string' ? body.revieweeId : '';
	const rating = Number(body?.rating);
	const reviewBody = typeof body?.body === 'string' ? body.body.trim() : '';
	const scores = body?.scores && typeof body.scores === 'object' && !Array.isArray(body.scores)
		? body.scores as Record<string, unknown>
		: {};
	if (!isUuid(bookingId) || !isUuid(revieweeId) || !Number.isInteger(rating) || rating < 1 || rating > 5 || reviewBody.length > 3000) {
		return json({ error: 'Provide a valid rating and review.' }, 400);
	}
	const normalizedScores: Record<string, number | null> = {};
	for (const key of scoreKeys) {
		const value = scores[key];
		if (value === null || value === undefined || value === '') normalizedScores[key] = null;
		else if (Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 5) normalizedScores[key] = Number(value);
		else return json({ error: 'Review category ratings must be between 1 and 5.' }, 400);
	}
	const adminContext = await getSupabaseAdmin();
	if (adminContext.error || !adminContext.data) return json({ error: 'Review service is temporarily unavailable.' }, 503);
	const { error } = await adminContext.data.rpc('submit_stay_review', {
		p_booking_id: bookingId,
		p_reviewer_id: userContext.data.user.id,
		p_reviewee_id: revieweeId,
		p_rating: rating,
		p_cleanliness: normalizedScores.cleanliness,
		p_security: normalizedScores.security,
		p_communication: normalizedScores.communication,
		p_value_for_money: normalizedScores.value_for_money,
		p_location: normalizedScores.location,
		p_body: reviewBody,
	});
	if (error) {
		if (error.code === '23505') return json({ error: 'You have already reviewed this stay.' }, 409);
		if (error.message.includes('booking_not_reviewable')) return json({ error: 'Only completed stays can be reviewed.' }, 409);
		if (error.message.includes('not_booking_participant') || error.message.includes('invalid_review_target')) {
			return json({ error: 'This review target does not match the booking.' }, 403);
		}
		console.error('Supabase review submission failed:', error.message);
		return json({ error: 'Your review could not be submitted. Please try again.' }, 503);
	}
	return json({ submitted: true }, 201);
}
