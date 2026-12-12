import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { ArrowRight } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import supabase from '@/lib/supabase.client';
import { takeAuthReturnLocation } from '@/lib/auth-navigation';

export default function PasswordResetPage() {
	const navigate = useNavigate();
	const [ready, setReady] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState('');
	const [validationField, setValidationField] = useState<'password' | 'confirmPassword' | ''>('');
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
		setValidationField('');
		const values = new FormData(event.currentTarget);
		const password = String(values.get('password') || '');
		const confirmation = String(values.get('confirmPassword') || '');
		if (password.length < 10 || password.length > 72) {
			setError('Use a password between 10 and 72 characters.');
			setValidationField('password');
			setBusy(false);
			return;
		}
		if (password !== confirmation) {
			setError('The passwords do not match.');
			setValidationField('confirmPassword');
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
			<p role={updated ? 'status' : undefined}>{updated ? 'Your password has been changed. You can now sign in and continue to AIR H&L.' : 'Choose a new password for your AIR H&L account.'}</p>
			{ready && !updated && <form onSubmit={submit} className="modal-form">
				<label>New password<input name="password" type="password" minLength={10} maxLength={72} required autoComplete="new-password" placeholder="At least 10 characters" aria-invalid={validationField === 'password'} aria-describedby={validationField === 'password' ? 'password-reset-error' : undefined} onChange={() => { if (validationField === 'password') { setValidationField(''); setError(''); } }}/>{validationField === 'password' && <small className="field-validation" id="password-reset-error" role="alert">{error}</small>}</label>
				<label>Confirm new password<input name="confirmPassword" type="password" minLength={10} maxLength={72} required autoComplete="new-password" placeholder="Enter it again" aria-invalid={validationField === 'confirmPassword'} aria-describedby={validationField === 'confirmPassword' ? 'password-reset-error' : undefined} onChange={() => { if (validationField === 'confirmPassword') { setValidationField(''); setError(''); } }}/>{validationField === 'confirmPassword' && <small className="field-validation" id="password-reset-error" role="alert">{error}</small>}</label>
				{error && !validationField && <div className="form-message" role="alert">{error}</div>}
				<button className="primary-btn" disabled={busy}>
					{busy ? 'Please wait...' : 'Update password'}
					<ArrowRight size={17}/>
				</button>
			</form>}
			{!ready && error && <div className="reset-link-error" role="alert"><p className="form-message">{error}</p><p>Return to AIR H&amp;L, sign in, and choose “Forgot password?” to request a fresh link.</p><a href="/">Return to AIR H&amp;L</a></div>}
			{!ready && !error && <div className="reset-link-skeleton" role="status" aria-label="Checking reset link"><Skeleton/><Skeleton/></div>}
			{updated && <button className="primary-btn" onClick={() => navigate(takeAuthReturnLocation('/'), { replace: true })}>Return to AIR H&amp;L</button>}
		</section>
	</main>;
}
