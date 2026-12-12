import { useEffect, useState, type FormEvent } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { ArrowLeft, ArrowRight, BedDouble, Bath, CalendarDays, MapPin, MessageCircle, ShieldCheck, Star, Users } from 'lucide-react';
import type { Route } from './+types/stays.$id';
import { BrandLogo } from '@/components/brand-logo';
import { AccountDialog } from '@/components/home/account-dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/hooks/use-auth';
import supabase from '@/lib/supabase.client';

export const meta: Route.MetaFunction = () => [
	{ title: 'Stay details | AIR H&L' },
	{ name: 'robots', content: 'noindex,follow' },
];

type StayDetails = {
	id: string;
	host_id: string;
	name: string;
	category: string;
	description: string;
	city: string;
	county: string;
	latitude: number | null;
	longitude: number | null;
	bedrooms: number;
	beds: number;
	bathrooms: number;
	max_guests: number;
	amenities: string[];
	nightly_rate_kes: number;
	pricing_mode: 'per_night' | 'per_guest_night';
	rating: number;
	review_count: number;
};

type Booking = { id: string; total_kes: number; nights: number; guests: number };
type StayReview = { rating: number; body: string; created_at: string };
type PaymentState = 'idle' | 'pending' | 'paid' | 'failed';

export default function StayPage() {
	const { id } = useParams();
	const [searchParams] = useSearchParams();
	const { user, isAuthenticated, isLoading: authLoading } = useAuth();
	const [stay, setStay] = useState<StayDetails | null>(null);
	const [retryKey, setRetryKey] = useState(0);
	const [photos, setPhotos] = useState<string[]>([]);
	const [reviews, setReviews] = useState<StayReview[]>([]);
	const [chatBookingId, setChatBookingId] = useState('');
	const [chatBookingError, setChatBookingError] = useState('');
	const [hostName, setHostName] = useState('');
	const [loadError, setLoadError] = useState('');
	const [checkIn, setCheckIn] = useState(() => searchParams.get('checkIn') || '');
	const [checkOut, setCheckOut] = useState(() => searchParams.get('checkOut') || '');
	const [guests, setGuests] = useState(() => {
		const requested = Number(searchParams.get('guests'));
		return Number.isInteger(requested) && requested > 0 ? requested : 1;
	});
	const [phone, setPhone] = useState('');
	const [busy, setBusy] = useState(false);
	const [message, setMessage] = useState('');
	const [booking, setBooking] = useState<Booking | null>(null);
	const [paymentState, setPaymentState] = useState<PaymentState>('idle');
	const [paymentId, setPaymentId] = useState('');
	const [accessToken, setAccessToken] = useState('');
	const [showLogin, setShowLogin] = useState(false);

	useEffect(() => {
		if (typeof user?.phone === 'string') setPhone(current => current || user.phone);
	}, [user?.id, user?.phone]);

	useEffect(() => {
		if (!authLoading && !isAuthenticated) setShowLogin(true);
	}, [authLoading, isAuthenticated]);

	useEffect(() => {
		let active = true;
		const load = async () => {
			if (authLoading || !isAuthenticated) return;
			if (!id) {
				setLoadError('This stay link is missing a property ID. Return to search and choose another stay.');
				return;
			}
			try {
				const { data: listings, error: listingError } = await supabase.rpc('public_listing_search', {
					p_destination: null,
					p_guests: null,
					p_check_in: null,
					p_check_out: null,
				});
				if (listingError) throw listingError;
				const data = listings?.find((listing: { id: string }) => listing.id === id);
				if (!data) throw new Error('Stay not found.');
				const [host, reviewResult] = await Promise.all([
					supabase.from('host_profiles').select('display_name').eq('host_id', data.host_id).maybeSingle(),
					supabase.from('reviews').select('rating,body,created_at').eq('listing_id', id).order('created_at', { ascending: false }).limit(10),
				]);
				if (host.error || reviewResult.error) throw host.error || reviewResult.error;
				if (!active) return;
				setStay({
					id: data.id,
					host_id: data.host_id,
					name: data.name,
					category: data.category,
					description: data.description || '',
					city: data.city,
					county: data.county,
					latitude: data.latitude || null,
					longitude: data.longitude || null,
					bedrooms: data.bedrooms,
					beds: data.beds,
					bathrooms: data.bathrooms,
					max_guests: data.max_guests,
					amenities: data.amenities || [],
					nightly_rate_kes: data.nightly_rate_kes,
					pricing_mode: data.pricing_mode || 'per_night',
					rating: data.rating_average || 0,
					review_count: data.review_count || 0,
				});
				setPhotos((data.photos || []).map((photo: string) => supabase.storage.from('listing-photos').getPublicUrl(photo).data.publicUrl));
				setHostName(host.data?.display_name || 'Verified local host');
				setReviews(reviewResult.data || []);
			} catch (error) {
				if (active) setLoadError(!navigator.onLine || error instanceof TypeError
					? 'You are offline or the connection was interrupted. Reconnect and try loading this stay again.'
					: error instanceof Error && error.message === 'Stay not found.'
						? 'This stay is no longer available. Return to search and choose another verified stay.'
						: 'We could not load this stay. Check your connection and try again, or return to search.');
			}
		};
		void load();
		return () => { active = false; };
	}, [authLoading, id, isAuthenticated, retryKey]);

	useEffect(() => {
		let active = true;
		setChatBookingId('');
		setChatBookingError('');
		if (!stay || user?.role !== 'guest') return () => { active = false; };

		const loadConfirmedBooking = async () => {
			try {
				const { data, error } = await supabase.from('bookings').select('id')
					.eq('listing_id', stay.id)
					.eq('guest_id', user.id)
					.in('status', ['confirmed', 'checked_in', 'checked_out', 'disputed'])
					.order('created_at', { ascending: false })
					.limit(1);
				if (error) throw error;
				if (active) setChatBookingId(data?.[0]?.id || '');
			} catch (error) {
				if (active) setChatBookingError('Your booking could not be verified. Refresh the page to try again.');
				console.error('Property booking access could not be checked:', error);
			}
		};
		void loadConfirmedBooking();
		return () => { active = false; };
	}, [paymentState, stay, user]);

	useEffect(() => {
		if (!paymentId || !accessToken || paymentState !== 'pending') return;
		let active = true;
		const checkStatus = async () => {
			try {
				const response = await fetch(`/api/payments/daraja-status?payment_id=${encodeURIComponent(paymentId)}`, {
					headers: { Authorization: `Bearer ${accessToken}` },
				});
				const result = await response.json() as { paid?: boolean; state?: 'paid' | 'pending' | 'failed'; error?: string };
				if (!active) return;
				if (result.paid) {
					setPaymentState('paid');
					setMessage('Payment confirmed. Your booking is confirmed.');
				} else if (result.state === 'failed') {
					setPaymentState('failed');
					setMessage('The M-Pesa payment was not completed. You can try again.');
				} else if (!response.ok) {
					setMessage(result.error || 'We could not confirm the payment status yet.');
				}
			} catch {
				if (active) setMessage('Payment status is temporarily unavailable. Please check again shortly.');
			}
		};
		void checkStatus();
		const timer = window.setInterval(checkStatus, 10000);
		return () => { active = false; window.clearInterval(timer); };
	}, [accessToken, paymentId, paymentState]);

	const startBooking = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!stay) return;
		setBusy(true);
		setMessage('');
		try {
			const { data: sessionData } = await supabase.auth.getSession();
			const token = sessionData.session?.access_token;
			if (!token) {
				setShowLogin(true);
				return;
			}
			let activeBooking = booking;
			if (!activeBooking) {
				const bookingResponse = await fetch('/api/bookings', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
					body: JSON.stringify({ listingId: stay.id, checkIn, checkOut, guests }),
				});
				const bookingResult = await bookingResponse.json() as { booking?: Booking; error?: string };
				if (bookingResponse.status === 401) {
					setShowLogin(true);
					throw new Error('Your session expired. Sign in again; your dates and guest count are still on this page.');
				}
				if (!bookingResponse.ok || !bookingResult.booking) throw new Error(bookingResult.error || 'The booking could not be created.');
				activeBooking = bookingResult.booking;
				setBooking(activeBooking);
			}
			setAccessToken(token);

			const paymentResponse = await fetch('/api/payments/checkout', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
				body: JSON.stringify({ bookingId: activeBooking.id, phone }),
			});
			const paymentResult = await paymentResponse.json() as { paymentId?: string; pending?: boolean; customerMessage?: string | null; error?: string };
			if (paymentResponse.status === 401) {
				setShowLogin(true);
				throw new Error('Your session expired. Sign in again; your booking details and phone number are still on this page.');
			}
			if (paymentResponse.status === 409 && paymentResult.pending && paymentResult.paymentId) {
				setPaymentId(paymentResult.paymentId);
				setPaymentState('pending');
				setMessage('An M-Pesa prompt is already in progress. Approve it on your phone or wait for its status.');
				return;
			}
			if (!paymentResponse.ok || !paymentResult.paymentId) {
				throw new Error(paymentResult.error || 'Payment could not be started.');
			}
			setPaymentId(paymentResult.paymentId);
			setPaymentState('pending');
			setMessage(paymentResult.customerMessage || 'M-Pesa prompt sent. Approve it on your phone; we will update this page when payment is confirmed.');
		} catch (error) {
			setMessage(error instanceof Error && !(error instanceof TypeError)
				? error.message
				: !navigator.onLine
					? 'You are offline. Your booking details are still on this page; reconnect before trying again.'
					: 'Booking could not be completed.');
		} finally {
			setBusy(false);
		}
	};

	if (authLoading) return <main className="stay-page"><div className="stay-loading-skeleton" role="status" aria-label="Checking your account"><Skeleton/><Skeleton/><Skeleton/></div></main>;
	if (!isAuthenticated) return <main className="stay-page">
		<a className="stay-back" href="/"><ArrowLeft size={17}/> Back to AIR H&amp;L</a>
		<div className="stay-message" role="status">Sign in to view this stay and continue to booking.</div>
		{showLogin && <AccountDialog mode="login" redirectOnSuccess={false} onMode={() => undefined} onClose={() => setShowLogin(false)}/>}
		{!showLogin && <button className="primary-btn" onClick={() => setShowLogin(true)}>Sign in to view stay <ArrowRight size={17}/></button>}
	</main>;
	if (loadError) return <main className="stay-page"><a className="stay-back" href="/"><ArrowLeft size={17}/> Back to AIR H&amp;L</a><div className="stay-message" role="alert">{loadError}</div><div className="stay-recovery-actions"><button type="button" onClick={() => { setLoadError(''); setRetryKey(value => value + 1); }}>Try again</button><a href="/">Browse available stays</a></div></main>;
	if (!stay) return <main className="stay-page"><div className="stay-loading-skeleton" role="status" aria-label="Loading stay details"><Skeleton/><Skeleton/><Skeleton/><Skeleton/></div></main>;

	const mapUrl = stay.latitude !== null && stay.longitude !== null
		? `https://www.google.com/maps/search/?api=1&query=${stay.latitude},${stay.longitude}`
		: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${stay.city}, ${stay.county}, Kenya`)}`;

	return <main className="stay-page">
		<header className="stay-page-header">
			<a className="stay-back" href="/"><ArrowLeft size={17}/> AIR H&amp;L</a>
			<BrandLogo className="wordmark stay-page-wordmark" />
		</header>
		<div className="stay-page-content">
			<div className="stay-page-title">
				<div><span className="eyebrow">{stay.category.toUpperCase()} · VERIFIED HOST</span><h1>{stay.name}</h1><p><MapPin size={15}/>{stay.city}, {stay.county}, Kenya</p></div>
				{stay.review_count > 0 && <span className="stay-page-rating"><Star size={16} fill="currentColor"/>{Number(stay.rating).toFixed(1)} ({stay.review_count} reviews)</span>}
			</div>
			<div className="stay-photo-grid">
				{(photos.length ? photos.slice(0, 5) : []).map((photo, index) => <img key={photo} src={photo} alt={`${stay.name} property photo ${index + 1}`} />)}
				{photos.length === 0 && <div className="stay-no-photo">Host photos will appear here.</div>}
			</div>
			<div className="stay-detail-columns">
				<section className="stay-detail-main">
					<div className="stay-host-line"><div><h2>{stay.category} hosted by {hostName}</h2><p>{stay.max_guests} guests · {stay.bedrooms} bedrooms · {stay.beds} beds · {stay.bathrooms} bathrooms</p></div><ShieldCheck size={26}/></div>
					<div className="stay-feature-row"><span><Users size={18}/>{stay.max_guests} guests</span><span><BedDouble size={18}/>{stay.beds} beds</span><span><Bath size={18}/>{stay.bathrooms} bathrooms</span></div>
					<section className="stay-description"><h2>About this place</h2><p>{stay.description || 'Your local host will share more details about this place soon.'}</p></section>
					<section className="stay-amenities"><h2>What this place offers</h2>{stay.amenities.length ? <ul>{stay.amenities.map(amenity => <li key={amenity}>{amenity}</li>)}</ul> : <p>Amenities will be confirmed by your host.</p>}</section>
					{reviews.length > 0 && <section className="stay-reviews"><h2>Guest reviews</h2>{reviews.map((review, index) => <article key={`${review.created_at}-${index}`}><div><strong><Star size={14} fill="currentColor"/>{review.rating} / 5</strong><time>{new Date(review.created_at).toLocaleDateString()}</time></div><p>{review.body || 'Verified guest review'}</p></article>)}</section>}
					<section className="stay-map"><h2>Location</h2><p>{stay.city}, {stay.county}</p><a href={mapUrl} target="_blank" rel="noreferrer">Open location in Google Maps <ArrowRight size={15}/></a></section>
				</section>
				<aside className="booking-card">
					<div className="booking-price"><strong>KSh {(stay.nightly_rate_kes * (stay.pricing_mode === 'per_guest_night' ? guests : 1)).toLocaleString('en-KE')}</strong><span> / night</span></div>
					{stay.pricing_mode === 'per_guest_night' && <p className="booking-rate-note">KSh {stay.nightly_rate_kes.toLocaleString('en-KE')} per guest per night</p>}
					{chatBookingId
						? <a className="host-contact-button" href={`/messages?bookingId=${encodeURIComponent(chatBookingId)}`}><MessageCircle size={16}/> Message host</a>
						: <p className="booking-note">{chatBookingError || 'Host chat is available after your booking is confirmed.'}</p>}
					<form onSubmit={startBooking}>
						<label><span><CalendarDays size={14}/> Check-in</span><input type="date" min={new Date().toISOString().slice(0, 10)} value={checkIn} onChange={event => setCheckIn(event.target.value)} required disabled={!!booking}/></label>
						<label><span><CalendarDays size={14}/> Check-out</span><input type="date" min={checkIn || new Date().toISOString().slice(0, 10)} value={checkOut} onChange={event => setCheckOut(event.target.value)} required disabled={!!booking}/></label>
						<label><span><Users size={14}/> Guests</span><select value={guests} onChange={event => setGuests(Number(event.target.value))} disabled={!!booking}>{Array.from({ length: stay.max_guests }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1} {index === 0 ? 'guest' : 'guests'}</option>)}</select></label>
						<label><span>Phone for Daraja M-Pesa STK Push</span><input type="tel" value={phone} onChange={event => setPhone(event.target.value)} placeholder="+254 7XX XXX XXX" required disabled={paymentState === 'pending' || paymentState === 'paid'}/></label>
						<p className="booking-note">We’ll send an M-Pesa payment prompt to this number. Enter your M-Pesa PIN on your phone to approve the payment.</p>
						{booking ? <div className="booking-total"><span>{booking.nights} nights · {booking.guests} {booking.guests === 1 ? 'guest' : 'guests'}</span><strong>Total KSh {booking.total_kes.toLocaleString('en-KE')}</strong></div> : null}
						<button className="primary-btn" disabled={busy || paymentState === 'pending' || paymentState === 'paid'}>{busy ? 'Please wait…' : paymentState === 'failed' ? 'Try M-Pesa again' : 'Pay now'} <ArrowRight size={17}/></button>
					</form>
					{message && <p className={paymentState === 'paid' ? 'booking-message success' : 'booking-message'} role="status">{message}</p>}
					{booking && paymentState === 'pending' && <p className="booking-note">Booking reference: {booking.id.slice(0, 8).toUpperCase()}</p>}
					{paymentState === 'paid' && <p className="booking-note">Your dates are reserved. Check your email and AIR H&amp;L account for updates.</p>}
				</aside>
			</div>
		</div>
		{showLogin && <AccountDialog mode="login" redirectOnSuccess={false} onMode={() => undefined} onClose={() => setShowLogin(false)} />}
	</main>;
}
