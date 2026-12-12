import type { Route } from './+types/api.listings.submit';
import { getSupabaseAdmin, getSupabaseUser, json, readJson } from '@/lib/supabase.server';
import { listingAmenityOptions } from '@/lib/stay-filters';

const categories = new Set(['Apartment', 'Villa', 'Hotel', 'Lodge', 'Homestay', 'Tent camp', 'Safari lodge', 'Beach house', 'Event venue', 'Farm stay']);
const validAmenities = new Set(listingAmenityOptions);
const imageTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
const proofTypes = new Set(['ownership', 'lease', 'other']);
const proofMimeTypes = new Set([...imageTypes, 'application/pdf']);
const fileExtension = (file: File) => file.name.split('.').pop()?.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin';

export async function action({ request }: Route.ActionArgs) {
	if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
	const userContext = await getSupabaseUser(request);
	if (userContext.error) return json({ error: 'Sign in with an approved host account.' }, userContext.error.status ?? 401);
	const user = userContext.data.user;
	if (user.role !== 'host' || user.host_status !== 'approved') return json({ error: 'An approved host account is required.' }, 403);
	const adminContext = await getSupabaseAdmin();
	if (adminContext.error || !adminContext.data) return json({ error: 'Property service is temporarily unavailable.' }, 503);
	const admin = adminContext.data;

	if (request.headers.get('content-type')?.includes('multipart/form-data')) {
		const form = await request.formData();
		const photos = form.getAll('photos').filter((value): value is File => value instanceof File && value.size > 0);
		const name = String(form.get('name') || '').trim();
		const category = String(form.get('category') || '');
		const city = String(form.get('city') || '').trim();
		const county = String(form.get('county') || '').trim();
		const pricingMode = String(form.get('pricingMode') || 'per_night');
		const nightlyRate = Number(form.get('nightlyRate'));
		const submittedAmenities = form.getAll('amenities');
		const amenities = submittedAmenities.filter((value): value is string => typeof value === 'string');
		const ownershipDocumentType = String(form.get('ownershipDocumentType') || '');
		const submittedOwnershipDocuments = form.getAll('ownershipDocuments');
		const ownershipDocuments = submittedOwnershipDocuments.filter((value): value is File => value instanceof File && value.size > 0);
		if (name.length < 4 || name.length > 120 || !categories.has(category) || !city || !county
			|| city.length > 100 || county.length > 100 || !['per_night', 'per_guest_night'].includes(pricingMode)
			|| !Number.isInteger(nightlyRate) || nightlyRate < 1
			|| amenities.length !== submittedAmenities.length || amenities.length > 120
			|| amenities.some(amenity => !validAmenities.has(amenity))
			|| photos.length < 5 || photos.length > 20
			|| photos.some(file => file.size > 10 * 1024 * 1024 || !imageTypes.has(file.type))) {
			return json({ error: 'Enter valid property details, select valid search filters, and add 5–20 JPG, PNG, or WebP photos under 10 MB each.' }, 400);
		}
		if (!proofTypes.has(ownershipDocumentType)
			|| ownershipDocuments.length !== submittedOwnershipDocuments.length
			|| ownershipDocuments.length < 1 || ownershipDocuments.length > 5
			|| ownershipDocuments.some(file => file.size > 10 * 1024 * 1024 || !proofMimeTypes.has(file.type))) {
			return json({ error: 'Upload 1–5 valid ownership, lease, or supporting documents under 10 MB each.' }, 400);
		}
		const toInteger = (field: string, minimum: number, maximum: number) => {
			const value = Number(form.get(field));
			if (!Number.isInteger(value) || value < minimum || value > maximum) throw new Error(`Invalid ${field}.`);
			return value;
		};

		const listingId = crypto.randomUUID();
		const photoPaths: string[] = [];
		const ownershipPaths: string[] = [];
		let listingInserted = false;
		try {
			const uploadBatch = async (
				files: File[],
				bucket: 'listing-photos' | 'listing-ownership',
				cleanupPaths: string[],
			) => {
				const paths = new Array<string>(files.length);
				const concurrency = Math.min(4, files.length);
				let nextIndex = 0;
				let failed = false;
				let firstError: unknown;
				await Promise.all(Array.from({ length: concurrency }, async () => {
					while (!failed) {
						const index = nextIndex++;
						if (index >= files.length) return;
						const file = files[index];
						try {
							const path = `${user.id}/${listingId}/${crypto.randomUUID()}.${fileExtension(file)}`;
							paths[index] = path;
							cleanupPaths.push(path);
							const { error } = await admin.storage.from(bucket).upload(path, file, { contentType: file.type });
							if (error) throw error;
						} catch (error) {
							if (!failed) {
								failed = true;
								firstError = error;
							}
						}
					}
				}));
				if (failed) throw firstError;
				return paths;
			};
			const submittedPhotoPaths = await uploadBatch(photos, 'listing-photos', photoPaths);
			const submittedOwnershipPaths = await uploadBatch(ownershipDocuments, 'listing-ownership', ownershipPaths);
			const { error: listingError } = await admin.from('listings').insert({
				id: listingId,
				host_id: user.id,
				name,
				category,
				description: String(form.get('description') || '').slice(0, 5000),
				city,
				county,
				pricing_mode: pricingMode,
				bedrooms: toInteger('bedrooms', 0, 100),
				beds: toInteger('beds', 1, 200),
				bathrooms: Number(form.get('bathrooms')),
				max_guests: toInteger('maxGuests', 1, 50),
				amenities: [...new Set(amenities)],
				nightly_rate_kes: nightlyRate,
				weekend_rate_kes: form.get('weekendRate') ? toInteger('weekendRate', 1, 100000000) : 0,
				monthly_rate_kes: form.get('monthlyRate') ? toInteger('monthlyRate', 1, 100000000) : 0,
				photos: submittedPhotoPaths,
				status: 'draft',
			});
			if (listingError) throw listingError;
			listingInserted = true;
			const { error: documentError } = await admin.from('listing_ownership_documents').insert({
				listing_id: listingId,
				document_type: ownershipDocumentType,
				document_paths: submittedOwnershipPaths,
			});
			if (documentError) throw documentError;
			const { data: publishedListing, error: publishError } = await admin.from('listings')
				.update({ status: 'published' })
				.eq('id', listingId)
				.eq('status', 'draft')
				.select('id')
				.maybeSingle();
			if (publishError) throw publishError;
			if (!publishedListing) throw new Error('Property could not be published.');
			return json({ submitted: true, listingId }, 201);
		} catch (error) {
			if (listingInserted) {
				const { error: deleteError } = await admin.from('listings').delete().eq('id', listingId);
				if (deleteError) console.error('Incomplete Supabase listing cleanup failed:', deleteError.message);
			}
			const photoCleanup = photoPaths.length ? await admin.storage.from('listing-photos').remove(photoPaths) : null;
			const documentCleanup = ownershipPaths.length ? await admin.storage.from('listing-ownership').remove(ownershipPaths) : null;
			if (photoCleanup?.error) console.error('Listing photo cleanup failed:', photoCleanup.error.message);
			if (documentCleanup?.error) console.error('Ownership document cleanup failed:', documentCleanup.error.message);
			console.error('Supabase property submission failed:', error instanceof Error ? error.message : 'Unknown error');
			const invalidInput = error instanceof Error && error.message.startsWith('Invalid ');
			return json({ error: invalidInput ? error.message : 'Property could not be published.' }, invalidInput ? 400 : 503);
		}
	}

	const body = await readJson(request);
	const listingId = typeof body?.listingId === 'string' ? body.listingId : '';
	if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(listingId)) return json({ error: 'A valid property is required.' }, 400);
	const { data: listing, error: listingError } = await admin.from('listings')
		.select('id,host_id,status,photos,admin_hold_reason')
		.eq('id', listingId)
		.maybeSingle();
	if (listingError) {
		console.error('Supabase listing lookup failed:', listingError.message);
		return json({ error: 'Property could not be loaded.' }, 503);
	}
	if (!listing || listing.host_id !== user.id) return json({ error: 'You do not own this property.' }, 403);
	if (listing.admin_hold_reason) return json({ error: 'This property is under admin review and cannot be republished until the review is complete.' }, 409);
	if (!['draft', 'rejected', 'pending_review'].includes(listing.status)) return json({ error: 'This property cannot be published in its current state.' }, 409);
	if (!Array.isArray(listing.photos) || listing.photos.length < 5) return json({ error: 'Upload at least five property photos before publishing.' }, 400);
	const { error: updateError } = await admin.from('listings').update({ status: 'published' }).eq('id', listingId);
	if (updateError) {
		console.error('Supabase listing resubmission failed:', updateError.message);
		return json({ error: 'Property could not be published.' }, 503);
	}
	return json({ submitted: true });
}
