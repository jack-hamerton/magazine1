import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { ArrowRight, BadgeCheck, Building2, LogOut, Upload } from 'lucide-react';
import { BrandLogo } from '@/components/brand-logo';
import { AccountDialog } from '@/components/home/account-dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/hooks/use-auth';
import { stayDestinationGroups } from '@/lib/kenya-destinations';
import { listingAmenityGroups } from '@/lib/stay-filters';
import supabase from '@/lib/supabase.client';

type HostProfile = { role: string; host_status: string; email_verified: boolean; phone: string; host_contact_phone: string; host_payout_phone: string };
type HostListing = { id: string; name: string; category: string; city: string; status: string; admin_hold_reason: string };
type HostBooking = { id: string; listing_id: string; listing_name: string; check_in: string; check_out: string; guests: number; status: string };
type AvailabilityBlock = { id: string; listing_id: string; check_in: string; check_out: string };
const categories = ['Apartment', 'Villa', 'Hotel', 'Lodge', 'Homestay', 'Tent camp', 'Safari lodge', 'Beach house', 'Event venue', 'Farm stay'];
const documentMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
const listingMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
const hostTownOptions = [...new Set(stayDestinationGroups
	.filter(group => group.name !== 'Counties')
	.flatMap(group => group.options.map(option => option.name)))];
const hostCountyOptions = stayDestinationGroups.find(group => group.name === 'Counties')?.options ?? [];
type PhotoPreview = { name: string; url: string };

function hostLoadErrorMessage(error: unknown) {
	const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
	if (code === 'PGRST116') return 'Your AIR H&L profile could not be found. Sign in again; if this continues, your profile needs to be restored in the website database.';
	if (code === '42501') return 'Supabase denied access to your profile. The profile access policy may need to be applied.';
	if (code === '42P01' || code === 'PGRST205') return 'The profiles table is unavailable. Apply the AIR H&L database migrations in website database.';
	return 'Your host centre could not be loaded. Check your connection or sign in again.';
}

export default function HostPage() {
	const navigate = useNavigate();
	const { logout } = useAuth();
	const [profile, setProfile] = useState<HostProfile | null>(null);
	const [listings, setListings] = useState<HostListing[]>([]);
	const [bookings, setBookings] = useState<HostBooking[]>([]);
	const [availabilityBlocks, setAvailabilityBlocks] = useState<AvailabilityBlock[]>([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState('');
	const [notice, setNotice] = useState('');
	const [showLogin, setShowLogin] = useState(false);
	const [accountMode, setAccountMode] = useState<'login' | 'signup'>('signup');
	const [refreshKey, setRefreshKey] = useState(0);
	const [busy, setBusy] = useState(false);
	const [editingPayoutPhone, setEditingPayoutPhone] = useState(false);
	const [photoPreviews, setPhotoPreviews] = useState<PhotoPreview[]>([]);
	const [payoutPhone, setPayoutPhone] = useState('');
	const requestSignIn = () => {
		setAccountMode('login');
		setShowLogin(true);
	};

	useEffect(() => () => {
		photoPreviews.forEach(photo => URL.revokeObjectURL(photo.url));
	}, [photoPreviews]);

	useEffect(() => {
		let active = true;
		const load = async () => {
			try {
				const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
				if (sessionError) throw sessionError;
				const user = sessionData.session?.user;
				if (!user) {
					if (active) {
						setShowLogin(true);
						setLoading(false);
					}
					return;
				}
				const { data: currentUser, error: profileError } = await supabase.from('profiles').select('*').eq('id', user.id).single();
				if (profileError) throw profileError;
				const hostProfile: HostProfile = {
					role: currentUser.role,
					host_status: currentUser.host_status,
					email_verified: currentUser.email_verified,
					phone: currentUser.phone,
					host_contact_phone: currentUser.host_contact_phone || '',
					host_payout_phone: currentUser.host_payout_phone || '',
				};
				let hostListings: HostListing[] = [];
				let hostBookings: HostBooking[] = [];
				if (hostProfile.role === 'host' && hostProfile.host_status === 'approved') {
					const [listingResult, bookingResult] = await Promise.all([
						supabase.from('listings').select('id,name,category,city,status,admin_hold_reason')
							.eq('host_id', currentUser.id).order('created_at', { ascending: false }),
						supabase.from('bookings')
							.select('id,listing_id,check_in,check_out,guests,status,listing:listings!inner(name,host_id)')
							.eq('listing.host_id', currentUser.id)
							.in('status', ['confirmed', 'checked_in', 'checked_out', 'disputed'])
							.order('check_in'),
					]);
					if (listingResult.error || bookingResult.error) throw listingResult.error || bookingResult.error;
					hostListings = listingResult.data.map(listing => ({
						id: listing.id,
						name: listing.name,
						category: listing.category,
						city: listing.city,
						status: listing.status,
						admin_hold_reason: listing.admin_hold_reason || '',
					}));
					hostBookings = bookingResult.data.map(booking => ({
						id: booking.id,
						listing_id: booking.listing_id,
						listing_name: booking.listing[0]?.name || 'Property',
						check_in: booking.check_in,
						check_out: booking.check_out,
						guests: booking.guests,
						status: booking.status,
					}));
					if (hostListings.length) {
						const { data: blocks, error: blockError } = await supabase.from('listing_unavailable_dates')
							.select('id,listing_id,check_in,check_out,listing:listings!inner(host_id)')
							.eq('listing.host_id', currentUser.id)
							.order('check_in');
						if (blockError) throw blockError;
						if (active) setAvailabilityBlocks(blocks.map(block => ({
							id: block.id,
							listing_id: block.listing_id,
							check_in: block.check_in,
							check_out: block.check_out,
						})));
					}
				}
				if (active) {
					setProfile(hostProfile);
					setListings(hostListings);
					setBookings(hostBookings);
					setPayoutPhone(hostProfile.host_payout_phone || hostProfile.phone);
					setLoading(false);
					setError('');
				}
			} catch (loadError) {
				if (active) {
					console.error('Supabase host centre load failed:', loadError);
					setError(!navigator.onLine
						? 'You are offline. Your host details already loaded on this device remain visible. Reconnect and refresh to check for updates.'
						: hostLoadErrorMessage(loadError));
					setLoading(false);
				}
			}
		};
		void load();
		return () => { active = false; };
	}, [refreshKey]);

	const savePayoutPhone = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		setBusy(true);
		setError('');
		setNotice('');
		const { data: sessionData } = await supabase.auth.getSession();
		const token = sessionData.session?.access_token;
		if (!token) {
			requestSignIn();
			setBusy(false);
			return;
		}
		try {
			const response = await fetch('/api/host/payout-phone', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
				body: JSON.stringify({ phone: payoutPhone }),
			});
			const result = await response.json() as { error?: string; phone?: string };
			if (response.status === 401) {
				requestSignIn();
				throw new Error('Your session expired. Sign in again; your payout number is still in the form.');
			}
			if (!response.ok) throw new Error(result.error || 'Your M-Pesa payout number could not be saved.');
			const savedPhone = result.phone || payoutPhone;
			setPayoutPhone(savedPhone);
			setProfile(current => current ? { ...current, host_payout_phone: savedPhone } : current);
			setEditingPayoutPhone(false);
			setNotice('Your private M-Pesa payout number has been saved.');
		} catch (saveError) {
			setError(saveError instanceof Error ? saveError.message : 'Your M-Pesa payout number could not be saved.');
		} finally {
			setBusy(false);
		}
	};

	const submitHostApplication = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		setBusy(true);
		setError('');
		setNotice('');
		const form = new FormData(event.currentTarget);
		try {
			const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
			if (sessionError) throw sessionError;
			const token = sessionData.session?.access_token;
			if (!token) {
				requestSignIn();
				return;
			}
			const uploads = ['nationalId', 'selfie', 'ownership', 'kraPin'].map(field => form.get(field)).filter((file): file is File => file instanceof File && file.size > 0);
			if (uploads.some(file => file.size > 10 * 1024 * 1024 || !documentMimeTypes.has(file.type))) {
				throw new Error('Documents must be JPG, PNG, WebP, or PDF files no larger than 10 MB.');
			}
			let response: Response;
			try {
				response = await fetch('/api/host/apply', {
					method: 'POST',
					headers: { Authorization: `Bearer ${token}` },
					body: form,
				});
			} catch (requestError) {
				console.error('Host application request failed:', requestError instanceof Error ? requestError.message : 'Unknown error');
				throw new Error('The connection was interrupted. Refresh your host centre and check whether your application is pending before trying again.');
			}
			const result = await response.json() as { error?: string };
			if (response.status === 401) {
				requestSignIn();
				throw new Error('Your session expired. Sign in again; your application documents are still selected.');
			}
			if (!response.ok) throw new Error(result.error || 'Host application could not be submitted.');
			setNotice('Your documents are submitted for review. We will update your host status after verification.');
			setRefreshKey(value => value + 1);
		} catch (submitError) {
			setError(submitError instanceof Error ? submitError.message : 'Host application could not be submitted.');
		} finally {
			setBusy(false);
		}
	};

	const createListing = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const formElement = event.currentTarget;
		setBusy(true);
		setError('');
		setNotice('');
		try {
			const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
			if (sessionError) throw sessionError;
			const token = sessionData.session?.access_token;
			if (!token) {
				requestSignIn();
				return;
			}

			const form = new FormData(formElement);
			const photoField = formElement.elements.namedItem('photos');
			if (!(photoField instanceof HTMLInputElement)) {
				throw new Error('Choose at least five property photos.');
			}
			const photos = Array.from(photoField.files ?? []);
			if (photos.length < 5 || photos.length > 20 || photos.some(file => file.size > 10 * 1024 * 1024 || !listingMimeTypes.has(file.type))) {
				throw new Error('Add 5–20 JPG, PNG, or WebP photos, each no larger than 10 MB.');
			}
			if (!String(form.get('name') || '').trim() || !String(form.get('city') || '').trim() || !String(form.get('county') || '').trim()
				|| !Number.isInteger(Number(form.get('nightlyRate'))) || Number(form.get('nightlyRate')) < 1) {
				throw new Error('Enter a property name, location, and a valid nightly price.');
			}
			const submitResponse = await fetch('/api/listings/submit', {
				method: 'POST',
				headers: { Authorization: `Bearer ${token}` },
				body: form,
			});
			const submitResult = await submitResponse.json() as { error?: string };
			if (submitResponse.status === 401) {
				requestSignIn();
				throw new Error('Your session expired. Sign in again; your property details and photos are still on this page.');
			}
			if (!submitResponse.ok) throw new Error(submitResult.error || 'Property could not be published.');
			setNotice('Property published and available to guests.');
			formElement.reset();
			setPhotoPreviews([]);
			setRefreshKey(value => value + 1);
		} catch (submitError) {
			setError(submitError instanceof Error ? submitError.message : 'Property could not be created.');
		} finally {
			setBusy(false);
		}
	};

	const publishListing = async (listingId: string) => {
		const { data: sessionData } = await supabase.auth.getSession();
		const token = sessionData.session?.access_token;
		if (!token) {
			requestSignIn();
			return;
		}
		setBusy(true);
		setError('');
		try {
			const response = await fetch('/api/listings/submit', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
				body: JSON.stringify({ listingId }),
			});
			const result = await response.json() as { error?: string };
			if (response.status === 401) {
				requestSignIn();
				throw new Error('Your session expired. Sign in again to publish this property.');
			}
			if (!response.ok) throw new Error(result.error || 'Property could not be published.');
			setNotice('Property published and available to guests.');
			setRefreshKey(value => value + 1);
		} catch (submitError) {
			setError(submitError instanceof Error ? submitError.message : 'Property could not be published.');
		} finally {
			setBusy(false);
		}
	};

	const blockAvailability = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const { data: sessionData } = await supabase.auth.getSession();
		if (!sessionData.session) {
			requestSignIn();
			return;
		}
		const form = new FormData(event.currentTarget);
		const listingId = String(form.get('listingId') || '');
		const checkIn = String(form.get('checkIn') || '');
		const checkOut = String(form.get('checkOut') || '');
		if (!listingId || !checkIn || !checkOut || checkOut <= checkIn) {
			setError('Choose a property and a valid date range.');
			return;
		}
		setBusy(true);
		setError('');
		try {
			const { error } = await supabase.from('listing_unavailable_dates').insert({
				listing_id: listingId,
				check_in: checkIn,
				check_out: checkOut,
			});
			if (error) throw error;
			setNotice('Unavailable dates saved.');
			setRefreshKey(value => value + 1);
		} catch (error) {
			if (error && typeof error === 'object' && 'status' in error && error.status === 401) {
				requestSignIn();
				setError('Your session expired. Sign in again; your selected dates are still on this page.');
			} else {
				setError('Those dates could not be blocked. Check the date range and try again.');
			}
		}
		setBusy(false);
	};

	const removeAvailabilityBlock = async (blockId: string) => {
		setBusy(true);
		try {
			const { error } = await supabase.from('listing_unavailable_dates').delete().eq('id', blockId);
			if (error) throw error;
			setNotice('Unavailable dates removed.');
			setAvailabilityBlocks(blocks => blocks.filter(block => block.id !== blockId));
		} catch {
			setError('Unavailable dates could not be removed.');
		}
		setBusy(false);
	};

	const signOut = async () => {
		await logout();
		navigate('/', { replace: true });
	};

	return <main className="host-page">
		<header className="host-page-header"><BrandLogo/><span>HOST CENTRE</span><button type="button" className="host-sign-out" onClick={() => void signOut()}><LogOut size={15}/> Sign out</button></header>
		<div className="host-page-content">
			<span className="eyebrow">WELCOME TO HOSTING</span>
			<h1>Your place has a place here.</h1>
			<p className="host-page-lede">Share a welcoming stay with travellers exploring Kenya.</p>
			{loading && !profile ? <div className="host-panel host-loading-skeleton" role="status" aria-label="Loading host centre"><Skeleton/><Skeleton/><Skeleton/><Skeleton/></div>
				: error && !profile ? <div className="host-panel" role="alert">{error}<button className="host-submit-link" onClick={() => { setError(''); setLoading(true); setRefreshKey(value => value + 1); }}>Try again</button><button className="host-submit-link" onClick={() => { setAccountMode('login'); setShowLogin(true); }}>Sign in again</button></div>
					: !profile ? <div className="host-panel">
						<p>Create an account to apply as a host. After your identity and property documents are approved, you can publish your stay.</p>
						<button className="primary-btn" onClick={() => { setAccountMode('signup'); setShowLogin(true); }}>Create host account <ArrowRight size={16}/></button>
						<button className="host-submit-link" onClick={() => { setAccountMode('login'); setShowLogin(true); }}>Already have an account? Sign in</button>
					</div>
						: !profile.email_verified ? <div className="host-panel"><h2>Verify your email first</h2><p>Host applications are available after email verification. Check your inbox for the Supabase verification code.</p><button className="primary-btn" onClick={requestSignIn}>Sign in again <ArrowRight size={16}/></button></div>
							: profile.host_status !== 'approved' && profile.host_status !== 'suspended' ? <section className="host-panel">
								<h2>{profile.host_status === 'pending' ? 'Your application is being reviewed.' : 'Become a verified host.'}</h2>
								<p>{profile.host_status === 'pending' ? 'Our team will review your identity and ownership documents.' : 'Upload your identity and proof of ownership or lease for review.'}</p>
								{profile.host_status === 'pending' && <>
									<p className="host-private-contact">Admin contact phone: {profile.host_contact_phone || profile.phone}. Only you and AIR H&amp;L administrators can see it.</p>
									<button type="button" className="host-submit-link" onClick={() => { setLoading(true); setRefreshKey(value => value + 1); }}>Refresh verification status</button>
								</>}
								{profile.host_status !== 'pending' && <form className="host-form" onSubmit={submitHostApplication}>
									<label className="host-form-wide">Admin contact phone<input name="contactPhone" type="tel" autoComplete="tel" placeholder="+254 7XX XXX XXX" defaultValue={profile.host_contact_phone || profile.phone} required/><small>Only you and AIR H&amp;L administrators can see this number.</small></label>
									<label className="host-form-wide">M-Pesa payout number<input name="payoutPhone" type="tel" autoComplete="tel" placeholder="+254 7XX XXX XXX" defaultValue={profile.host_payout_phone || profile.phone} required/><small>After a guest payment is confirmed, AIR H&amp;L retains 5% of the booking total. An admin sends the remaining 95% to this number and records the M-Pesa receipt. Only you and administrators can see it.</small></label>
									<label>National ID or passport<input name="nationalId" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" required/></label>
									<label>Selfie<input name="selfie" type="file" accept="image/jpeg,image/png,image/webp" required/></label>
									<label>Proof type<select name="ownershipType"><option value="ownership">Ownership document</option><option value="lease">Lease agreement</option></select></label>
									<label>Ownership document or lease<input name="ownership" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" required/></label>
									<label>KRA PIN (optional)<input name="kraPin" type="file" accept="image/jpeg,image/png,image/webp,application/pdf"/></label>
									<p className="host-privacy-note">Documents are private and only accessible to you and authorized reviewers.</p>
									<button className="primary-btn" disabled={busy}>{busy ? 'Submitting…' : 'Submit for verification'} <ArrowRight size={16}/></button>
								</form>}
							</section>
								: profile.host_status === 'suspended' ? <section className="host-panel"><h2>Host access is suspended.</h2><p>Your host tools are paused while this is reviewed. If you think this is a mistake, contact support and include your account email.</p><a className="host-submit-link" href="/messages?support=1">Contact AIR H&amp;L support</a></section>
								: <div className="host-dashboard">
									<div className="host-dashboard-heading"><div><h2><BadgeCheck size={23}/> Verified Host</h2><p>Manage your properties and keep your listings up to date.</p><p className="host-private-contact">Admin contact phone: {profile.host_contact_phone || profile.phone}. Only you and AIR H&amp;L administrators can see it.</p></div><span className="host-status-pill">APPROVED</span></div>
									<section className="host-panel">
										<h3><Building2 size={18}/> M-Pesa payout details</h3>
										<p>For each confirmed guest payment, AIR H&amp;L retains 5% of the booking total and an admin sends the remaining 95% to your payout number after payment is confirmed. The admin records the M-Pesa receipt in the payout queue.</p>
										{profile.host_payout_phone && !editingPayoutPhone
											? <div className="host-payout-saved" role="status">
												<p>Your payout number is saved and available to the AIR H&amp;L payout team.</p>
												<button type="button" className="host-submit-link" onClick={() => setEditingPayoutPhone(true)}>Change payout number</button>
											</div>
											: <form className="host-form" onSubmit={savePayoutPhone}>
												<label className="host-form-wide">Host payout number<input type="tel" autoComplete="tel" placeholder="+254 7XX XXX XXX" value={payoutPhone} onChange={event => setPayoutPhone(event.target.value)} required/><small>This number is private to you and AIR H&amp;L administrators.</small></label>
												<button className="primary-btn" disabled={busy}>{busy ? 'Saving…' : 'Save payout number'} <ArrowRight size={16}/></button>
											</form>}
									</section>
									{listings.length > 0 && <section className="host-panel"><h3><Building2 size={18}/> My properties</h3><div className="host-listings">{listings.map(listing => <article key={listing.id}><div><strong>{listing.name}</strong><span>{listing.city} · {listing.category}</span></div><span className={`listing-status status-${listing.status}`}>{listing.admin_hold_reason ? 'pending admin review' : listing.status.replace('_', ' ')}</span>{listing.admin_hold_reason && <p className="host-inline-message">This property is not visible to guests while it is under admin review. Reason: {listing.admin_hold_reason}. We sent you a message in your support inbox.</p>}{(['draft', 'rejected'].includes(listing.status) || (listing.status === 'pending_review' && !listing.admin_hold_reason)) && <button className="host-submit-link" onClick={() => void publishListing(listing.id)} disabled={busy}>Publish property</button>}</article>)}</div></section>}
									<section className="host-panel">
										<h3><Building2 size={18}/> Guest bookings</h3>
										<p>Paid and confirmed bookings reserve their dates so other guests cannot book the same stay.</p>
										{bookings.length ? <div className="host-listings">{bookings.map(booking => <article key={booking.id}>
											<div><strong>{booking.listing_name}</strong><span>Check-in {booking.check_in} · Check-out {booking.check_out} · {booking.guests} {booking.guests === 1 ? 'guest' : 'guests'}</span></div>
											<span className={`listing-status status-${booking.status}`}>{booking.status.replace('_', ' ')}</span>
										</article>)}</div> : <p>No confirmed guest bookings yet. Confirmed reservations will appear here automatically.</p>}
									</section>
									{listings.some(listing => listing.status === 'published') && <section className="host-panel">
										<h3><Building2 size={18}/> Availability calendar</h3>
										<p>Block dates when a property is not available for guests.</p>
										<form className="host-form" onSubmit={blockAvailability}>
											<label>Property<select name="listingId" required>{listings.filter(listing => listing.status === 'published').map(listing => <option value={listing.id} key={listing.id}>{listing.name}</option>)}</select></label>
											<label>Unavailable from<input name="checkIn" type="date" min={new Date().toISOString().slice(0, 10)} required/></label>
											<label>Unavailable until<input name="checkOut" type="date" min={new Date().toISOString().slice(0, 10)} required/></label>
											<button className="primary-btn" disabled={busy}>{busy ? 'Saving…' : 'Block dates'} <ArrowRight size={16}/></button>
										</form>
										{availabilityBlocks.length > 0 && <div className="host-listings">{availabilityBlocks.map(block => <article key={block.id}><div><strong>{listings.find(listing => listing.id === block.listing_id)?.name ?? 'Property'}</strong><span>{block.check_in} to {block.check_out}</span></div><button className="host-submit-link" onClick={() => void removeAvailabilityBlock(block.id)} disabled={busy}>Remove</button></article>)}</div>}
									</section>}
									<section className="host-panel"><h3><Building2 size={18}/> Add a property</h3><p>Verified hosts can publish multiple properties immediately. Each listing must include at least five clear photos.</p>
										<form className="host-form host-listing-form" onSubmit={createListing}>
											<label>Property name<input name="name" required minLength={4} maxLength={120} placeholder="Diani Ocean View Apartment"/></label>
											<label>Property type<select name="category">{categories.map(item => <option key={item}>{item}</option>)}</select></label>
											<label>Town or destination<input name="city" list="host-town-options" required maxLength={100} placeholder="e.g. Diani"/></label>
											<datalist id="host-town-options">{hostTownOptions.map(town => <option value={town} key={town}/>)}</datalist>
											<label>County<input name="county" list="host-county-options" required maxLength={100} placeholder="e.g. Kwale County"/></label>
											<datalist id="host-county-options">{hostCountyOptions.map(county => <option value={county.name} key={county.id}/>)}</datalist>
											<label className="host-form-wide">Description<textarea name="description" rows={4} maxLength={10000}/></label>
											<label>Bedrooms<input name="bedrooms" type="number" min="0" max="100" defaultValue="1" required/></label>
											<label>Beds<input name="beds" type="number" min="1" max="100" defaultValue="1" required/></label>
											<label>Bathrooms<input name="bathrooms" type="number" min="0.5" max="100" step="0.5" defaultValue="1" required/></label>
											<label>Maximum guests<input name="maxGuests" type="number" min="1" max="50" defaultValue="2" required/></label>
											<label>Nightly price applies<select name="pricingMode" defaultValue="per_night"><option value="per_night">To the whole property</option><option value="per_guest_night">Per guest</option></select><small>Per guest pricing is multiplied by the number of guests in each booking.</small></label>
											<label>Nightly rate (KSh)<input name="nightlyRate" type="number" min="1" step="1" required/></label>
											<label>Weekend rate (KSh)<input name="weekendRate" type="number" min="1" step="1"/></label>
											<label>Monthly rate (KSh)<input name="monthlyRate" type="number" min="1" step="1"/></label>
											<p className="host-privacy-note host-form-wide">Weekend and monthly rates use the same pricing option selected above.</p>
											<fieldset className="host-amenities host-form-wide">
												<legend>Guest search filters</legend>
												<p className="host-amenity-help">Select every feature and policy that applies. Guests can use these to find your property.</p>
												<div className="host-amenity-groups">
													{listingAmenityGroups.map(group => <details className="host-amenity-group" key={group.name} open={group.name === 'Essentials'}>
														<summary>{group.name}</summary>
														<div className="host-amenity-options">{group.options.map(option => <label className="host-amenity-option" key={option}>
															<input type="checkbox" name="amenities" value={option}/>
															<span>{option}</span>
														</label>)}</div>
													</details>)}
												</div>
											</fieldset>
											<label>Property proof type<select name="ownershipDocumentType" required><option value="ownership">Ownership document</option><option value="lease">Lease agreement</option><option value="other">Supporting document</option></select></label>
											<label className="host-form-wide">Ownership, lease, or supporting documents<input name="ownershipDocuments" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple required/><small>Upload 1–5 documents, each under 10 MB. These are private and only shared with AIR H&amp;L reviewers.</small></label>
											<label className="host-form-wide">Property photos (5–20)<input name="photos" type="file" accept="image/jpeg,image/png,image/webp" multiple required onChange={event => {
												const files = Array.from(event.currentTarget.files ?? []);
												setPhotoPreviews(files.map(file => ({ name: file.name, url: URL.createObjectURL(file) })));
											}}/><small>{photoPreviews.length ? `${photoPreviews.length} photo${photoPreviews.length === 1 ? '' : 's'} selected. Add 5–20 photos, each no larger than 10 MB.` : 'Select 5–20 JPG, PNG, or WebP photos, each no larger than 10 MB. Include bedrooms, bathrooms, kitchen, living areas, and exterior.'}</small></label>
											{photoPreviews.length > 0 && <div className="host-photo-previews host-form-wide" aria-label="Selected property photos">{photoPreviews.map((photo, index) => <figure key={`${photo.name}-${index}`}><img src={photo.url} alt={`Selected property photo ${index + 1}`}/><figcaption>{index + 1}. {photo.name}</figcaption></figure>)}</div>}
											<button className="primary-btn host-form-wide" disabled={busy}>{busy ? <><Upload size={15}/> Uploading photos and documents…</> : <>Publish property <ArrowRight size={16}/></>}</button>
										</form>
									</section>
								</div>}
			{error && profile && <div className="host-inline-message error" role="alert">{error}</div>}
			{notice && <div className="host-inline-message success" role="status">{notice}</div>}
			{loading && profile && <div className="host-inline-message" role="status">Refreshing your host centre. Your current details stay visible.</div>}
		</div>
		{showLogin && <AccountDialog mode={accountMode} hostIntent redirectOnSuccess={false} onMode={setAccountMode} onClose={() => setShowLogin(false)} onSuccess={() => setRefreshKey(value => value + 1)}/>}
	</main>;
}
