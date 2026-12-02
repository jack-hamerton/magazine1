import type { Route } from './+types/api.payments.intasend-webhook';
import { fetchIntaSendPaymentStatus, isIntaSendPaymentComplete } from '@/lib/intasend.server';
import { getSupabaseAdmin, getSupabaseUser, json, readJson } from '@/lib/supabase.server';

async function reconcile(invoiceId: string) {
	const adminContext = await getSupabaseAdmin();
	if (adminContext.error || !adminContext.data) return json({ error: 'Payment service is not configured.' }, 503);
	const admin = adminContext.data;
	const { data: payment, error: paymentError } = await admin.from('payments')
		.select('id,booking_id,amount_kes,status')
		.eq('provider_invoice_id', invoiceId)
		.maybeSingle();
	if (paymentError) return json({ error: 'Payment status is temporarily unavailable.' }, 503);
	if (!payment) return json({ error: 'Payment reference not found.' }, 404);

	if (payment.status !== 'paid') {
		const providerStatus = await fetchIntaSendPaymentStatus(invoiceId);
		if (!isIntaSendPaymentComplete(providerStatus, payment.amount_kes)) {
			const state = providerStatus.invoice?.state || providerStatus.invoice?.status || providerStatus.state || providerStatus.status;
			return json({ paid: false, state: typeof state === 'string' ? state : 'pending' });
		}
	}

	const { data: result, error } = await admin.rpc('finalize_intasend_payment', {
		p_invoice_id: invoiceId,
		p_amount_kes: payment.amount_kes,
		p_currency: 'KES',
	});
	if (error) {
		console.error('Supabase payment reconciliation failed:', error.message);
		return json({ error: 'Payment was received, but booking confirmation requires support review.' }, 503);
	}
	if (result === 'paid') return json({ paid: true });
	if (result === 'paid_requires_support') {
		console.error('Paid IntaSend invoice requires booking support review:', payment.booking_id);
		return json({ error: 'Payment was received, but the booking requires support review.' }, 503);
	}
	if (result === 'amount_mismatch') {
		console.error('IntaSend payment amount or currency did not match:', payment.booking_id);
		return json({ error: 'The payment details do not match this booking. Contact support.' }, 409);
	}
	return json({ error: 'Payment reference not found.' }, 404);
}

export async function loader({ request }: Route.LoaderArgs) {
	const userContext = await getSupabaseUser(request);
	if (userContext.error) return json({ error: 'Sign in to check payment status.' }, userContext.error.status ?? 401);
	const invoiceId = new URL(request.url).searchParams.get('invoice_id') || '';
	if (!invoiceId || invoiceId.length > 200) return json({ error: 'Payment reference is required.' }, 400);
	const adminContext = await getSupabaseAdmin();
	if (adminContext.error || !adminContext.data) return json({ error: 'Payment service is temporarily unavailable.' }, 503);
	try {
		const { data: payment, error } = await adminContext.data.from('payments')
			.select('id,booking:bookings!inner(guest_id)')
			.eq('provider_invoice_id', invoiceId)
			.maybeSingle();
		if (error) throw error;
		const booking = Array.isArray(payment?.booking) ? payment.booking[0] : payment?.booking;
		if (!payment || booking?.guest_id !== userContext.data.user.id) {
			return json({ error: 'Payment reference not found.' }, 404);
		}
		return await reconcile(invoiceId);
	} catch (error) {
		console.error('IntaSend status check failed:', error instanceof Error ? error.message : 'Unknown provider error');
		return json({ error: 'Payment status is temporarily unavailable.' }, 502);
	}
}

export async function action({ request }: Route.ActionArgs) {
	if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
	const body = await readJson(request);
	const invoiceId = typeof body?.invoice_id === 'string' ? body.invoice_id : '';
	if (!invoiceId || invoiceId.length > 200) return json({ error: 'Invalid provider event.' }, 400);
	try {
		return await reconcile(invoiceId);
	} catch (error) {
		console.error('IntaSend webhook reconciliation failed:', error instanceof Error ? error.message : 'Unknown provider error');
		return json({ error: 'Payment event could not be reconciled.' }, 502);
	}
}
