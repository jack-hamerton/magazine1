import type { Route } from './+types/api.payments.daraja-status';
import { getSupabaseAdmin, getSupabaseUser, json } from '@/lib/supabase.server';
import { reconcileDarajaPayment } from '@/lib/daraja-payment.server';

export async function loader({ request }: Route.LoaderArgs) {
	const userContext = await getSupabaseUser(request);
	if (userContext.error) return json({ error: 'Sign in to check payment status.' }, userContext.error.status ?? 401);
	const paymentId = new URL(request.url).searchParams.get('payment_id') || '';
	if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(paymentId)) return json({ error: 'Payment reference is required.' }, 400);

	const adminContext = await getSupabaseAdmin();
	if (adminContext.error || !adminContext.data) return json({ error: 'Payment service is temporarily unavailable.' }, 503);
	try {
		const { data: payment, error } = await adminContext.data.from('payments')
			.select('id,provider,status,provider_checkout_id,booking:bookings!inner(guest_id)')
			.eq('id', paymentId)
			.maybeSingle();
		if (error) throw error;
		const booking = Array.isArray(payment?.booking) ? payment.booking[0] : payment?.booking;
		if (!payment || booking?.guest_id !== userContext.data.user.id || payment.provider !== 'daraja') {
			return json({ error: 'Payment reference not found.' }, 404);
		}
		if (payment.status === 'paid') return json({ paid: true, state: 'paid' });
		if (payment.status === 'failed') return json({ paid: false, state: 'failed' });
		if (!payment.provider_checkout_id) return json({ paid: false, state: 'pending' });
		return await reconcileDarajaPayment(payment.provider_checkout_id);
	} catch (error) {
		console.error('Daraja status check failed:', error instanceof Error ? error.message : 'Unknown provider error');
		return json({ error: 'Payment status is temporarily unavailable.' }, 502);
	}
}
