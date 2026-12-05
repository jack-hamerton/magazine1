import type { Route } from './+types/api.payments.checkout';
import { assertDarajaConfiguration, DarajaAuthorizationError, requestStkPush } from '@/lib/daraja.server';
import { getSupabaseAdmin, getSupabaseUser, json, readJson } from '@/lib/supabase.server';
import { normalizePhone } from '@/lib/phone.server';

export async function action({ request }: Route.ActionArgs) {
	if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
	const userContext = await getSupabaseUser(request);
	if (userContext.error) return json({ error: 'Sign in before paying for a booking.' }, userContext.error.status ?? 401);
	const user = userContext.data.user;
	const body = await readJson(request);
	const bookingId = typeof body?.bookingId === 'string' ? body.bookingId : '';
	if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(bookingId)) {
		return json({ error: 'Choose a valid booking before paying.' }, 400);
	}
	if (process.env.DARAJA_TEST_MODE === 'false' && process.env.ESCROW_PAYOUTS_ENABLED !== 'true') {
		return json({ error: 'Live payments are disabled by server configuration.' }, 423);
	}
	try {
		assertDarajaConfiguration();
	} catch (error) {
		console.error('Daraja configuration is invalid:', error instanceof Error ? error.message : 'Unknown configuration error');
		return json({ error: 'Daraja M-Pesa is not configured for this environment.' }, 503);
	}
	const phone = normalizePhone(body?.phone ?? user.phone);
	if (!phone || !/^\+254[17]\d{8}$/.test(phone)) {
		return json({ error: 'Enter a valid Kenyan M-Pesa phone number.' }, 400);
	}
	const adminContext = await getSupabaseAdmin();
	if (adminContext.error || !adminContext.data) return json({ error: 'Payment service is temporarily unavailable.' }, 503);
	const admin = adminContext.data;

	try {
		const { data: booking, error: bookingError } = await admin.from('bookings')
			.select('id,guest_id,status,payment_expires_at,total_kes')
			.eq('id', bookingId)
			.maybeSingle();
		if (bookingError) throw bookingError;
		if (!booking || booking.guest_id !== user.id) return json({ error: 'Booking not found.' }, 404);
		if (booking.status !== 'pending_payment' || Date.parse(booking.payment_expires_at) <= Date.now()) {
			return json({ error: 'This booking is no longer awaiting payment.' }, 409);
		}
		const { data: existing, error: existingError } = await admin.from('payments')
			.select('id,status,provider,provider_checkout_id')
			.eq('booking_id', bookingId)
			.maybeSingle();
		if (existingError) throw existingError;
		if (existing?.status === 'paid') return json({ error: 'This booking is already paid.' }, 409);
		if (existing?.status === 'pending') {
			if (existing.provider !== 'daraja') {
				return json({ error: 'A payment with the previous provider is still pending. Contact support before trying again.' }, 409);
			}
			return json({
				error: 'A payment request is already in progress. Complete it or wait for it to expire.',
				paymentId: existing.id,
				pending: true,
			}, 409);
		}
		if (existing && existing.provider !== 'daraja') {
			return json({ error: 'This booking has a previous payment attempt that needs support review.' }, 409);
		}

		let paymentId = existing?.id as string | undefined;
		if (existing?.status === 'failed') {
			const { error } = await admin.from('payments').update({
				provider: 'daraja',
				method: 'mpesa_stk',
				status: 'pending',
				amount_kes: booking.total_kes,
				provider_invoice_id: null,
				provider_checkout_id: null,
				provider_payload: {},
			}).eq('id', existing.id);
			if (error) throw error;
		} else {
			const { data: payment, error } = await admin.from('payments').insert({
				booking_id: bookingId,
				provider: 'daraja',
				method: 'mpesa_stk',
				amount_kes: booking.total_kes,
				status: 'pending',
				provider_payload: {},
			}).select('id').single();
			if (error) throw error;
			paymentId = payment.id;
		}
		if (!paymentId) return json({ error: 'Payment intent could not be created.' }, 503);

		try {
			const result = await requestStkPush({
				bookingId,
				amountKes: booking.total_kes,
				phone,
			});
			if (!result.accepted) {
				const { error } = await admin.from('payments').update({ status: 'failed' }).eq('id', paymentId).eq('status', 'pending');
				if (error) throw error;
				return json({ error: 'Daraja could not start the M-Pesa prompt. Check the phone number and try again.' }, 502);
			}
			const { error: updateError } = await admin.from('payments').update({
				provider_checkout_id: result.checkoutRequestId,
				provider_payload: { merchant_request_id: result.merchantRequestId },
			}).eq('id', paymentId);
			if (updateError) throw updateError;
			return json({ paymentId, customerMessage: result.customerMessage || null }, 201);
		} catch (error) {
			if (error instanceof DarajaAuthorizationError) {
				const { error: updateError } = await admin.from('payments').update({ status: 'failed' })
					.eq('id', paymentId)
					.eq('status', 'pending');
				if (updateError) {
					console.error('Failed to release Daraja payment attempt:', updateError.message);
					return json({ error: 'Payment setup could not be completed. Contact support before retrying.' }, 503);
				}
				return json({ error: 'Daraja could not authorize this payment. Please contact support.' }, 503);
			}
			console.error('Daraja STK Push failed:', error instanceof Error ? error.message : 'Unknown provider error');
			return json({ error: 'The M-Pesa request could not be confirmed. Check your phone and payment status before retrying.' }, 502);
		}
	} catch (error) {
		console.error('Supabase payment checkout failed:', error instanceof Error ? error.message : 'Unknown error');
		return json({ error: 'Payment information could not be loaded.' }, 503);
	}
}
