import type { Route } from './+types/home';
import { seo } from '@/lib/seo';
import { MagazineApp } from '@/components/home/magazine-app';

export const meta: Route.MetaFunction = ({ matches, location }) => {
  return seo({ matches, location }, {
    title: 'AIR H&L',
    description: 'Discover welcoming stays on local hosts properties, and memorable experiences across Kenya with Accomodation In Residential, Hotel and Loadge (AIR H&L).',
  });
};
export default function HomePage() { return <MagazineApp/>; }
