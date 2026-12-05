import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getSecurityHeaders } from '@/lib/security.server';

export type AppProfile = {
	id: string;
	email: string;
	phone: string;
	full_name: string;
	email_verified: boolean;
	role: 'guest' | 'host' | 'admin';
	host_status: 'not_applied' | 'pending' | 'approved' | 'rejected' | 'suspended';
	host_contact_phone?: string | null;
	host_payout_phone?: string | null;
};

function supabaseUrl() {
	return (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
}

export function createSupabaseAdminClient(): SupabaseClient {
	const url = supabaseUrl();
	const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
	if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SECRET_KEY must be configured on the server.');
	return createClient(url, key, {
		auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
	});
}

export function createSupabasePublicClient(): SupabaseClient {
	const url = supabaseUrl();
	const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
	if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY must be configured for public queries.');
	return createClient(url, key, {
		auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
	});
}

export async function getSupabaseAdmin() {
	try {
		return { data: createSupabaseAdminClient(), error: null };
	} catch (error) {
		return {
			data: null,
			error: Object.assign(error instanceof Error ? error : new Error('Supabase service is not configured.'), { status: 503 }),
		};
	}
}

export async function getSupabaseUser(request: Request) {
	const token = request.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
	if (!token) return { data: null, error: Object.assign(new Error('Authentication is required.'), { status: 401 }) };
	const adminContext = await getSupabaseAdmin();
	if (adminContext.error || !adminContext.data) {
		return { data: null, error: Object.assign(new Error('Account service is unavailable.'), { status: 503 }) };
	}

	const { data: authData, error: authError } = await adminContext.data.auth.getUser(token);
	if (authError || !authData.user) {
		return { data: null, error: Object.assign(new Error('Your session is invalid or expired.'), { status: 401 }) };
	}
	const { data: profile, error: profileError } = await adminContext.data
		.from('profiles')
		.select('id,email,phone,full_name,email_verified,role,host_status,host_contact_phone,host_payout_phone')
		.eq('id', authData.user.id)
		.maybeSingle();
	if (profileError || !profile) {
		console.error('Supabase user profile lookup failed:', profileError?.message || 'Profile not found');
		return { data: null, error: Object.assign(new Error('Your account profile could not be loaded.'), { status: 401 }) };
	}
	return {
		data: { admin: adminContext.data, user: { ...profile, email: authData.user.email || profile.email } as AppProfile, token },
		error: null,
	};
}

export function json(data: unknown, status = 200) {
	return Response.json(data, {
		status,
		headers: { ...getSecurityHeaders(), 'Cache-Control': 'no-store' },
	});
}

const MAX_JSON_BODY_BYTES = 64 * 1024;

export async function readJson(request: Request) {
	const contentLength = request.headers.get('content-length');
	if (contentLength !== null) {
		const declaredSize = Number(contentLength);
		if (!Number.isSafeInteger(declaredSize) || declaredSize < 0 || declaredSize > MAX_JSON_BODY_BYTES) return null;
	}

	if (!request.body) return null;
	const reader = request.body.getReader();
	const chunks: Uint8Array[] = [];
	let totalBytes = 0;

	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			totalBytes += value.byteLength;
			if (totalBytes > MAX_JSON_BODY_BYTES) {
				await reader.cancel();
				return null;
			}
			chunks.push(value);
		}
	} catch {
		return null;
	}

	const body = new Uint8Array(totalBytes);
	let offset = 0;
	for (const chunk of chunks) {
		body.set(chunk, offset);
		offset += chunk.byteLength;
	}

	try {
		const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
		if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
		return value as Record<string, unknown>;
	} catch {
		return null;
	}
}
