type DarajaRecord = Record<string, unknown>;

type DarajaSettings = {
	baseUrl: string;
	shortcode: string;
	passkey: string;
	callbackUrl: string;
	transactionType: 'CustomerPayBillOnline' | 'CustomerBuyGoodsOnline';
};

type StkPushResult =
	| { accepted: true; checkoutRequestId: string; merchantRequestId: string; customerMessage?: string }
	| { accepted: false };

export class DarajaAuthorizationError extends Error {
	constructor() {
		super('Daraja authorization failed.');
		this.name = 'DarajaAuthorizationError';
	}
}

export type StkPushStatus =
	| { state: 'paid' }
	| { state: 'failed' }
	| { state: 'pending' };

let cachedAccessToken: { value: string; expiresAt: number } | null = null;

function isRecord(value: unknown): value is DarajaRecord {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function getSettings(): DarajaSettings {
	const consumerKey = process.env.DARAJA_CONSUMER_KEY;
	const consumerSecret = process.env.DARAJA_CONSUMER_SECRET;
	const shortcode = process.env.DARAJA_SHORTCODE;
	const passkey = process.env.DARAJA_PASSKEY;
	const callbackUrl = process.env.DARAJA_CALLBACK_URL;
	const transactionType = process.env.DARAJA_TRANSACTION_TYPE || 'CustomerPayBillOnline';

	if (!consumerKey || !consumerSecret || !shortcode || !passkey || !callbackUrl) {
		throw new Error('Daraja credentials and callback URL are required.');
	}
	if (!/^\d+$/.test(shortcode)) throw new Error('Daraja shortcode must contain digits only.');
	if (transactionType !== 'CustomerPayBillOnline' && transactionType !== 'CustomerBuyGoodsOnline') {
		throw new Error('Daraja transaction type is invalid.');
	}
	const callback = new URL(callbackUrl);
	if (callback.protocol !== 'https:') throw new Error('Daraja callback URL must use HTTPS.');

	return {
		baseUrl: process.env.DARAJA_TEST_MODE === 'false' ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke',
		shortcode,
		passkey,
		callbackUrl: callback.toString(),
		transactionType,
	};
}

export function assertDarajaConfiguration() {
	getSettings();
	if (!process.env.DARAJA_CONSUMER_KEY || !process.env.DARAJA_CONSUMER_SECRET) {
		throw new Error('Daraja consumer credentials are required.');
	}
}

function getTimestamp() {
	const parts = new Intl.DateTimeFormat('en-GB', {
		timeZone: 'Africa/Nairobi',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
		hourCycle: 'h23',
	}).formatToParts(new Date());
	const part = (type: string) => parts.find(item => item.type === type)?.value || '';
	return `${part('year')}${part('month')}${part('day')}${part('hour')}${part('minute')}${part('second')}`;
}

async function getAccessToken() {
	if (cachedAccessToken && cachedAccessToken.expiresAt > Date.now() + 60_000) return cachedAccessToken.value;

	const settings = getSettings();
	const credentials = Buffer.from(
		`${process.env.DARAJA_CONSUMER_KEY}:${process.env.DARAJA_CONSUMER_SECRET}`,
	).toString('base64');
	let response: Response;
	try {
		response = await fetch(`${settings.baseUrl}/oauth/v1/generate?grant_type=client_credentials`, {
			headers: { Authorization: `Basic ${credentials}` },
			signal: AbortSignal.timeout(15_000),
		});
	} catch {
		throw new DarajaAuthorizationError();
	}
	let result: unknown;
	try {
		result = await response.json();
	} catch {
		throw new DarajaAuthorizationError();
	}
	if (!response.ok || !isRecord(result) || typeof result.access_token !== 'string') {
		throw new DarajaAuthorizationError();
	}

	const expiresIn = Number(result.expires_in);
	cachedAccessToken = {
		value: result.access_token,
		expiresAt: Date.now() + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 3600) * 1000,
	};
	return cachedAccessToken.value;
}

async function postDaraja(path: string, payload: DarajaRecord) {
	const settings = getSettings();
	const accessToken = await getAccessToken();
	const response = await fetch(`${settings.baseUrl}${path}`, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${accessToken}`,
			'Content-Type': 'application/json',
		},
		body: JSON.stringify(payload),
		signal: AbortSignal.timeout(20_000),
	});
	const result: unknown = await response.json();
	if (!response.ok || !isRecord(result)) {
		throw new Error(`Daraja request failed (${response.status}).`);
	}
	return result;
}

export async function requestStkPush(input: {
	bookingId: string;
	amountKes: number;
	phone: string;
}): Promise<StkPushResult> {
	const settings = getSettings();
	const timestamp = getTimestamp();
	const password = Buffer.from(`${settings.shortcode}${settings.passkey}${timestamp}`).toString('base64');
	const phoneNumber = input.phone.replace(/^\+/, '');
	const result = await postDaraja('/mpesa/stkpush/v1/processrequest', {
		BusinessShortCode: settings.shortcode,
		Password: password,
		Timestamp: timestamp,
		TransactionType: settings.transactionType,
		Amount: input.amountKes,
		PartyA: phoneNumber,
		PartyB: settings.shortcode,
		PhoneNumber: phoneNumber,
		CallBackURL: settings.callbackUrl,
		AccountReference: `AIR${input.bookingId.replace(/-/g, '').slice(0, 9).toUpperCase()}`,
		TransactionDesc: 'AIRHL booking',
	});

	if (String(result.ResponseCode) !== '0') return { accepted: false };
	if (typeof result.CheckoutRequestID !== 'string' || typeof result.MerchantRequestID !== 'string') {
		throw new Error('Daraja returned an incomplete STK Push response.');
	}

	return {
		accepted: true,
		checkoutRequestId: result.CheckoutRequestID,
		merchantRequestId: result.MerchantRequestID,
		...(typeof result.CustomerMessage === 'string' ? { customerMessage: result.CustomerMessage } : {}),
	};
}

export async function queryStkPush(checkoutRequestId: string): Promise<StkPushStatus> {
	const settings = getSettings();
	const timestamp = getTimestamp();
	const password = Buffer.from(`${settings.shortcode}${settings.passkey}${timestamp}`).toString('base64');
	const result = await postDaraja('/mpesa/stkpushquery/v1/query', {
		BusinessShortCode: settings.shortcode,
		Password: password,
		Timestamp: timestamp,
		CheckoutRequestID: checkoutRequestId,
	});

	if (String(result.ResponseCode) !== '0') throw new Error('Daraja did not accept the STK status query.');
	const resultCode = result.ResultCode === undefined || result.ResultCode === null
		? ''
		: String(result.ResultCode);
	if (resultCode === '0') return { state: 'paid' };
	if (/^\d+$/.test(resultCode)) return { state: 'failed' };
	return { state: 'pending' };
}
