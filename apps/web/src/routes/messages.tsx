import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { ImagePlus, MapPin, Send } from 'lucide-react';
import { BrandLogo } from '@/components/brand-logo';
import { AccountDialog } from '@/components/home/account-dialog';
import { Skeleton } from '@/components/ui/skeleton';
import supabase from '@/lib/supabase.client';

type Conversation = {
	key: string;
	id: string;
	kind: 'booking' | 'support';
	listing: string;
	listing_name: string;
	guest: string;
	host: string;
	check_in: string;
	check_out: string;
	subject: string;
	other_party_name: string;
	status: string;
};
type ChatMessage = {
	id: string;
	booking?: string;
	conversation?: string;
	sender: string;
	body: string;
	attachment?: string | null;
	attachment_type?: 'image' | 'audio' | 'location' | null;
	created: string;
};
type ReviewScores = {
	cleanliness: string;
	security: string;
	communication: string;
	value_for_money: string;
	location: string;
};

const attachmentTypes = new Map([['image/jpeg', 'image'], ['image/png', 'image'], ['image/webp', 'image'], ['audio/webm', 'audio'], ['audio/mp4', 'audio']]);
const emptyReviewScores: ReviewScores = { cleanliness: '', security: '', communication: '', value_for_money: '', location: '' };

function isSessionExpired(error: unknown) {
	return typeof error === 'object' && error !== null && 'status' in error && error.status === 401;
}

function expiredSessionError() {
	return Object.assign(new Error('Your session expired. Sign in again to continue.'), { status: 401 });
}

export default function MessagesPage() {
	const [searchParams] = useSearchParams();
	const startBookingId = searchParams.get('bookingId') || '';
	const startSupport = searchParams.get('support') === '1';
	const [session, setSession] = useState<{ id: string; token: string; role: string } | null>(null);
	const [conversations, setConversations] = useState<Conversation[]>([]);
	const [selectedId, setSelectedId] = useState('');
	const [messages, setMessages] = useState<ChatMessage[]>([]);
	const [loadedMessagesKey, setLoadedMessagesKey] = useState('');
	const messagesCache = useRef(new Map<string, ChatMessage[]>());
	const [attachmentUrls, setAttachmentUrls] = useState<Record<string, string>>({});
	const [body, setBody] = useState('');
	const [reviewTarget, setReviewTarget] = useState('');
	const [reviewSubmitted, setReviewSubmitted] = useState(false);
	const [reviewRating, setReviewRating] = useState(5);
	const [reviewScores, setReviewScores] = useState<ReviewScores>(emptyReviewScores);
	const [reviewBody, setReviewBody] = useState('');
	const [loading, setLoading] = useState(true);
	const [messagesLoading, setMessagesLoading] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState('');
	const [showLogin, setShowLogin] = useState(false);
	const [refreshKey, setRefreshKey] = useState(0);

	const selected = useMemo(() => conversations.find(conversation => conversation.key === selectedId) ?? null, [conversations, selectedId]);
	const currentMessagesKey = selected && session ? `${session.id}:${selected.key}` : '';
	const sessionErrorMessage = (draft = false) => `Your session expired. Sign in again to continue.${draft ? ' Your message is still in the box.' : ''}`;
	const appendMessage = (message: ChatMessage) => {
		if (!currentMessagesKey) return;
		setMessages(current => {
			if (current.some(existing => existing.id === message.id)) return current;
			const next = [...current, message];
			messagesCache.current.set(currentMessagesKey, next);
			return next;
		});
	};

	useEffect(() => {
		let active = true;
		const loadConversations = async () => {
			const { data: sessionData } = await supabase.auth.getSession();
			const authSession = sessionData.session;
			if (!authSession) {
				if (active) {
					setShowLogin(true);
					setError('Sign in to view your conversations.');
					setLoading(false);
				}
				return;
			}
			try {
				const { data: activeUser, error: profileError } = await supabase.from('profiles')
					.select('id,role').eq('id', authSession.user.id).single();
				if (profileError) throw profileError;
				if (!activeUser) throw new Error('Your account profile could not be loaded.');
				const bookingResult = activeUser.role === 'admin'
					? { data: [], error: null }
					: await supabase.from('bookings')
						.select('id,listing_id,guest_id,check_in,check_out,status,listing:listings!inner(name,host_id)')
						.in('status', ['confirmed', 'checked_in', 'checked_out', 'disputed'])
						.order('created_at', { ascending: false });
				if (bookingResult.error) throw bookingResult.error;
				let startedSupportConversationId = '';
				if (startSupport && activeUser.role !== 'admin') {
					const startResponse = await fetch('/api/chat', {
						method: 'POST',
						headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authSession.access_token}` },
						body: JSON.stringify({ action: 'start', kind: 'support' }),
					});
					const startResult = await startResponse.json() as { conversation?: { id: string }; error?: string };
					if (startResponse.status === 401) throw expiredSessionError();
					if (!startResponse.ok || !startResult.conversation) throw new Error(startResult.error || 'Conversation could not be started.');
					startedSupportConversationId = startResult.conversation.id;
				}
				const directResponse = await fetch('/api/chat', { headers: { Authorization: `Bearer ${authSession.access_token}` } });
				const directResult = await directResponse.json() as { conversations?: Omit<Conversation, 'key' | 'check_in' | 'check_out'>[]; error?: string };
				if (directResponse.status === 401) throw expiredSessionError();
				if (!directResponse.ok || !directResult.conversations) throw new Error(directResult.error || 'Conversations could not be loaded.');
				if (!active) return;
				setSession({ id: activeUser.id, token: authSession.access_token, role: activeUser.role });
				const bookingConversations: Conversation[] = (bookingResult.data || []).map(record => ({
					key: `booking:${record.id}`,
					id: record.id,
					kind: 'booking',
					listing: record.listing_id,
					listing_name: record.listing[0]?.name || '',
					guest: record.guest_id,
					host: '',
					check_in: record.check_in,
					check_out: record.check_out,
					subject: '',
					other_party_name: '',
					status: record.status,
				}));
				const directConversations: Conversation[] = directResult.conversations.map(conversation => ({
					...conversation,
					key: `direct:${conversation.id}`,
					check_in: '',
					check_out: '',
				}));
				const allConversations: Conversation[] = [...directConversations, ...bookingConversations];
				setConversations(allConversations);
				const requestedBookingKey = startBookingId ? `booking:${startBookingId}` : '';
				const requestedBookingExists = allConversations.some(conversation => conversation.key === requestedBookingKey);
				setSelectedId(startedSupportConversationId
					? `direct:${startedSupportConversationId}`
					: requestedBookingExists ? requestedBookingKey : startBookingId ? '' : current => current || allConversations[0]?.key || '');
				setError(startBookingId && !requestedBookingExists
					? 'A confirmed booking is required before you can message the host.'
					: '');
				setLoading(false);
			} catch (bookingError) {
				if (active) {
					const expired = isSessionExpired(bookingError);
					setError(expired
						? sessionErrorMessage()
						: !navigator.onLine ? 'You are offline. Reconnect to load conversations; conversations already on screen remain available.' : 'Your conversations could not be loaded. Check your connection and try again.');
					if (expired) setShowLogin(true);
					setLoading(false);
				}
				console.error('Conversations could not be loaded:', bookingError);
			}
		};
		void loadConversations();
		return () => { active = false; };
	}, [refreshKey, startBookingId, startSupport]);

	useEffect(() => {
		if (!selected || !session) return;
		let active = true;
		const cacheKey = `${session.id}:${selected.key}`;
		const hasCachedMessages = messagesCache.current.has(cacheKey);
		setLoadedMessagesKey(cacheKey);
		setMessages(messagesCache.current.get(cacheKey) || []);
		setMessagesLoading(!hasCachedMessages);
		const loadMessages = async () => {
			try {
				if (selected.kind === 'booking') {
					const { data, error: messageError } = await supabase.from('messages')
						.select('id,booking_id,sender_id,body,attachment_path,attachment_type,created_at')
						.eq('booking_id', selected.id).order('created_at');
					if (messageError) throw messageError;
					const nextMessages = (data || []).map(message => ({
						id: message.id,
						booking: message.booking_id,
						sender: message.sender_id,
						body: message.body,
						attachment: message.attachment_path,
						attachment_type: message.attachment_type,
						created: message.created_at,
					}));
					messagesCache.current.set(cacheKey, nextMessages);
					if (active) setMessages(nextMessages);
				} else {
					const response = await fetch(`/api/chat?conversationId=${encodeURIComponent(selected.id)}`, {
						headers: { Authorization: `Bearer ${session.token}` },
					});
					const result = await response.json() as { messages?: ChatMessage[]; error?: string };
					if (response.status === 401) throw expiredSessionError();
					if (!response.ok || !result.messages) throw new Error(result.error || 'Messages could not be loaded.');
					messagesCache.current.set(cacheKey, result.messages);
					if (active) setMessages(result.messages);
				}
			} catch (messagesError) {
				if (active) {
					const expired = isSessionExpired(messagesError);
					setError(expired
						? sessionErrorMessage(true)
						: !navigator.onLine ? 'You are offline. Previously loaded messages stay on screen; reconnect to load newer messages.' : 'Messages could not be loaded. Check your connection and try again.');
					if (expired) setShowLogin(true);
				}
				console.error('Conversation messages could not be loaded:', messagesError);
			} finally {
				if (active) setMessagesLoading(false);
			}
		};
		void loadMessages();
		let pollTimer: number | undefined;
		let channel: ReturnType<typeof supabase.channel> | undefined;
		if (selected.kind === 'booking') {
			channel = supabase.channel(`booking-messages-${selected.id}`)
				.on('postgres_changes', {
					event: 'INSERT',
					schema: 'public',
					table: 'messages',
					filter: `booking_id=eq.${selected.id}`,
				}, payload => {
					const row = payload.new as {
						id: string; booking_id: string; sender_id: string; body: string;
						attachment_path: string | null; attachment_type: ChatMessage['attachment_type']; created_at: string;
					};
					if (!active) return;
					const message: ChatMessage = {
						id: row.id, booking: row.booking_id, sender: row.sender_id, body: row.body,
						attachment: row.attachment_path, attachment_type: row.attachment_type, created: row.created_at,
					};
					appendMessage(message);
				})
				.subscribe(status => {
					if (status === 'CHANNEL_ERROR' && active) setError('Live messaging is temporarily disconnected. Refresh to try again.');
				});
		} else {
			pollTimer = window.setInterval(() => { void loadMessages(); }, 6000);
		}
		return () => {
			active = false;
			if (pollTimer) window.clearInterval(pollTimer);
			if (channel) void supabase.removeChannel(channel);
		};
	}, [selected, session]);

	useEffect(() => {
		if (!selected || !session || selected.kind !== 'booking') {
			setReviewTarget('');
			setReviewSubmitted(false);
			return;
		}
		if (selected.status !== 'checked_out') {
			setReviewTarget('');
			setReviewSubmitted(false);
			return;
		}
		let active = true;
		const loadReviewState = async () => {
			try {
				const response = await fetch(`/api/reviews?bookingId=${encodeURIComponent(selected.id)}`, {
					headers: { Authorization: `Bearer ${session.token}` },
				});
				const result = await response.json() as { targetId?: string; submitted?: boolean; error?: string };
				if (response.status === 401) throw expiredSessionError();
				if (!response.ok) throw new Error(result.error || 'Review options could not be loaded.');
				if (!active) return;
				setReviewTarget(result.targetId || '');
				setReviewSubmitted(Boolean(result.submitted));
			} catch (reviewError) {
				if (!active) return;
				setError('Review options for this booking could not be loaded.');
				console.error('Booking review state could not be loaded:', reviewError);
			}
		};
		void loadReviewState();
		return () => { active = false; };
	}, [selected, session]);

	useEffect(() => {
		if (!selected || selected.kind !== 'booking' || !messages.length) return;
		let active = true;
		const loadAttachmentUrls = async () => {
			try {
				const paths = messages.filter(message => message.attachment && !attachmentUrls[message.id]);
				const results = await Promise.all(paths.map(async message => {
					const { data, error: storageError } = await supabase.storage
						.from('chat-attachments').createSignedUrl(message.attachment!, 300);
					if (storageError) throw storageError;
					return [message.id, data.signedUrl] as const;
				}));
				if (active) setAttachmentUrls(current => ({ ...current, ...Object.fromEntries(results) }));
			} catch (tokenError) {
				if (active) setError('Chat attachments could not be accessed.');
				console.error('Chat attachment URLs could not be created:', tokenError);
			}
		};
		void loadAttachmentUrls();
		return () => { active = false; };
	}, [attachmentUrls, messages, selected]);

	const sendMessage = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!selected || !session || !body.trim()) return;
		setBusy(true);
		setError('');
		const text = body.trim();
		try {
			if (selected.kind === 'booking') {
				const { error: sendError } = await supabase.from('messages').insert({
					booking_id: selected.id,
					sender_id: session.id,
					body: text,
				});
				if (sendError) throw sendError;
			} else {
				const response = await fetch('/api/chat', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.token}` },
					body: JSON.stringify({ action: 'send', conversationId: selected.id, body: text }),
				});
				const result = await response.json() as { message?: ChatMessage; error?: string };
				const newMessage = result.message;
				if (response.status === 401) throw expiredSessionError();
				if (!response.ok || !newMessage) throw new Error(result.error || 'Your message could not be sent.');
				appendMessage(newMessage);
			}
			setBody('');
		} catch (sendError) {
			if (isSessionExpired(sendError)) {
				setError(sessionErrorMessage(true));
				setShowLogin(true);
			} else {
				setError(!navigator.onLine
					? 'You are offline. Your message is still in the box; reconnect and send it again.'
					: sendError instanceof TypeError
						? 'The connection was interrupted. Your message is still in the box; try sending it again.'
						: sendError instanceof Error ? sendError.message : 'Your message could not be sent.');
			}
		} finally {
			setBusy(false);
		}
	};

	const submitReview = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!selected || !session || !reviewTarget || selected.status !== 'checked_out') return;
		setBusy(true);
		setError('');
		try {
			const response = await fetch('/api/reviews', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.token}` },
				body: JSON.stringify({
					bookingId: selected.id,
					revieweeId: reviewTarget,
					rating: reviewRating,
					scores: {
						cleanliness: reviewScores.cleanliness ? Number(reviewScores.cleanliness) : null,
						security: reviewScores.security ? Number(reviewScores.security) : null,
						communication: reviewScores.communication ? Number(reviewScores.communication) : null,
						value_for_money: reviewScores.value_for_money ? Number(reviewScores.value_for_money) : null,
						location: reviewScores.location ? Number(reviewScores.location) : null,
					},
					body: reviewBody.trim(),
				}),
			});
			const result = await response.json() as { error?: string };
			if (response.status === 401) throw expiredSessionError();
			if (!response.ok) throw new Error(result.error || 'Your review could not be submitted. Please try again.');
			setReviewSubmitted(true);
		} catch (reviewError) {
			setError(isSessionExpired(reviewError)
				? sessionErrorMessage()
				: reviewError instanceof Error ? reviewError.message : 'Your review could not be submitted.');
			if (isSessionExpired(reviewError)) setShowLogin(true);
		} finally {
			setBusy(false);
		}
	};

	const updateBookingStatus = async (status: 'checked_in' | 'checked_out') => {
		if (!selected || !session || selected.kind !== 'booking') return;
		setBusy(true);
		setError('');
		try {
			const response = await fetch('/api/bookings/status', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.token}` },
				body: JSON.stringify({ bookingId: selected.id, status }),
			});
			const result = await response.json() as { status?: string; error?: string };
			if (response.status === 401) throw expiredSessionError();
			if (!response.ok || result.status !== status) throw new Error(result.error || 'Booking status could not be updated.');
			setConversations(current => current.map(conversation => conversation.key === selected.key ? { ...conversation, status } : conversation));
		} catch (statusError) {
			setError(isSessionExpired(statusError)
				? sessionErrorMessage()
				: statusError instanceof Error ? statusError.message : 'Booking status could not be updated.');
			if (isSessionExpired(statusError)) setShowLogin(true);
		} finally {
			setBusy(false);
		}
	};

	const sendAttachment = async (file: File) => {
		if (!selected || !session || selected.kind !== 'booking') return;
		const type = attachmentTypes.get(file.type);
		if (!type || file.size > 20 * 1024 * 1024) {
			setError('Choose a JPG, PNG, WebP, or audio file no larger than 20 MB.');
			return;
		}
		setBusy(true);
		setError('');
		try {
			const extension = file.name.split('.').pop()?.toLowerCase() || 'bin';
			const path = `${session.id}/${selected.id}/${crypto.randomUUID()}.${extension}`;
			const { error: uploadError } = await supabase.storage.from('chat-attachments').upload(path, file, {
				contentType: file.type,
				upsert: false,
			});
			if (uploadError) throw uploadError;
			const { error: insertError } = await supabase.from('messages').insert({
				booking_id: selected.id,
				sender_id: session.id,
				body: '',
				attachment_path: path,
				attachment_type: type,
			});
			if (insertError) {
				const { error: removeError } = await supabase.storage.from('chat-attachments').remove([path]);
				if (removeError) console.error('Uploaded chat attachment could not be removed:', removeError);
				throw insertError;
			}
		} catch (uploadError) {
			setError(isSessionExpired(uploadError)
				? sessionErrorMessage()
				: uploadError instanceof Error ? uploadError.message : 'Attachment could not be sent.');
			if (isSessionExpired(uploadError)) setShowLogin(true);
		} finally {
			setBusy(false);
		}
	};

	const shareLocation = () => {
		if (!selected || !session || selected.kind !== 'booking') return;
		if (!navigator.geolocation) {
			setError('Location sharing is not available in this browser.');
			return;
		}
		setBusy(true);
		navigator.geolocation.getCurrentPosition(async position => {
			try {
				const { error: locationError } = await supabase.from('messages').insert({
					booking_id: selected.id,
					sender_id: session.id,
					body: `Shared location: https://maps.google.com/?q=${position.coords.latitude},${position.coords.longitude}`,
					attachment_type: 'location',
				});
				if (locationError) throw locationError;
			} catch {
				setError('Your location could not be shared.');
			} finally {
				setBusy(false);
			}
		}, positionError => {
			setError(positionError.code === positionError.PERMISSION_DENIED
				? 'Location sharing was not allowed. You can still send a message or paste a map link.'
				: 'Your location could not be found. You can still send a message or paste a map link.');
			setBusy(false);
		}, { enableHighAccuracy: false, timeout: 10000 });
	};

	return <main className="messages-page">
		<header className="host-page-header"><BrandLogo/><span>MESSAGES</span></header>
		<div className="messages-layout">
			<aside className="conversation-list">
				<h1>{session?.role === 'admin' ? 'Support inbox' : 'Your conversations'}</h1>
				{loading ? <div className="conversation-skeleton" role="status" aria-label="Loading conversations"><Skeleton/><Skeleton/><Skeleton/></div> : conversations.length ? conversations.map(conversation => <button key={conversation.key} className={selectedId === conversation.key ? 'conversation-option active' : 'conversation-option'} onClick={() => { setSelectedId(conversation.key); setError(''); }}>
					<strong>{conversation.kind === 'booking' ? `Booking ${conversation.id.slice(0, 8).toUpperCase()}` : 'AIR H&L Support'}</strong>
					<span>{conversation.kind === 'booking' ? `${conversation.check_in} – ${conversation.check_out}` : `Chat with ${conversation.other_party_name}`}</span>
					<small>{conversation.status.replace('_', ' ')}</small>
				</button>) : <div className="messages-empty-state"><p>No conversations yet. After a booking is confirmed, you can message your host.</p><a className="conversation-support-link" href="/messages?support=1">Start a support conversation</a></div>}
			</aside>
			<section className="message-panel">
				{selected ? <>
					<header className="message-header"><div><strong>{selected.kind === 'booking' ? `Booking ${selected.id.slice(0, 8).toUpperCase()}` : 'AIR H&L Support'}</strong><span>{selected.kind === 'booking' ? `${selected.check_in} – ${selected.check_out}` : `Chat with ${selected.other_party_name}`}</span></div><div className="message-header-actions"><span className="listing-status">{selected.status.replace('_', ' ')}</span>{selected.kind === 'booking' && selected.guest === session?.id && selected.status === 'confirmed' && <button type="button" className="booking-status-action" onClick={() => void updateBookingStatus('checked_in')} disabled={busy}>Confirm check-in</button>}{selected.kind === 'booking' && selected.guest === session?.id && selected.status === 'checked_in' && <button type="button" className="booking-status-action" onClick={() => void updateBookingStatus('checked_out')} disabled={busy}>Confirm checkout</button>}</div></header>
					<div className="message-stream" aria-live="polite">
						{messagesLoading || loadedMessagesKey !== currentMessagesKey ? <div className="message-skeleton" role="status" aria-label="Loading messages"><Skeleton/><Skeleton/><Skeleton/></div> : messages.map(message => <article key={message.id} className={message.sender === session?.id ? 'chat-message own' : 'chat-message'}>
							{message.body && <p>{message.body}</p>}
							{message.attachment && attachmentUrls[message.id] && message.attachment_type === 'image' && <img src={attachmentUrls[message.id]} alt="Shared in the booking conversation"/>}
							{message.attachment && attachmentUrls[message.id] && message.attachment_type === 'audio' && <audio controls src={attachmentUrls[message.id]}/>}
							<time>{new Date(message.created).toLocaleString()}</time>
						</article>)}
						{!messagesLoading && loadedMessagesKey === currentMessagesKey && !messages.length && <p className="messages-empty">No messages yet. Send your first message below to start the conversation.</p>}
					</div>
					<form className="message-composer" onSubmit={sendMessage}>
						<input value={body} onChange={event => setBody(event.target.value)} maxLength={5000} placeholder="Write a message…" aria-label="Message" disabled={busy}/>
						{selected.kind === 'booking' && <>
							<label className="chat-action" title="Attach a photo or voice note"><ImagePlus size={18}/><input type="file" accept="image/jpeg,image/png,image/webp,audio/webm,audio/mp4" onChange={event => { const file = event.currentTarget.files?.[0]; if (file) void sendAttachment(file); event.currentTarget.value = ''; }} disabled={busy}/></label>
							<button className="chat-action" type="button" onClick={() => void shareLocation()} aria-label="Share current location" title="Share current location" disabled={busy}><MapPin size={18}/></button>
						</>}
						<button className="chat-send" type="submit" disabled={busy || !body.trim()} aria-label={busy ? 'Sending message' : 'Send message'}>{busy ? '…' : <Send size={17}/>}</button>
					</form>
					{selected.kind === 'booking' && selected.status === 'checked_out' && (reviewSubmitted
						? <div className="review-thanks" role="status"><strong>Thank you for sharing your experience.</strong><span>Your review is saved and will help future guests choose their stay.</span></div>
						: reviewTarget && <form className="booking-review" onSubmit={submitReview}>
							<h2>How was your stay?</h2>
							<label>Overall rating<select value={reviewRating} onChange={event => setReviewRating(Number(event.target.value))}>{[5, 4, 3, 2, 1].map(score => <option key={score} value={score}>{score} / 5</option>)}</select></label>
							<div className="review-score-grid">{([
								['cleanliness', 'Cleanliness'],
								['security', 'Security'],
								['communication', 'Communication'],
								['value_for_money', 'Value for money'],
								['location', 'Location'],
							] as const).map(([field, label]) => <label key={field}>{label}<select value={reviewScores[field]} onChange={event => setReviewScores(current => ({ ...current, [field]: event.target.value }))}><option value="">Skip</option>{[5, 4, 3, 2, 1].map(score => <option key={score} value={score}>{score} / 5</option>)}</select></label>)}</div>
							<label className="review-body">Your review<textarea value={reviewBody} onChange={event => setReviewBody(event.target.value)} maxLength={3000} rows={3} placeholder="Share helpful details for future guests…"/></label>
							<button className="primary-btn" type="submit" disabled={busy}>Submit review</button>
						</form>
					)}
				</> : <div className="messages-empty">{loading ? 'Loading your conversations…' : error || 'Choose a conversation to view messages.'}{error && <button type="button" className="messages-retry" onClick={() => setRefreshKey(value => value + 1)}>Try again</button>}</div>}
				{error && selected && <p className="messages-error" role="alert">{error}</p>}
			</section>
		</div>
		{showLogin && <AccountDialog
			mode="login"
			onMode={() => undefined}
			redirectOnSuccess={false}
			onClose={() => setShowLogin(false)}
			onSuccess={() => setRefreshKey(value => value + 1)}
		/>}
	</main>;
}
