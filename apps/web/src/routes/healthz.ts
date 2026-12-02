import { getSupabaseAdmin } from '@/lib/supabase.server';

export async function loader() {
	const adminContext = await getSupabaseAdmin();
	if (adminContext.error || !adminContext.data) return Response.json({ status: 'error', database: 'unavailable' }, { status: 503 });
	const { error } = await adminContext.data.from('profiles').select('id').limit(1);
	if (error) return Response.json({ status: 'error', database: 'unavailable' }, { status: 503 });
	return Response.json({ status: 'ok', database: 'ok' });
}
