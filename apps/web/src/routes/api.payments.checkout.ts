import type { Route } from './+types/api.payments.checkout';
import {
	createIntaSendPayment,
	getIntaSendCheckoutId,
	getIntaSendCheckoutUrl,
	getIntaSendInvoiceId,
} from '@/lib/intasend.server';
import { getSupabaseAdmin, getSupabaseUser, json, readJson } from '@/lib/supabase.server';
import { normalizePhone } from '@/lib/phone.server';

export async function action({ request }: Route.ActionArgs) {
	if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
	const userContext = await getSupabaseUser(request);
	if (userContext.error) return json({ error: 'Sign in before paying for a booking.' }, userContext.error.status ?? 401);
	const user = userContext.data.user;
	const body = await readJson(request);
	const bookingId = typeof body?.bookingId === 'string' ? body.bookingId : '';
	const method = body?.method;
	if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(bookingId) || (method !== 'mpesa_stk' && method !== 'checkout')) {
		return json({ error: 'Choose a booking and a supported payment method.' }, 400);
	}
	if (process.env.INTASEND_TEST_MODE === 'false' && process.env.ESCROW_PAYOUTS_ENABLED !== 'true') {
		return json({ error: 'Live payments are disabled by server configuration.' }, 423);
	}
	if (!process.env.INTASEND_PUBLISHABLE_KEY || !process.env.INTASEND_SECRET_KEY) {
		return json({ error: 'IntaSend is not configured for this environment.' }, 503);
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
			.select('*')
			.eq('booking_id', bookingId)
			.maybeSingle();
		if (existingError) throw existingError;
		if (existing?.status === 'paid') return json({ error: 'This booking is already paid.' }, 409);
		if (existing?.status === 'pending') {
			const checkoutUrl = existing.provider_payload?.checkout_url;
			return json({
				error: 'A payment request is already in progress. Complete it or wait for it to expire.',
				...(typeof checkoutUrl === 'string' ? { paymentUrl: checkoutUrl } : {}),
				invoiceId: existing.provider_invoice_id,
			}, 409);
		}

		const phoneInput = method === 'mpesa_stk' ? body?.phone ?? user.phone : user.phone;
		const phone = normalizePhone(phoneInput);
		if (method === 'mpesa_stk' && !phone) return json({ error: 'Enter a valid phone number for the M-Pesa prompt.' }, 400);
		if (!user.email) return json({ error: 'Add an email address to your account before paying.' }, 400);

		let paymentId = existing?.id as string | undefined;
		if (existing?.status === 'failed') {
			const { error } = await admin.from('payments').update({
				method,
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
				provider: 'intasend',
				method,
				amount_kes: booking.total_kes,
				status: 'pending',
				provider_payload: {},
			}).select('id').single();
			if (error) throw error;
			paymentId = payment.id;
		}
		if (!paymentId) return json({ error: 'Payment intent could not be created.' }, 503);

		try {
			const siteUrl = process.env.SITE_URL || new URL(request.url).origin;
			const result = await createIntaSendPayment(method, {
				bookingId,
				amountKes: booking.total_kes,
				phone: phone || user.phone,
				name: user.full_name || 'AIR H&L Guest',
				email: user.email,
				siteUrl,
			});
			const invoiceId = getIntaSendInvoiceId(result);
			const checkoutId = getIntaSendCheckoutId(result);
			const paymentUrl = getIntaSendCheckoutUrl(result);
			if (!invoiceId || (method === 'checkout' && !paymentUrl)) throw new Error('IntaSend returned an incomplete payment response');
			const { error: updateError } = await admin.from('payments').update({
				provider_invoice_id: invoiceId,
				provider_checkout_id: checkoutId || null,
				provider_payload: paymentUrl ? { checkout_url: paymentUrl } : {},
			}).eq('id', paymentId);
			if (updateError) throw updateError;
			return json({ paymentId, invoiceId, paymentUrl: paymentUrl || null }, 201);
		} catch (error) {
			console.error('IntaSend checkout failed:', error instanceof Error ? error.message : 'Unknown provider error');
			return json({ error: 'The provider response could not be confirmed. Do not retry until payment status is checked.' }, 502);
		}
	} catch (error) {
		console.error('Supabase payment checkout failed:', error instanceof Error ? error.message : 'Unknown error');
		return json({ error: 'Payment information could not be loaded.' }, 503);
	}
}
