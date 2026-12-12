import { useEffect, useState, type FormEvent } from 'react';
import { BadgeCheck, Building2, FileCheck2, LifeBuoy, LogOut, RefreshCw, UserPlus } from 'lucide-react';
import { BrandLogo } from '@/components/brand-logo';
import { AccountDialog } from '@/components/home/account-dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/hooks/use-auth';
import supabase from '@/lib/supabase.client';
import type { AppProfile } from '@/lib/supabase.server';

type Verification = { id: string; host_id: string; document_type: string; created_at: string; contact_phone: string; document_url: string };
type ListingReview = { id: string; host_id: string; host_name: string; contact_phone: string; name: string; category: string; city: string; county: string; description: string; photos: string[]; status: string; admin_hold_reason: string; ownership_document_type: string; ownership_documents: string[] };
type PayoutReview = { id: string; booking_id: string; host_id: string; guest_name: string; guest_email: string; guest_phone: string; host_name: string; payout_phone: string; listing_name: string; check_in: string; check_out: string; guests: number; total_kes: number; commission_kes: number; amount_kes: number };
type Queue = { verifications: Verification[]; listings: ListingReview[]; payouts: PayoutReview[]; stats: { totalProperties: number; verifiedHosts: number; pendingHosts: number } };
type AdminAccountMode = 'bootstrap' | 'create' | null;
type AdminAccountFields = { fullName: string; phone: string; email: string; password: string; bootstrapSecret: string };
const emptyAdminAccount: AdminAccountFields = { fullName: '', phone: '', email: '', password: '', bootstrapSecret: '' };
const emptyQueue: Queue = { verifications: [], listings: [], payouts: [], stats: { totalProperties: 0, verifiedHosts: 0, pendingHosts: 0 } };

export default function AdminPage() {
	const { user, isLoading: authLoading, logout } = useAuth();
	const [queue, setQueue] = useState<Queue>(emptyQueue);
	const [hasLoadedQueue, setHasLoadedQueue] = useState(false);
	const [token, setToken] = useState('');
	const [loading, setLoading] = useState(true);
	const [busyId, setBusyId] = useState('');
	const [error, setError] = useState('');
	const [notice, setNotice] = useState('');
	const [showLogin, setShowLogin] = useState(false);
	const [refreshKey, setRefreshKey] = useState(0);
	const [bootstrapAvailable, setBootstrapAvailable] = useState(false);
	const [bootstrapConfigured, setBootstrapConfigured] = useState(false);
	const [bootstrapStatusLoading, setBootstrapStatusLoading] = useState(true);
	const [bootstrapStatusError, setBootstrapStatusError] = useState('');
	const [accountMode, setAccountMode] = useState<AdminAccountMode>(null);
	const [accountFields, setAccountFields] = useState<AdminAccountFields>(emptyAdminAccount);
	const [accountBusy, setAccountBusy] = useState(false);
	const [accountError, setAccountError] = useState('');
	const [payoutReferences, setPayoutReferences] = useState<Record<string, string>>({});
	const [listingHoldReasons, setListingHoldReasons] = useState<Record<string, string>>({});

	useEffect(() => {
		let active = true;
		const load = async () => {
			if (authLoading) return;
			if (!user) {
				if (active) {
					setQueue(emptyQueue);
					setHasLoadedQueue(false);
					setToken('');
					setError('');
					setShowLogin(false);
					setLoading(false);
				}
				return;
			}
			setShowLogin(false);
			if (user.role !== 'admin') {
				if (active) {
					setQueue(emptyQueue);
					setHasLoadedQueue(false);
					setToken('');
					setError('');
					setLoading(false);
				}
				return;
			}
			const { data: sessionData } = await supabase.auth.getSession();
			const token = sessionData.session?.access_token || '';
			if (!token) {
				if (active) {
					setError('Your admin session has expired. Sign in again.');
					setShowLogin(true);
					setLoading(false);
				}
				return;
			}
			if (active) {
				setLoading(true);
				setError('');
			}
			setToken(token);
			try {
				const response = await fetch('/api/admin/review', { headers: { Authorization: `Bearer ${token}` } });
				const result = await response.json() as Queue & { error?: string };
				if (response.status === 401) {
					if (active) {
						setError('Your admin session expired. Sign in again to refresh the queue.');
						setShowLogin(true);
						setLoading(false);
					}
					return;
				}
				if (!response.ok) {
					if (active) {
						setError(result.error || 'The review queue could not be loaded.');
						setLoading(false);
					}
					return;
				}
				if (active) {
					setQueue(result);
					setHasLoadedQueue(true);
					setError('');
					setLoading(false);
				}
			} catch (loadError) {
				if (active) {
					setError('The review queue could not be reached. Try again.');
					setLoading(false);
				}
				console.error('Admin review queue request failed:', loadError);
			}
		};
		void load();
		return () => { active = false; };
	}, [authLoading, refreshKey, user]);

	useEffect(() => {
		let active = true;
		const loadBootstrapStatus = async () => {
			try {
				const response = await fetch('/api/admin/accounts');
				const result = await response.json() as { bootstrapAvailable?: boolean; bootstrapConfigured?: boolean; error?: string };
				if (!response.ok) throw new Error(result.error || 'Admin account setup is unavailable.');
				if (active) {
					setBootstrapAvailable(Boolean(result.bootstrapAvailable));
					setBootstrapConfigured(Boolean(result.bootstrapConfigured));
					setBootstrapStatusError('');
				}
			} catch (statusError) {
				if (active) setBootstrapStatusError(statusError instanceof Error ? statusError.message : 'Admin account setup is unavailable.');
			} finally {
				if (active) setBootstrapStatusLoading(false);
			}
		};
		void loadBootstrapStatus();
		return () => { active = false; };
	}, [user?.id]);

	const review = async (kind: 'host_verification' | 'listing', id: string, decision: 'approved' | 'rejected') => {
		setBusyId(id);
		setError('');
		setNotice('');
		try {
			const response = await fetch('/api/admin/review', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
				body: JSON.stringify({ kind, id, decision }),
			});
			const result = await response.json() as { error?: string };
			if (response.status === 401) {
				setShowLogin(true);
				throw new Error('Your admin session expired. Sign in again to review this item.');
			}
			if (!response.ok) throw new Error(result.error || 'Review decision could not be saved.');
			setNotice('Review decision saved. The queue is refreshing with the latest status.');
			setRefreshKey(value => value + 1);
		} catch (reviewError) {
			setError(reviewError instanceof Error ? reviewError.message : 'Review decision could not be saved.');
		} finally {
			setBusyId('');
		}
	};

	const takeListingOffMarket = async (event: FormEvent<HTMLFormElement>, id: string) => {
		event.preventDefault();
		const reason = (listingHoldReasons[id] || '').trim();
		if (reason.length < 10) {
			setError('Explain why the property is being taken off the guest market (at least 10 characters).');
			return;
		}
		setBusyId(id);
		setError('');
		setNotice('');
		try {
			const response = await fetch('/api/admin/review', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
				body: JSON.stringify({ kind: 'listing_hold', id, reason }),
			});
			const result = await response.json() as { error?: string };
			if (response.status === 401) {
				setShowLogin(true);
				throw new Error('Your admin session expired. Sign in again before changing property availability.');
			}
			if (!response.ok) throw new Error(result.error || 'The property could not be taken off the guest market.');
			setListingHoldReasons(current => ({ ...current, [id]: '' }));
			setNotice('Property removed from guest search. The host was notified in their support inbox with your reason.');
			setRefreshKey(value => value + 1);
		} catch (moderationError) {
			setError(moderationError instanceof Error ? moderationError.message : 'The property could not be taken off the guest market.');
		} finally {
			setBusyId('');
		}
	};

	const restoreListing = async (id: string) => {
		setBusyId(id);
		setError('');
		setNotice('');
		try {
			const response = await fetch('/api/admin/review', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
				body: JSON.stringify({ kind: 'listing_restore', id }),
			});
			const result = await response.json() as { error?: string };
			if (response.status === 401) {
				setShowLogin(true);
				throw new Error('Your admin session expired. Sign in again before restoring this property.');
			}
			if (!response.ok) throw new Error(result.error || 'The property could not be restored to the guest market.');
			setNotice('Property restored to guest search. The host was notified in their support inbox.');
			setRefreshKey(value => value + 1);
		} catch (restoreError) {
			setError(restoreError instanceof Error ? restoreError.message : 'The property could not be restored to the guest market.');
		} finally {
			setBusyId('');
		}
	};

	const recordPayout = async (event: FormEvent<HTMLFormElement>, id: string) => {
		event.preventDefault();
		const reference = (payoutReferences[id] || '').trim();
		if (!reference) {
			setError('Enter the M-Pesa transaction reference before confirming a payout.');
			return;
		}
		setBusyId(id);
		setError('');
		setNotice('');
		try {
			const response = await fetch('/api/admin/review', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
				body: JSON.stringify({ kind: 'payout', id, reference }),
			});
			const result = await response.json() as { error?: string };
			if (response.status === 401) {
				setShowLogin(true);
				throw new Error('Your admin session expired. Sign in again; the payout reference is still in the form.');
			}
			if (!response.ok) throw new Error(result.error || 'The host payout could not be recorded.');
			setNotice('M-Pesa host payout and transaction reference recorded.');
			setPayoutReferences(current => ({ ...current, [id]: '' }));
			setRefreshKey(value => value + 1);
		} catch (payoutError) {
			setError(payoutError instanceof Error ? payoutError.message : 'The host payout could not be recorded.');
		} finally {
			setBusyId('');
		}
	};

	const createAdminAccount = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!accountMode) return;
		setAccountBusy(true);
		setAccountError('');
		setError('');
		setNotice('');
		try {
			const headers: HeadersInit = { 'Content-Type': 'application/json' };
			if (accountMode === 'create' && token) headers.Authorization = `Bearer ${token}`;
			const response = await fetch('/api/admin/accounts', {
				method: 'POST',
				headers,
				body: JSON.stringify({
					action: accountMode,
					...accountFields,
				}),
			});
			const result = await response.json() as {
				created?: boolean;
				access_token?: string;
				refresh_token?: string;
				record?: AppProfile;
				error?: string;
			};
			if (!response.ok) throw new Error(result.error || 'Admin account could not be created.');

			if (accountMode === 'bootstrap' && result.access_token && result.refresh_token && result.record) {
				const { error: sessionError } = await supabase.auth.setSession({
					access_token: result.access_token,
					refresh_token: result.refresh_token,
				});
				if (sessionError) throw sessionError;
				setNotice('First admin account created. You are now signed in.');
				setBootstrapAvailable(false);
				setRefreshKey(value => value + 1);
			} else if (accountMode === 'bootstrap' && result.created) {
				setNotice(result.error || 'Admin account created. Sign in with its phone number and password.');
				setBootstrapAvailable(false);
				setShowLogin(true);
			} else if (accountMode === 'create' && result.created) {
				setNotice('Admin account created. They can now sign in with their phone number and password.');
			} else {
				throw new Error(result.error || 'Admin account was not created.');
			}
			setAccountFields(emptyAdminAccount);
			setAccountMode(null);
		} catch (createError) {
			setAccountError(createError instanceof Error ? createError.message : 'Admin account could not be created.');
		} finally {
			setAccountBusy(false);
		}
	};

	return <main className="admin-page">
		<header className="host-page-header"><BrandLogo/><span>ADMIN PORTAL</span>{user?.role === 'admin' && <button type="button" className="host-sign-out" onClick={() => void logout()}><LogOut size={15}/> Sign out</button>}</header>
		<div className="admin-content">
			<div className="admin-title-row"><div><span className="eyebrow">MARKETPLACE OPERATIONS</span><h1>Admin dashboard</h1><p>Verify hosts, manage existing property reviews, and assist guests.</p></div>{user?.role === 'admin' && <div className="admin-buttons"><button className="admin-create-button" onClick={() => { setAccountMode('create'); setAccountFields(emptyAdminAccount); setAccountError(''); }}><UserPlus size={15}/> Create admin</button><a className="host-contact-button" href="/messages"><LifeBuoy size={16}/> Support inbox</a><button className="admin-refresh" onClick={() => setRefreshKey(value => value + 1)} aria-label="Refresh review queue"><RefreshCw size={17}/></button></div>}</div>
			{user && user.role !== 'admin' && <div className="host-inline-message error" role="alert">This area is for AIR H&amp;L administrators only. <button className="admin-switch-account" onClick={logout}>Sign out to switch accounts <LogOut size={14}/></button></div>}
			{!user && !loading && <div className="host-panel"><p>Sign in with an AIR H&amp;L admin account to review host documents, approve stays, and assist guests.</p><div className="admin-entry-actions"><button className="primary-btn" onClick={() => setShowLogin(true)}>Admin sign in</button>{bootstrapAvailable && <button className="admin-create-button" onClick={() => { setAccountMode('bootstrap'); setAccountFields(emptyAdminAccount); setAccountError(''); }}>Create first admin account</button>}</div>{bootstrapStatusLoading && <p>Checking first-admin setup…</p>}{bootstrapStatusError && <p className="host-inline-message error" role="alert">{bootstrapStatusError}</p>}{!bootstrapStatusLoading && !bootstrapStatusError && !bootstrapAvailable && <p>{bootstrapConfigured ? 'First-admin setup has already been used.' : 'First-admin setup is disabled. Configure ADMIN_BOOTSTRAP_SECRET with at least 32 characters on the server.'}</p>}</div>}
			{accountMode && <section className="host-panel admin-account-panel">
				<h2>{accountMode === 'bootstrap' ? 'Create the first admin account' : 'Create an admin account'}</h2>
				<p>{accountMode === 'bootstrap' ? 'Use the one-time setup code configured by the site operator.' : 'The new administrator can sign in with the phone number and password you set.'}</p>
				<form className="host-form" onSubmit={createAdminAccount}>
					<label>Full name<input required minLength={2} maxLength={120} value={accountFields.fullName} onChange={event => setAccountFields(current => ({ ...current, fullName: event.target.value }))}/></label>
					<label>Phone number<input required type="tel" autoComplete="tel" placeholder="+254 7XX XXX XXX" value={accountFields.phone} onChange={event => setAccountFields(current => ({ ...current, phone: event.target.value }))}/></label>
					<label>Email address<input required type="email" autoComplete="email" value={accountFields.email} onChange={event => setAccountFields(current => ({ ...current, email: event.target.value }))}/></label>
					<label>Password<input required type="password" minLength={10} maxLength={72} autoComplete="new-password" value={accountFields.password} onChange={event => setAccountFields(current => ({ ...current, password: event.target.value }))}/></label>
					{accountMode === 'bootstrap' && <label>One-time setup code<input required type="password" autoComplete="one-time-code" value={accountFields.bootstrapSecret} onChange={event => setAccountFields(current => ({ ...current, bootstrapSecret: event.target.value }))}/></label>}
					{accountError && <p className="host-inline-message error" role="alert">{accountError}</p>}
					<div className="admin-account-actions"><button type="submit" disabled={accountBusy}>{accountBusy ? 'Creating account…' : 'Create admin account'}</button><button type="button" onClick={() => { setAccountMode(null); setAccountError(''); }}>Cancel</button></div>
				</form>
			</section>}
			{loading && !hasLoadedQueue && user?.role === 'admin' && <div className="host-panel admin-loading-skeleton" role="status" aria-label="Loading review queue"><Skeleton/><Skeleton/><Skeleton/><Skeleton/></div>}
			{loading && hasLoadedQueue && <p className="host-inline-message" role="status">Refreshing the review queue. Current items remain on screen.</p>}
			{error && <div className="host-inline-message error" role="alert">{error}{user?.role === 'admin' && <button className="host-submit-link" onClick={() => setRefreshKey(value => value + 1)}>Refresh queue</button>}</div>}
			{notice && <div className="host-inline-message success" role="status">{notice}</div>}
			{hasLoadedQueue && user?.role === 'admin' && <>
				<section className="admin-stat-grid" aria-label="Marketplace totals">
					<article className="admin-stat-card"><span>All properties</span><strong>{queue.stats.totalProperties.toLocaleString()}</strong></article>
					<article className="admin-stat-card"><span>Verified hosts</span><strong>{queue.stats.verifiedHosts.toLocaleString()}</strong></article>
					<article className="admin-stat-card"><span>Hosts pending verification</span><strong>{queue.stats.pendingHosts.toLocaleString()}</strong></article>
				</section>
				<section className="host-panel"><h2><FileCheck2 size={20}/> Host verification ({queue.verifications.length})</h2>
					{queue.verifications.length ? <div className="admin-queue">{queue.verifications.map(item => <article key={item.id}>
						<div className="admin-card-heading"><div><strong>{item.document_type.replace('_', ' ')}</strong><span>Host {item.host_id.slice(0, 8).toUpperCase()} · {new Date(item.created_at).toLocaleDateString()}</span>{item.contact_phone && <span>Contact: <a className="admin-phone-link" href={`tel:${item.contact_phone}`}>{item.contact_phone}</a></span>}</div><BadgeCheck size={18}/></div>
						<a className="admin-document" href={item.document_url} target="_blank" rel="noreferrer">Open private verification document</a>
						<div className="admin-buttons"><button onClick={() => void review('host_verification', item.id, 'approved')} disabled={busyId === item.id}>Approve</button><button onClick={() => void review('host_verification', item.id, 'rejected')} disabled={busyId === item.id}>Reject</button></div>
					</article>)}</div> : <p>No host documents are waiting for review. New applications will appear here when hosts submit them.</p>}
				</section>
				<section className="host-panel"><h2><Building2 size={20}/> All property listings ({queue.stats.totalProperties})</h2>
					{queue.listings.length ? <div className="admin-queue">{queue.listings.map(item => <article key={item.id}>
						<div className="admin-card-heading"><div><strong>{item.name}</strong><span>{item.category} · {item.city}, {item.county} · Host {item.host_name || item.host_id.slice(0, 8).toUpperCase()}</span><span className={`listing-status status-${item.status}`}>{item.admin_hold_reason ? 'pending admin review' : item.status.replace('_', ' ')}</span>{item.contact_phone && <span>Contact: <a className="admin-phone-link" href={`tel:${item.contact_phone}`}>{item.contact_phone}</a></span>}</div></div>
						<p>{item.description}</p>
						{item.photos.length > 0 && <div className="admin-photo-row">{item.photos.map((photo, index) => <a href={photo} key={photo} target="_blank" rel="noreferrer"><img src={photo} alt={`${item.name} review photo ${index + 1}`}/></a>)}</div>}
						<div className="admin-ownership-documents"><strong>Property proof: {item.ownership_document_type ? item.ownership_document_type.replace('_', ' ') : 'not provided'}</strong>{item.ownership_documents.length ? item.ownership_documents.map((document, index) => <a className="admin-document" href={document} key={document} target="_blank" rel="noreferrer">Open private property document {index + 1}</a>) : <span>No property documents are attached.</span>}</div>
						{item.admin_hold_reason && <><p className="admin-hold-reason"><strong>Admin hold reason:</strong> {item.admin_hold_reason}</p><div className="admin-buttons"><button onClick={() => void restoreListing(item.id)} disabled={busyId === item.id}>{busyId === item.id ? 'Restoring…' : 'Restore to guest market'}</button></div></>}
						{item.status === 'pending_review' && !item.admin_hold_reason && <div className="admin-buttons"><button onClick={() => void review('listing', item.id, 'approved')} disabled={busyId === item.id}>Publish</button><button onClick={() => void review('listing', item.id, 'rejected')} disabled={busyId === item.id}>Reject</button></div>}
						{item.status === 'published' && <form className="admin-hold-form" onSubmit={event => void takeListingOffMarket(event, item.id)}>
							<label>Reason for taking this property off the guest market<textarea required minLength={10} maxLength={1000} value={listingHoldReasons[item.id] || ''} onChange={event => setListingHoldReasons(current => ({ ...current, [item.id]: event.target.value }))} placeholder="Explain what needs to be reviewed or corrected."/></label>
							<button type="submit" disabled={busyId === item.id}>{busyId === item.id ? 'Taking off market…' : 'Take off market and notify host'}</button>
						</form>}
					</article>)}</div> : <p>No properties have been posted by hosts yet.</p>}
				</section>
				<section className="host-panel"><h2><Building2 size={20}/> M-Pesa host payouts ({queue.payouts.length})</h2>
					<p>Send each payout externally after confirming the guest payment, then enter its M-Pesa receipt reference here. The dashboard records the reference; it does not send money or verify the receipt with Daraja. Recording a payout removes it from this queue; the property stays published and a new payout appears after its next paid booking.</p>
					{queue.payouts.length ? <div className="admin-queue">{queue.payouts.map(item => <article key={item.id}>
						<div className="admin-card-heading"><div><strong>{item.listing_name}</strong><span>Booking {item.booking_id.slice(0, 8).toUpperCase()} · {item.check_in} to {item.check_out} · {item.guests} {item.guests === 1 ? 'guest' : 'guests'}</span><span>{item.host_name || `Host ${item.host_id.slice(0, 8).toUpperCase()}`}</span></div></div>
						<div className="admin-card-heading"><div><strong>Guest: {item.guest_name || 'Guest'}</strong>{item.guest_email && <span>Email: {item.guest_email}</span>}{item.guest_phone && <span>Phone: {item.guest_phone}</span>}</div></div>
						<div className="admin-payout-breakdown"><span>Guest payment: KSh {item.total_kes.toLocaleString()}</span><span>AIR H&amp;L 5% commission: KSh {item.commission_kes.toLocaleString()}</span><strong>Send to host: KSh {item.amount_kes.toLocaleString()}</strong></div>
						<p className={item.payout_phone ? '' : 'admin-missing-payout'}>M-Pesa payout number: {item.payout_phone || 'Not set — ask the host to add one before sending.'}</p>
						<form className="admin-payout-form" onSubmit={event => void recordPayout(event, item.id)}>
							<label>M-Pesa transaction reference<input required maxLength={80} pattern="[A-Za-z0-9-]{4,80}" value={payoutReferences[item.id] || ''} onChange={event => setPayoutReferences(current => ({ ...current, [item.id]: event.target.value }))} placeholder="e.g. QJK7H2ABCD"/></label>
							<button type="submit" disabled={busyId === item.id || !item.payout_phone}>{busyId === item.id ? 'Recording…' : 'Confirm payout sent'}</button>
						</form>
					</article>)}</div> : <p>No confirmed guest payments are awaiting host payout. A new payout appears here after a guest payment is confirmed.</p>}
				</section>
			</>}
		</div>
		{showLogin && <AccountDialog mode="login" adminIntent redirectOnSuccess={false} onMode={() => undefined} onClose={() => setShowLogin(false)} onSuccess={() => setRefreshKey(value => value + 1)}/>}
	</main>;
}
