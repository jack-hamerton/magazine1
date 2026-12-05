import type { Route } from './+types/sitemap.xml';
import { getSecurityHeaders } from '@/lib/security.server';
import { siteOrigin } from '@/lib/site-origin.server';

function escapeXml(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&apos;');
}

export async function loader({ request }: Route.LoaderArgs) {
	const origin = siteOrigin(request);
	const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n\t<url>\n\t\t<loc>${escapeXml(origin)}/</loc>\n\t</url>\n</urlset>\n`;

	return new Response(sitemap, {
		headers: {
			...getSecurityHeaders(),
			'Content-Type': 'application/xml; charset=utf-8',
			'Cache-Control': 'public, max-age=3600',
		},
	});
}
