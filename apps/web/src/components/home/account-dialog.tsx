import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { ArrowRight, X } from 'lucide-react';
import supabase from '@/lib/supabase.client';
import { getAuthReturnLocation, rememberAuthReturnLocation, takeAuthReturnLocation } from '@/lib/auth-navigation';

type Props = {
	mode: 'login' | 'signup';
	hostIntent?: boolean;
	adminIntent?: boolean;
	returnTo?: string;
	onMode: (mode: 'login' | 'signup') => void;
	onClose: () => void;
	onSuccess?: () => void;
	redirectOnSuccess?: boolean;
};

type SignupDetails = { name: string; phone: string; email: string };

function normalizePhone(value: string) {
	const phone = value.replace(/[\s().-]/g, '');
	return /^\+[1-9]\d{7,14}$/.test(phone) ? phone : '';
}

export function AccountDialog({ mode, hostIntent = false, adminIntent = false, returnTo, onMode, onClose, onSuccess, redirectOnSuccess = true }: Props) {
	const navigate = useNavigate();
	const [error, setError] = useState('');
	const [notice, setNotice] = useState('');
	const [phoneError, setPhoneError] = useState('');
	const [busy, setBusy] = useState(false);
	const [reset, setReset] = useState(false);
	const [signupStep, setSignupStep] = useState<'details' | 'email-sent'>('details');
	const [signup, setSignup] = useState<SignupDetails | null>(null);

	useEffect(() => {
		rememberAuthReturnLocation(returnTo);
	}, [returnTo]);

	const submit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		setBusy(true);
		setError('');
		setNotice('');
		setPhoneError('');
		const values = new FormData(event.currentTarget);
		try {
			if (reset) {
				const email = String(values.get('email') || '').trim();
				const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/password-reset` });
				if (resetError) throw resetError;
				setNotice('If that email is registered, password reset instructions have been sent. Check your inbox and follow the link to choose a new password.');
				return;
			}
			if (mode === 'login') {
				const email = String(values.get('email') || '').trim().toLowerCase();
				const password = String(values.get('password') || '');
				const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
				if (signInError) throw signInError;
				onSuccess?.();
				onClose();
				if (!redirectOnSuccess) return;
				const returnTo = takeAuthReturnLocation('/');
				navigate(returnTo, { replace: true });
				return;
			}
			if (signupStep === 'details') {
				const details = {
					name: String(values.get('name') || '').trim(),
					phone: normalizePhone(String(values.get('phone') || '').trim()),
					email: String(values.get('email') || '').trim().toLowerCase(),
					password: String(values.get('password') || ''),
				};
				if (!details.phone) {
					const phoneInput = event.currentTarget.elements.namedItem('phone');
					setPhoneError('Enter a valid phone number in international format, such as +254 7XX XXX XXX.');
					if (phoneInput instanceof HTMLInputElement) phoneInput.focus();
					return;
				}
				const { data, error: signupError } = await supabase.auth.signUp({
					email: details.email,
					password: details.password,
					options: {
						data: { full_name: details.name, phone: details.phone, email_verified: false },
						emailRedirectTo: `${window.location.origin}${getAuthReturnLocation('/')}`,
					},
				});
				if (signupError) throw signupError;
				if (data.session) {
					await supabase.auth.signOut({ scope: 'global' });
					throw new Error('Email confirmation is disabled. Enable email confirmations in Supabase Auth before signing up.');
				}
				setSignup({ name: details.name, phone: details.phone, email: details.email });
				setSignupStep('email-sent');
			}
		} catch (submitError) {
			setError(submitError instanceof Error ? submitError.message : 'We could not complete that request.');
		} finally {
			setBusy(false);
		}
	};

	const resendConfirmation = async () => {
		if (!signup) return;
		setBusy(true);
		setError('');
		setNotice('');
		try {
			const { error: resendError } = await supabase.auth.resend({ type: 'signup', email: signup.email });
			if (resendError) throw resendError;
			setNotice('A new confirmation email was sent. Open the link in your inbox to finish creating your account.');
		} catch (resendError) {
			setError(resendError instanceof Error ? resendError.message : 'Could not resend the confirmation email.');
		} finally {
			setBusy(false);
		}
	};

	const title = reset ? 'Reset your password.'
		: mode === 'login' ? adminIntent ? 'Admin sign in.' : 'Welcome back.'
			: signupStep === 'email-sent' ? 'Check your email.' : hostIntent ? 'Create your host account.' : 'Join AIR H&L.';
	const description = reset ? 'Enter your email to receive a password reset link.'
		: mode === 'login' ? adminIntent ? 'Sign in with your AIR H&L administrator email and password. Admin accounts are provisioned by AIR H&L.' : 'Sign in with your email address and password.'
			: signupStep === 'email-sent' ? `We sent a confirmation link to ${signup?.email || 'your email address'}. Open it to verify your email and finish creating your account.`
				: hostIntent ? 'Create your account and verify your email. Then submit your documents to apply as a host.'
					: 'Create an account to start planning your next stay.';

	return <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
		<div className="modal-card auth-card" role="dialog" aria-modal="true" aria-label={reset ? 'Reset password' : mode === 'login' ? adminIntent ? 'Admin sign in' : 'Sign in' : 'Create account'}>
			<button className="modal-x" onClick={onClose} aria-label="Close"><X size={21}/></button>
			<span className="eyebrow">KARIBU TO AIR H&amp;L</span>
			<h2>{title}</h2>
			<p>{description}</p>
			{!(mode === 'signup' && signupStep === 'email-sent') && <form onSubmit={submit} className="modal-form">
				{mode === 'signup' && !reset && signupStep === 'details' && <>
					<label>Your name<input name="name" required maxLength={120} placeholder="Full name"/></label>
					<label>Phone number for M-Pesa and contact<input name="phone" type="tel" required autoComplete="tel" placeholder="+254 7XX XXX XXX" aria-invalid={Boolean(phoneError)} aria-describedby={phoneError ? 'signup-phone-error' : undefined} onChange={() => setPhoneError('')}/>{phoneError && <small className="field-validation" id="signup-phone-error" role="alert">{phoneError}</small>}</label>
					<label>Email address<input name="email" type="email" required autoComplete="email" placeholder="you@example.com"/></label>
					<label>Password<input name="password" type="password" minLength={10} maxLength={72} required autoComplete="new-password" placeholder="At least 10 characters"/></label>
				</>}
				{mode === 'login' && !reset && <>
					<label>Email address<input name="email" type="email" required autoComplete="email" placeholder="you@example.com"/></label>
					<label>Password<input name="password" type="password" required autoComplete="current-password" placeholder="Your password"/></label>
				</>}
				{reset && <label>Email address<input name="email" type="email" required autoComplete="email" placeholder="you@example.com"/></label>}
				{error && <div className="form-message" role="alert">{error}</div>}
				{notice && <div className="form-message success" role="status">{notice}</div>}
				<button className="primary-btn" disabled={busy}>
					{busy ? 'Please wait...' : reset ? 'Send reset link' : mode === 'login' ? 'Sign in' : 'Send verification email'}
					<ArrowRight size={17}/>
				</button>
			</form>}
			{mode === 'signup' && signupStep === 'email-sent' && <div className="modal-form">
				{error && <div className="form-message" role="alert">{error}</div>}
				{notice && <div className="form-message success" role="status">{notice}</div>}
				<button className="primary-btn" type="button" onClick={resendConfirmation} disabled={busy}>
					{busy ? 'Please wait...' : 'Resend confirmation email'}
					<ArrowRight size={17}/>
				</button>
			</div>}
			<div className="modal-switch">
				{reset ? <button onClick={() => { setReset(false); setError(''); setNotice(''); }}>Back to sign in</button>
					: mode === 'login' ? <>{!adminIntent && <>New to AIR H&amp;L? <button onClick={() => { setError(''); setNotice(''); setPhoneError(''); setSignupStep('details'); setSignup(null); onMode('signup'); }}>Create an account</button></>}<button className="forgot" onClick={() => { setReset(true); setError(''); setNotice(''); }}>Forgot password?</button></>
						: <>Already have an account? <button onClick={() => { setError(''); setNotice(''); setPhoneError(''); setSignupStep('details'); setSignup(null); onMode('login'); }}>Sign in</button></>}
			</div>
		</div>
	</div>;
}
