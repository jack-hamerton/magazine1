import { useEffect, useState } from 'react';
import { Cookie } from 'lucide-react';

const consentCookieName = 'airhl_cookie_consent';
const consentCookieMaxAge = 60 * 60 * 24 * 180;

type Consent = {
	version: 1;
	essential: true;
	analytics: boolean;
};

function isConsent(value: unknown): value is Consent {
	if (!value || typeof value !== 'object') return false;
	const consent = value as Record<string, unknown>;
	return consent.version === 1 && consent.essential === true && typeof consent.analytics === 'boolean';
}

function readConsentCookie(): Consent | null {
	try {
		const entry = document.cookie.split(';').map(cookie => cookie.trim())
			.find(cookie => cookie.startsWith(`${consentCookieName}=`));
		if (!entry) return null;

		const consent: unknown = JSON.parse(decodeURIComponent(entry.slice(consentCookieName.length + 1)));
		return isConsent(consent) ? consent : null;
	} catch (error) {
		console.warn('Cookie consent could not be read:', error);
		return null;
	}
}

function saveConsentCookie(analytics: boolean) {
	const consent: Consent = { version: 1, essential: true, analytics };
	const secure = window.location.protocol === 'https:' ? '; Secure' : '';
	document.cookie = `${consentCookieName}=${encodeURIComponent(JSON.stringify(consent))}; Max-Age=${consentCookieMaxAge}; Path=/; SameSite=Lax${secure}`;
	return document.cookie.split(';').some(cookie => cookie.trim().startsWith(`${consentCookieName}=`));
}

export function CookieConsent() {
	const [open, setOpen] = useState(false);
	const [customizing, setCustomizing] = useState(false);
	const [analytics, setAnalytics] = useState(false);
	const [saveError, setSaveError] = useState('');

	useEffect(() => {
		const savedConsent = readConsentCookie();
		setAnalytics(savedConsent?.analytics ?? false);
		setOpen(!savedConsent);
	}, []);

	const save = (allowAnalytics: boolean) => {
		setSaveError('');
		try {
			if (!saveConsentCookie(allowAnalytics)) {
				setSaveError('Your browser did not save this choice. Check its cookie settings and try again.');
				return;
			}
			setOpen(false);
			setCustomizing(false);
		} catch (error) {
			console.error('Cookie consent could not be saved:', error);
			setSaveError('Your browser could not save this choice. Check its cookie settings and try again.');
		}
	};

	return <>
		{open && <section className="cookie-consent" role="dialog" aria-labelledby="cookie-consent-title" aria-describedby="cookie-consent-description">
			<div className="cookie-consent-heading">
				<Cookie size={20}/>
				<h2 id="cookie-consent-title">Your cookie choices</h2>
			</div>
			<p id="cookie-consent-description">
				Essential browser storage supports sign-in and site preferences. This cookie remembers your choice. Optional analytics cookies are not currently active; allowing them saves your preference for when analytics is enabled.
			</p>
			{customizing && <div className="cookie-consent-preferences">
				<p><strong>Essential storage</strong><span>Always on, so core site features and your choice can work.</span></p>
				<label><input type="checkbox" checked={analytics} onChange={event => setAnalytics(event.target.checked)}/><span><strong>Optional analytics cookies</strong><small>Help measure site usage. No analytics service currently sets these cookies.</small></span></label>
			</div>}
			{saveError && <p className="cookie-consent-error" role="alert">{saveError}</p>}
			<div className="cookie-consent-actions">
				<button type="button" className="cookie-accept" onClick={() => save(true)}>Accept all</button>
				<button type="button" onClick={() => save(false)}>Reject optional</button>
				{customizing
					? <button type="button" onClick={() => save(analytics)}>Save preferences</button>
					: <button type="button" onClick={() => setCustomizing(true)}>Customize</button>}
			</div>
		</section>}
	</>;
}
