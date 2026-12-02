import { createClient } from '@supabase/supabase-js';

const url = (import.meta.env.SUPABASE_URL || import.meta.env.VITE_SUPABASE_URL) as string | undefined;
const publishableKey = (import.meta.env.SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY) as string | undefined;

if (!url || !publishableKey) {
	throw new Error('Configure SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY to use AIR H&L.');
}

const supabase = createClient(url, publishableKey, {
	auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true },
});

export default supabase;
