import type { Route } from './+types/home';
import { seo } from '@/lib/seo';
import { MagazineApp } from '@/components/home/magazine-app';

export const meta: Route.MetaFunction = ({ matches, location }) => {
  return seo({ matches, location }, {
    title: 'AIR H&L — Kenya’s Home Away From Home',
    description: 'Discover welcoming stays, local hosts, and memorable experiences across Kenya with AIR H&L.',
  });
};
export default function HomePage() { return <MagazineApp/>; }
