import type { Route } from '../routes/+types/home';

type SeoOptions = {
  title: string;
  description: string;
};

export function seo(
  { matches, location }: Pick<Route.MetaArgs, 'matches' | 'location'>,
  { title, description }: SeoOptions,
): Route.MetaDescriptors {
  const rootData = matches.find(match => match?.id === 'root')?.loaderData as
    | { origin?: string }
    | undefined;
  const canonical = rootData?.origin
    ? new URL(location.pathname + location.search, rootData.origin).toString()
    : undefined;

  return [
    { title },
    { name: 'description', content: description },
    ...(canonical ? [{ tagName: 'link' as const, rel: 'canonical', href: canonical }] : []),
    { property: 'og:title', content: title },
    { property: 'og:description', content: description },
    ...(canonical ? [{ property: 'og:url', content: canonical }] : []),
  ];
}
