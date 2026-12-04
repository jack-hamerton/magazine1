import { Home } from 'lucide-react';

type BrandLogoProps = {
	href?: string;
	className?: string;
};

export function BrandLogo({ href = '/', className = 'wordmark' }: BrandLogoProps) {
	return <a className={className} href={href} aria-label="AIR H&L home">
		<span className="wordmark-icon"><Home size={18} strokeWidth={2.5} /></span>
		<span>AIR <b>H&amp;L</b><small>FEELS LIKE HOME</small></span>
	</a>;
}
