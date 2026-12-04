import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import supabase from '@/lib/supabase.client';
import type { AppProfile } from '@/lib/supabase.server';

export function useAuth() {
	const [user, setUser] = useState<AppProfile | null>(null);
	const [isAuthenticated, setIsAuthenticated] = useState(false);
	const [isLoading, setIsLoading] = useState(true);

	useEffect(() => {
		let active = true;
		const loadProfile = async (session: Session | null) => {
			if (active) setIsAuthenticated(Boolean(session));
			if (!session) {
				if (active) {
					setUser(null);
					setIsLoading(false);
				}
				return;
			}
			const { data, error } = await supabase.from('profiles').select('*').eq('id', session.user.id).maybeSingle();
			if (active) {
				if (error) console.error('Supabase profile could not be loaded:', error.message);
				setUser(data as AppProfile | null);
				setIsLoading(false);
			}
		};
		void supabase.auth.getSession().then(({ data }) => loadProfile(data.session));
		const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
			void loadProfile(session);
		});
		return () => {
			active = false;
			listener.subscription.unsubscribe();
		};
	}, []);

	const logout = async () => {
		await supabase.auth.signOut({ scope: 'global' });
		if (typeof window !== 'undefined') {
			window.sessionStorage.removeItem('airhl.auth.returnTo');
		}
	};

	return { user, isAuthenticated, isLoading, logout };
}

export default useAuth;
