import { MessageCircle } from 'lucide-react';

export function WhatsAppWidget() {
	return (
		<a
			className="whatsapp-widget"
			href="https://wa.me/254182055532?text=Hello%2C%20I%20need%20help%20with%20AIR%20H%26L"
			target="_blank"
			rel="noreferrer"
			aria-label="Chat with AIR H&L on WhatsApp"
			title="Chat with AIR H&L on WhatsApp"
		>
			<MessageCircle size={21} aria-hidden="true" />
			<span>WhatsApp</span>
		</a>
	);
}
