import type { Route } from './+types/api.host.payout-phone';
import { normalizePhone } from '@/lib/phone.server';
import { getSupabaseAdmin, getSupabaseUser, json, readJson } from '@/lib/supabase.server';

export async function action({ request }: Route.ActionArgs) {
	if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
	const userContext = await getSupabaseUser(request);
	if (userContext.error) return json({ error: 'Sign in to update your M-Pesa payout number.' }, userContext.error.status ?? 401);
	const user = userContext.data.user;
	if (user.role !== 'host' || user.host_status !== 'approved') return json({ error: 'An approved host account is required.' }, 403);
	const body = await readJson(request);
	const phone = normalizePhone(body?.phone);
	if (!phone) return json({ error: 'Enter a valid international M-Pesa phone number.' }, 400);

	const adminContext = await getSupabaseAdmin();
	if (adminContext.error) return json({ error: 'Payout details are temporarily unavailable.' }, adminContext.error.status ?? 503);
	const admin = adminContext.data;
	if (!admin) return json({ error: 'Payout details are temporarily unavailable.' }, 503);
	try {
		const { error } = await admin.from('profiles').update({ host_payout_phone: phone }).eq('id', user.id);
		if (error) throw error;
		return json({ saved: true, phone });
	} catch (error) {
		console.error('Supabase host M-Pesa payout number update failed:', error instanceof Error ? error.message : 'Unknown error');
		return json({ error: 'Your M-Pesa payout number could not be saved.' }, 503);
	}
}
