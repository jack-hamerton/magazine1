import { getSupabaseAdmin, json } from '@/lib/supabase.server';

export async function loader() {
	const adminContext = await getSupabaseAdmin();
	if (adminContext.error || !adminContext.data) return json({ status: 'error', database: 'unavailable' }, 503);
	const { error } = await adminContext.data.from('profiles').select('id').limit(1);
	if (error) return json({ status: 'error', database: 'unavailable' }, 503);
	return json({ status: 'ok', database: 'ok' });
}
