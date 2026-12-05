import { getSupabaseAdmin, json } from '@/lib/supabase.server';
import { queryStkPush, type StkPushStatus } from '@/lib/daraja.server';

export async function reconcileDarajaPayment(checkoutRequestId: string) {
	const adminContext = await getSupabaseAdmin();
	if (adminContext.error || !adminContext.data) return json({ error: 'Payment service is not configured.' }, 503);
	const admin = adminContext.data;
	const { data: payment, error: paymentError } = await admin.from('payments')
		.select('id,booking_id,amount_kes,status')
		.eq('provider', 'daraja')
		.eq('provider_checkout_id', checkoutRequestId)
		.maybeSingle();
	if (paymentError) return json({ error: 'Payment status is temporarily unavailable.' }, 503);
	if (!payment) return json({ error: 'Payment reference not found.' }, 404);
	if (payment.status === 'paid') return json({ paid: true, state: 'paid' });
	if (payment.status === 'failed') return json({ paid: false, state: 'failed' });

	let providerStatus: StkPushStatus;
	try {
		providerStatus = await queryStkPush(checkoutRequestId);
	} catch (error) {
		console.error('Daraja STK status query failed:', error instanceof Error ? error.message : 'Unknown provider error');
		return json({ error: 'Payment status is temporarily unavailable.' }, 502);
	}
	if (providerStatus.state === 'pending') return json({ paid: false, state: 'pending' });
	if (providerStatus.state === 'failed') {
		const { error } = await admin.from('payments').update({ status: 'failed' })
			.eq('id', payment.id)
			.eq('status', 'pending');
		if (error) return json({ error: 'Payment status is temporarily unavailable.' }, 503);
		return json({ paid: false, state: 'failed' });
	}

	const { data: result, error } = await admin.rpc('finalize_daraja_payment', {
		p_checkout_request_id: checkoutRequestId,
		p_amount_kes: payment.amount_kes,
		p_currency: 'KES',
	});
	if (error) {
		console.error('Supabase Daraja payment reconciliation failed:', error.message);
		return json({ error: 'Payment was received, but booking confirmation requires support review.' }, 503);
	}
	if (result === 'paid') return json({ paid: true, state: 'paid' });
	if (result === 'paid_requires_support') {
		console.error('Paid Daraja payment requires booking support review:', payment.booking_id);
		return json({ error: 'Payment was received, but the booking requires support review.' }, 503);
	}
	if (result === 'amount_mismatch') {
		console.error('Daraja payment amount or currency did not match:', payment.booking_id);
		return json({ error: 'The payment details do not match this booking. Contact support.' }, 409);
	}
	return json({ error: 'Payment reference not found.' }, 404);
}
