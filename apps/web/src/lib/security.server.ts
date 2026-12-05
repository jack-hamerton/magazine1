export function getSecurityHeaders(): Record<string, string> {
	const headers: Record<string, string> = {
		'Content-Security-Policy': "base-uri 'self'; object-src 'none'; frame-ancestors 'none'",
		'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self)',
		'Referrer-Policy': 'strict-origin-when-cross-origin',
		'X-Content-Type-Options': 'nosniff',
		'X-Frame-Options': 'DENY',
	};

	if (process.env.NODE_ENV === 'production') {
		headers['Strict-Transport-Security'] = 'max-age=31536000';
	}

	return headers;
}
