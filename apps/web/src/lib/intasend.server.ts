type IntaSendResponse = {
	invoice?: { invoice_id?: string; id?: string; checkout_id?: string; state?: string; status?: string; amount?: number | string; currency?: string };
	invoice_id?: string;
	checkout_id?: string;
	url?: string;
	checkout_url?: string;
	state?: string;
	status?: string;
	amount?: number | string;
	currency?: string;
};

function config() {
	const publishableKey = process.env.INTASEND_PUBLISHABLE_KEY;
	const secretKey = process.env.INTASEND_SECRET_KEY;
	if (!publishableKey || !secretKey) throw new Error('IntaSend server credentials are not configured');
	const testMode = process.env.INTASEND_TEST_MODE !== 'false';
	return {
		publishableKey,
		secretKey,
		baseUrl: testMode ? 'https://sandbox.intasend.com' : 'https://payment.intasend.com',
	};
}

async function request(path: string, payload: Record<string, unknown>, useSecret: boolean) {
	const settings = config();
	const response = await fetch(`${settings.baseUrl}${path}`, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			INTASEND_PUBLIC_API_KEY: settings.publishableKey,
			...(useSecret ? { Authorization: `Bearer ${settings.secretKey}` } : {}),
		},
		body: JSON.stringify({ ...payload, public_key: settings.publishableKey }),
		signal: AbortSignal.timeout(20000),
	});
	const result: unknown = await response.json().catch(() => null);
	if (!response.ok || !result || typeof result !== 'object') {
		throw new Error(`IntaSend request failed (${response.status})`);
	}
	return result as IntaSendResponse;
}

export async function createIntaSendPayment(
	method: 'mpesa_stk' | 'checkout',
	payload: { bookingId: string; amountKes: number; phone: string; name: string; email: string; siteUrl: string },
) {
	const splitName = payload.name.trim().split(/\s+/);
	const firstName = splitName.shift() || 'Guest';
	const lastName = splitName.join(' ') || firstName;
	const requestBody = method === 'mpesa_stk'
		? {
			phone_number: payload.phone.replace(/^\+/, ''),
			name: payload.name,
			email: payload.email,
			amount: payload.amountKes,
			api_ref: payload.bookingId,
			method: 'M-PESA',
			currency: 'KES',
		}
		: {
			first_name: firstName,
			last_name: lastName,
			email: payload.email,
			host: payload.siteUrl,
			amount: payload.amountKes,
			currency: 'KES',
			api_ref: payload.bookingId,
		};
	const path = method === 'mpesa_stk' ? '/api/v1/payment/mpesa-stk-push/' : '/api/v1/checkout/';
	return request(path, requestBody, method === 'mpesa_stk');
}

export async function fetchIntaSendPaymentStatus(invoiceId: string) {
	return request('/api/v1/payment/status/', { invoice_id: invoiceId }, false);
}

export function getIntaSendInvoiceId(result: IntaSendResponse) {
	return result.invoice?.invoice_id || result.invoice_id || result.invoice?.id || '';
}

export function getIntaSendCheckoutId(result: IntaSendResponse) {
	return result.invoice?.checkout_id || result.checkout_id || '';
}

export function getIntaSendCheckoutUrl(result: IntaSendResponse) {
	const value = result.checkout_url || result.url || '';
	if (!value) return '';
	try {
		const url = new URL(value);
		const allowedHosts = process.env.INTASEND_TEST_MODE === 'false'
			? new Set(['payment.intasend.com'])
			: new Set(['sandbox.intasend.com']);
		return url.protocol === 'https:' && allowedHosts.has(url.hostname) ? url.toString() : '';
	} catch {
		return '';
	}
}

export function isIntaSendPaymentComplete(result: IntaSendResponse, expectedAmount: number) {
	const state = (result.invoice?.state || result.invoice?.status || result.state || result.status || '').toUpperCase();
	const amountValue = result.invoice?.amount ?? result.amount;
	const amount = typeof amountValue === 'number' ? amountValue
		: typeof amountValue === 'string' && amountValue.trim() ? Number(amountValue) : NaN;
	const currency = (result.invoice?.currency || result.currency || '').toUpperCase();
	return (state === 'COMPLETE' || state === 'PAID' || state === 'SUCCESSFUL')
		&& amount === expectedAmount
		&& currency === 'KES';
}
