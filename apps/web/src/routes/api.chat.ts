import type { Route } from './+types/api.chat';
import { getSupabaseAdmin, getSupabaseUser, json, readJson } from '@/lib/supabase.server';

const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(value);

function serializeConversation(conversation: Record<string, unknown>, userId: string, userRole: string, guestName: string) {
	return {
		id: conversation.id,
		kind: 'support',
		guest: conversation.guest_id,
		host: '',
		listing: '',
		listing_name: '',
		subject: conversation.subject || '',
		status: conversation.status,
		other_party_name: userRole === 'admin' ? guestName || 'Guest' : 'AIR H&L Support',
		created: conversation.created_at,
	};
}

export async function loader({ request }: Route.LoaderArgs) {
	const userContext = await getSupabaseUser(request);
	if (userContext.error) return json({ error: 'Sign in to open your conversations.' }, userContext.error.status ?? 401);
	const user = userContext.data.user;
	const adminContext = await getSupabaseAdmin();
	if (adminContext.error || !adminContext.data) return json({ error: 'Chat is temporarily unavailable.' }, 503);
	const admin = adminContext.data;
	const conversationId = new URL(request.url).searchParams.get('conversationId') || '';

	try {
		if (conversationId) {
			if (!isUuid(conversationId)) return json({ error: 'Conversation not found.' }, 404);
			const { data: conversation, error: conversationError } = await admin.from('support_conversations')
				.select('id,guest_id,subject,status,created_at')
				.eq('id', conversationId)
				.maybeSingle();
			if (conversationError) throw conversationError;
			if (!conversation || (conversation.guest_id !== user.id && user.role !== 'admin')) {
				return json({ error: 'Conversation not found.' }, 404);
			}
			const [{ data: guest }, { data: messages, error: messagesError }] = await Promise.all([
				admin.from('profiles').select('full_name').eq('id', conversation.guest_id).maybeSingle(),
				admin.from('support_messages').select('id,conversation_id,sender_id,body,created_at')
					.eq('conversation_id', conversationId).order('created_at'),
			]);
			if (messagesError) throw messagesError;
			return json({
				conversation: serializeConversation(conversation, user.id, user.role, guest?.full_name || 'Guest'),
				messages: (messages || []).map(message => ({
					id: message.id,
					conversation: message.conversation_id,
					sender: message.sender_id,
					body: message.body,
					created: message.created_at,
				})),
			});
		}

		let query = admin.from('support_conversations').select('id,guest_id,subject,status,created_at').eq('kind', 'support');
		if (user.role !== 'admin') query = query.eq('guest_id', user.id);
		const { data: conversations, error } = await query.order('updated_at', { ascending: false });
		if (error) throw error;
		const guestIds = [...new Set((conversations || []).map(conversation => conversation.guest_id))];
		const { data: guests, error: guestsError } = guestIds.length
			? await admin.from('profiles').select('id,full_name').in('id', guestIds)
			: { data: [], error: null };
		if (guestsError) throw guestsError;
		const guestNames = new Map((guests || []).map(guest => [guest.id, guest.full_name]));
		return json({
			conversations: (conversations || []).map(conversation =>
				serializeConversation(conversation, user.id, user.role, guestNames.get(conversation.guest_id) || 'Guest')),
		});
	} catch (error) {
		console.error('Supabase chat could not be loaded:', error instanceof Error ? error.message : 'Unknown error');
		return json({ error: 'Conversations could not be loaded.' }, 503);
	}
}

export async function action({ request }: Route.ActionArgs) {
	if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
	const userContext = await getSupabaseUser(request);
	if (userContext.error) return json({ error: 'Sign in to send a message.' }, userContext.error.status ?? 401);
	const user = userContext.data.user;
	const body = await readJson(request);
	const action = body?.action;
	const adminContext = await getSupabaseAdmin();
	if (adminContext.error || !adminContext.data) return json({ error: 'Chat is temporarily unavailable.' }, 503);
	const admin = adminContext.data;

	try {
		if (action === 'start') {
			if (body?.kind === 'host') return json({ error: 'A confirmed booking is required before you can message the host.' }, 403);
			if (body?.kind !== 'support') return json({ error: 'Choose a valid conversation type.' }, 400);
			if (user.role === 'admin') return json({ error: 'Admins cannot start guest conversations.' }, 403);
			const { data: existing, error: lookupError } = await admin.from('support_conversations')
				.select('id,guest_id,subject,status,created_at')
				.eq('kind', 'support')
				.eq('guest_id', user.id)
				.eq('status', 'open')
				.maybeSingle();
			if (lookupError) throw lookupError;
			let conversation = existing;
			if (!conversation) {
				const { data: created, error: createError } = await admin.from('support_conversations')
					.insert({ kind: 'support', guest_id: user.id, subject: 'AIR H&L Support', status: 'open' })
					.select('id,guest_id,subject,status,created_at')
					.single();
				if (createError?.code === '23505') {
					const { data: concurrent, error: concurrentError } = await admin.from('support_conversations')
						.select('id,guest_id,subject,status,created_at')
						.eq('kind', 'support').eq('guest_id', user.id).eq('status', 'open').single();
					if (concurrentError) throw concurrentError;
					conversation = concurrent;
				} else if (createError) throw createError;
				else conversation = created;
			}
			return json({ conversation: serializeConversation(conversation, user.id, user.role, user.full_name) }, 201);
		}

		if (action === 'send') {
			const conversationId = typeof body?.conversationId === 'string' ? body.conversationId : '';
			const text = typeof body?.body === 'string' ? body.body.trim() : '';
			if (!isUuid(conversationId) || !text || text.length > 5000) return json({ error: 'Write a message up to 5,000 characters.' }, 400);
			const { data: conversation, error: conversationError } = await admin.from('support_conversations')
				.select('id,guest_id,status')
				.eq('id', conversationId)
				.maybeSingle();
			if (conversationError) throw conversationError;
			if (!conversation || (conversation.guest_id !== user.id && user.role !== 'admin')) return json({ error: 'Conversation not found.' }, 404);
			if (conversation.status !== 'open') return json({ error: 'This conversation is closed.' }, 409);
			const { data: message, error: messageError } = await admin.from('support_messages')
				.insert({ conversation_id: conversationId, sender_id: user.id, body: text })
				.select('id,conversation_id,sender_id,body,created_at')
				.single();
			if (messageError) throw messageError;
			return json({
				message: {
					id: message.id,
					conversation: message.conversation_id,
					sender: message.sender_id,
					body: message.body,
					created: message.created_at,
				},
			}, 201);
		}

		return json({ error: 'Unsupported chat action.' }, 400);
	} catch (error) {
		console.error('Supabase chat action failed:', error instanceof Error ? error.message : 'Unknown error');
		return json({ error: 'The chat request could not be completed.' }, 503);
	}
}
