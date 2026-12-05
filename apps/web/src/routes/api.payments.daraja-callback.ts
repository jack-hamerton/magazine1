import type { Route } from './+types/api.payments.daraja-callback';
import { reconcileDarajaPayment } from '@/lib/daraja-payment.server';
import { json, readJson } from '@/lib/supabase.server';

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export async function action({ request }: Route.ActionArgs) {
	if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
	const body = await readJson(request);
	const callbackBody = isRecord(body?.Body) ? body.Body : null;
	const callback = isRecord(callbackBody?.stkCallback) ? callbackBody.stkCallback : null;
	const checkoutRequestId = typeof callback?.CheckoutRequestID === 'string' ? callback.CheckoutRequestID : '';
	if (!checkoutRequestId || checkoutRequestId.length > 200) {
		return json({ ResultCode: 1, ResultDesc: 'Invalid callback.' }, 400);
	}

	const result = await reconcileDarajaPayment(checkoutRequestId);
	if (result.status >= 500) return json({ ResultCode: 1, ResultDesc: 'Payment status could not be verified.' }, 503);
	return json({ ResultCode: 0, ResultDesc: 'Callback accepted.' });
}
