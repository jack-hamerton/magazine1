import type { Route } from './+types/home';
import { seo } from '@/lib/seo';
import { homeMetaDescription } from '@/lib/site-copy';
import { MagazineApp } from '@/components/home/magazine-app';

export const meta: Route.MetaFunction = ({ matches, location }) => {
  return seo({ matches, location }, {
    title: 'AIR H&L | Kenya Stays & Local Hosts',
    description: homeMetaDescription,
  });
};
export default function HomePage() { return <MagazineApp/>; }
