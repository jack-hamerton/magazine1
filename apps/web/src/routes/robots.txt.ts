import type { Route } from './+types/robots.txt';
import { getSecurityHeaders } from '@/lib/security.server';
import { siteOrigin } from '@/lib/site-origin.server';

export function loader({ request }: Route.LoaderArgs) {
	const origin = siteOrigin(request);
	const robots = [
		'User-agent: *',
		'Allow: /',
		'Disallow: /admin',
		'Disallow: /host',
		'Disallow: /messages',
		'Disallow: /password-reset',
		'Disallow: /api/',
		`Sitemap: ${origin}/sitemap.xml`,
		'',
	].join('\n');

	return new Response(robots, {
		headers: {
			...getSecurityHeaders(),
			'Content-Type': 'text/plain; charset=utf-8',
			'Cache-Control': 'public, max-age=3600',
		},
	});
}
