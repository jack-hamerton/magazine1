const RETURN_TO_KEY = 'airhl.auth.returnTo';

export function getCurrentInternalLocation() {
	if (typeof window === 'undefined') return '/';
	return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

export function rememberAuthReturnLocation(location = getCurrentInternalLocation()) {
	if (typeof window === 'undefined') return;

	const isInternalLocation =
		location.startsWith('/') &&
		!location.startsWith('//') &&
		!location.startsWith('/password-reset');

	if (isInternalLocation) {
		try {
			window.sessionStorage.setItem(RETURN_TO_KEY, location);
		} catch {
			// Session storage can be unavailable in privacy-restricted browsers.
		}
	}
}

export function getAuthReturnLocation(fallback = '/') {
	if (typeof window === 'undefined') return fallback;

	try {
		const saved = window.sessionStorage.getItem(RETURN_TO_KEY);
		if (
			saved &&
			saved.startsWith('/') &&
			!saved.startsWith('//') &&
			!saved.startsWith('/password-reset')
		) {
			return saved;
		}
	} catch {
		// Session storage can be unavailable in privacy-restricted browsers.
	}

	return fallback;
}

export function takeAuthReturnLocation(fallback = '/') {
	if (typeof window === 'undefined') return fallback;

	let saved: string | null = null;
	try {
		saved = window.sessionStorage.getItem(RETURN_TO_KEY);
		window.sessionStorage.removeItem(RETURN_TO_KEY);
	} catch {
		// Session storage can be unavailable in privacy-restricted browsers.
	}

	if (
		saved &&
		saved.startsWith('/') &&
		!saved.startsWith('//') &&
		!saved.startsWith('/password-reset')
	) {
		return saved;
	}

	return fallback;
}
