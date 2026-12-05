import type { Route } from './+types/api.listings.search';
import { createSupabasePublicClient, json } from '@/lib/supabase.server';

type ListingRecord = Record<string, unknown> & {
	id: string;
	host_id: string;
	photos?: string[];
};

const isDate = (value: string) => {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
	const date = new Date(`${value}T00:00:00Z`);
	return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
};

export async function loader({ request }: Route.LoaderArgs) {
	const url = new URL(request.url);
	const location = (url.searchParams.get('location') || '').trim();
	const checkIn = url.searchParams.get('checkIn') || '';
	const checkOut = url.searchParams.get('checkOut') || '';
	const guestsParam = url.searchParams.get('guests');
	const guests = guestsParam === null ? null : Number(guestsParam);
	if (location.length > 100 || (guests !== null && (!Number.isInteger(guests) || guests < 1 || guests > 50))
		|| (Boolean(checkIn) !== Boolean(checkOut))
		|| (checkIn && (!isDate(checkIn) || !isDate(checkOut) || checkIn < new Date().toISOString().slice(0, 10) || checkOut <= checkIn))) {
		return json({ error: 'Choose a valid location, guest count, and date range.' }, 400);
	}

	try {
		const supabase = createSupabasePublicClient();
		const searchArgs = {
			p_destination: location || null,
			p_guests: guests,
			p_check_in: checkIn || null,
			p_check_out: checkOut || null,
		};
		const records: ListingRecord[] = [];
		const pageSize = 500;
		for (let offset = 0; ; offset += pageSize) {
			const { data: page, error } = await supabase.rpc('public_listing_search', searchArgs)
				.range(offset, offset + pageSize - 1);
			if (error) throw error;
			const currentPage = page || [];
			records.push(...currentPage);
			if (currentPage.length < pageSize) break;
		}
		if (!records.length) return json({ listings: [] });
		const hostIds = [...new Set(records.map((listing: { host_id: string }) => listing.host_id))];
		const hostNames = new Map<string, string | null>();
		const hostIdBatchSize = 200;
		for (let index = 0; index < hostIds.length; index += hostIdBatchSize) {
			const { data: hosts, error: hostsError } = await supabase.from('host_profiles')
				.select('host_id,display_name')
				.in('host_id', hostIds.slice(index, index + hostIdBatchSize));
			if (hostsError) throw hostsError;
			for (const host of hosts || []) hostNames.set(host.host_id, host.display_name);
		}
		return json({
			listings: records.map(listing => ({
				id: listing.id,
				name: listing.name,
				city: listing.city,
				county: listing.county,
				category: listing.category,
				description: listing.description || '',
				nightly_rate_kes: listing.nightly_rate_kes,
				pricing_mode: listing.pricing_mode || 'per_night',
				rating: listing.rating_average || 0,
				review_count: listing.review_count || 0,
				bedrooms: listing.bedrooms,
				beds: listing.beds,
				bathrooms: listing.bathrooms,
				max_guests: listing.max_guests,
				amenities: Array.isArray(listing.amenities) ? listing.amenities.slice(0, 120) : [],
				created: listing.created_at,
				host_name: hostNames.get(listing.host_id) || 'Verified local host',
				photos: (listing.photos || []).map(path =>
					supabase.storage.from('listing-photos').getPublicUrl(path).data.publicUrl),
			})),
		});
	} catch (error) {
		console.error('Supabase listing search failed:', error instanceof Error ? error.message : 'Unknown error');
		return json({ error: 'We could not load stays right now. Please try again later.' }, 503);
	}
}
