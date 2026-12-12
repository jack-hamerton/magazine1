import { useEffect, useState } from 'react';
import { Wifi, WifiOff } from 'lucide-react';

export function NetworkStatus() {
	const [online, setOnline] = useState(true);
	const [reconnected, setReconnected] = useState(false);

	useEffect(() => {
		let timer: number | undefined;
		const handleOffline = () => {
			if (timer) window.clearTimeout(timer);
			setOnline(false);
			setReconnected(false);
		};
		const handleOnline = () => {
			setOnline(true);
			setReconnected(true);
			timer = window.setTimeout(() => setReconnected(false), 5000);
		};

		setOnline(navigator.onLine);
		window.addEventListener('offline', handleOffline);
		window.addEventListener('online', handleOnline);
		return () => {
			if (timer) window.clearTimeout(timer);
			window.removeEventListener('offline', handleOffline);
			window.removeEventListener('online', handleOnline);
		};
	}, []);

	if (!online) {
		return <div className="network-notice offline" role="status">
			<WifiOff size={16}/>
			<p><strong>You are offline.</strong> Pages and stays already loaded on this device stay visible. Searching, sign-in, bookings, and messages need internet.</p>
		</div>;
	}

	if (reconnected) {
		return <div className="network-notice online" role="status">
			<Wifi size={16}/>
			<p><strong>Back online.</strong> You can retry any action that was interrupted.</p>
		</div>;
	}

	return null;
}
