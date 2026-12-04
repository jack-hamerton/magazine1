import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { ArrowRight } from 'lucide-react';
import supabase from '@/lib/supabase.client';
import { takeAuthReturnLocation } from '@/lib/auth-navigation';

export default function PasswordResetPage() {
	const navigate = useNavigate();
	const [ready, setReady] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState('');
	const [updated, setUpdated] = useState(false);

	useEffect(() => {
		let active = true;
		void supabase.auth.getSession().then(({ data, error: sessionError }) => {
			if (!active) return;
			if (sessionError) setError('This password reset link is invalid or expired. Request a new one and try again.');
			else if (data.session) setReady(true);
			else setError('This password reset link is invalid or expired. Request a new one and try again.');
		});
		const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
			if (active && event === 'PASSWORD_RECOVERY' && session) setReady(true);
		});
		return () => {
			active = false;
			authListener.subscription.unsubscribe();
		};
	}, []);

	const submit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		setBusy(true);
		setError('');
		const values = new FormData(event.currentTarget);
		const password = String(values.get('password') || '');
		const confirmation = String(values.get('confirmPassword') || '');
		if (password.length < 10 || password.length > 72) {
			setError('Use a password between 10 and 72 characters.');
			setBusy(false);
			return;
		}
		if (password !== confirmation) {
			setError('The passwords do not match.');
			setBusy(false);
			return;
		}

		try {
			const { error: updateError } = await supabase.auth.updateUser({ password });
			if (updateError) throw updateError;
			setUpdated(true);
		} catch (updateError) {
			setError(updateError instanceof Error ? updateError.message : 'Your password could not be updated.');
		} finally {
			setBusy(false);
		}
	};

	return <main className="modal-backdrop">
		<section className="modal-card auth-card" role="dialog" aria-modal="true" aria-labelledby="password-reset-title">
			<span className="eyebrow">KARIBU TO AIR H&amp;L</span>
			<h1 id="password-reset-title">{updated ? 'Password updated.' : 'Choose a new password.'}</h1>
			<p>{updated ? 'Your password has been changed. You can now continue to AIR H&L.' : 'Choose a new password for your AIR H&L account.'}</p>
			{ready && !updated && <form onSubmit={submit} className="modal-form">
				<label>New password<input name="password" type="password" minLength={10} maxLength={72} required autoComplete="new-password" placeholder="At least 10 characters"/></label>
				<label>Confirm new password<input name="confirmPassword" type="password" minLength={10} maxLength={72} required autoComplete="new-password" placeholder="Enter it again"/></label>
				{error && <div className="form-message" role="alert">{error}</div>}
				<button className="primary-btn" disabled={busy}>
					{busy ? 'Please wait...' : 'Update password'}
					<ArrowRight size={17}/>
				</button>
			</form>}
			{!ready && error && <p className="form-message" role="alert">{error}</p>}
			{!ready && !error && <p role="status">Checking your reset link…</p>}
			{updated && <button className="primary-btn" onClick={() => navigate(takeAuthReturnLocation('/'), { replace: true })}>Return to AIR H&amp;L</button>}
		</section>
	</main>;
}
