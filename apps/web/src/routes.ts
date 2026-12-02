import { type RouteConfig, index, route } from '@react-router/dev/routes';

export default [
	index('routes/home.tsx'),
	route('host', 'routes/host.tsx'),
	route('admin', 'routes/admin.tsx'),
	route('messages', 'routes/messages.tsx'),
	route('password-reset', 'routes/password-reset.tsx'),
	route('stays/:id', 'routes/stays.$id.tsx'),
	route('healthz', 'routes/healthz.ts'),
	route('api/host/apply', 'routes/api.host.apply.ts'),
	route('api/host/payout-phone', 'routes/api.host.payout-phone.ts'),
	route('api/listings/submit', 'routes/api.listings.submit.ts'),
	route('api/listings/search', 'routes/api.listings.search.ts'),
	route('api/reviews', 'routes/api.reviews.ts'),
	route('api/chat', 'routes/api.chat.ts'),
	route('api/admin/review', 'routes/api.admin.review.ts'),
	route('api/admin/accounts', 'routes/api.admin.accounts.ts'),
	route('api/bookings', 'routes/api.bookings.ts'),
	route('api/bookings/status', 'routes/api.bookings.status.ts'),
	route('api/payments/checkout', 'routes/api.payments.checkout.ts'),
	route('api/payments/intasend-webhook', 'routes/api.payments.intasend-webhook.ts'),
	route('sitemap.xml', 'routes/sitemap.xml.ts'),
] satisfies RouteConfig;
