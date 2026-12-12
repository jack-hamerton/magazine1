import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Heart,
  MapPin,
  Menu,
  Search,
  ShieldCheck,
  Star,
  Users,
  X,
} from 'lucide-react';
import { BrandLogo } from '@/components/brand-logo';
import { AccountDialog } from '@/components/home/account-dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/hooks/use-auth';
import { entireCountryDestination, stayDestinationGroups, type StayDestination } from '@/lib/kenya-destinations';
import { businessDescription } from '@/lib/site-copy';
import { amenityGroups, hasAmenity, isGuestFavourite, propertyTypeFilters } from '@/lib/stay-filters';

type Stay = {
  id: string;
  name: string;
  city: string;
  county: string;
  category: string;
  description: string;
  price: number;
  pricingMode: 'per_night' | 'per_guest_night';
  rating: number;
  reviews: number;
  photos: string[];
  bedrooms: number;
  beds: number;
  bathrooms: number;
  maxGuests: number;
  amenities: string[];
};
type ListingSearchRow = Omit<Stay, 'photos' | 'price' | 'pricingMode' | 'rating' | 'reviews' | 'maxGuests'> & {
  description: string;
  nightly_rate_kes: number;
  pricing_mode: 'per_night' | 'per_guest_night';
  rating: number;
  review_count: number;
  bedrooms: number;
  beds: number;
  bathrooms: number;
  max_guests: number;
  photos: string[];
};
type GoodToKnow = 'Guest favourites' | 'Free cancellation' | 'Pets allowed';
const goodToKnowOptions: GoodToKnow[] = ['Guest favourites', 'Free cancellation', 'Pets allowed'];

function isStay(value: unknown): value is Stay {
  if (!value || typeof value !== 'object') return false;
  const stay = value as Record<string, unknown>;
  return typeof stay.id === 'string'
    && typeof stay.name === 'string'
    && typeof stay.city === 'string'
    && typeof stay.county === 'string'
    && typeof stay.category === 'string'
    && typeof stay.description === 'string'
    && typeof stay.price === 'number'
    && (stay.pricingMode === 'per_night' || stay.pricingMode === 'per_guest_night')
    && typeof stay.rating === 'number'
    && typeof stay.reviews === 'number'
    && Array.isArray(stay.photos) && stay.photos.every(photo => typeof photo === 'string')
    && typeof stay.bedrooms === 'number'
    && typeof stay.beds === 'number'
    && typeof stay.bathrooms === 'number'
    && typeof stay.maxGuests === 'number'
    && Array.isArray(stay.amenities) && stay.amenities.every(amenity => typeof amenity === 'string');
}

function readCachedStays(key: string): Stay[] | null {
  try {
    const stored = window.sessionStorage.getItem(key);
    if (!stored) return null;
    const cached: unknown = JSON.parse(stored);
    if (Array.isArray(cached) && cached.every(isStay)) return cached;
    window.sessionStorage.removeItem(key);
    return null;
  } catch (error) {
    console.warn('Cached stays could not be read:', error);
    return null;
  }
}

function cacheStays(key: string, stays: Stay[]) {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(stays));
  } catch (error) {
    console.warn('Stays could not be cached for offline use:', error);
  }
}

function normalizeDestination(value: string) {
  return value.toLowerCase().replace(/\s+county$/, '').replace(/[^a-z0-9]/g, '');
}

function editDistance(left: string, right: string) {
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      current[rightIndex] = Math.min(
        current[rightIndex - 1] + 1,
        previous[rightIndex] + 1,
        previous[rightIndex - 1] + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[right.length];
}

const imageUrl = (id: string, width: number) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${width}&q=85`;

const featuredDestinations = [
  { name: 'Nairobi', region: 'CITY ESCAPES', image: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/be/Nairobi_skyline_from_Gem_Hotel.jpg/960px-Nairobi_skyline_from_Gem_Hotel.jpg', alt: 'Nairobi skyline from the Gem Hotel', photoTitle: 'Nairobi skyline from Gem Hotel', photographer: 'Daniel Case', source: 'https://commons.wikimedia.org/wiki/File:Nairobi_skyline_from_Gem_Hotel.jpg', license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/' },
  { name: 'Mombasa', region: 'INDIAN OCEAN COAST', image: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f0/Mombasa_Island.jpg/960px-Mombasa_Island.jpg', alt: 'Aerial view of Mombasa Island', photoTitle: 'Mombasa Island', photographer: 'Leo Hempstone', source: 'https://commons.wikimedia.org/wiki/File:Mombasa_Island.jpg', license: 'CC0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' },
  { name: 'Diani', region: 'BEACH & BREEZE', image: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/2/2d/Diani_Beach_Ukunda.jpg/960px-Diani_Beach_Ukunda.jpg', alt: 'Diani Beach in Ukunda', photoTitle: 'Diani Beach Ukunda', photographer: 'Lebu Ayiga', source: 'https://commons.wikimedia.org/wiki/File:Diani_Beach_Ukunda.jpg', license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/' },
  { name: 'Maasai Mara', region: 'WILDLIFE & WILDERNESS', image: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f3/Zebras_in_Masai_Mara%2C_Kenya.jpg/960px-Zebras_in_Masai_Mara%2C_Kenya.jpg', alt: 'Zebras in the Maasai Mara, Kenya', photoTitle: 'Zebras in Masai Mara, Kenya', photographer: 'PrismaBlau', source: 'https://commons.wikimedia.org/wiki/File:Zebras_in_Masai_Mara,_Kenya.jpg', license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/' },
  { name: 'Naivasha', region: 'LAKESIDE RETREATS', image: 'https://upload.wikimedia.org/wikipedia/commons/a/a6/Naivasha.jpg', alt: 'Naivasha town, Kenya', photoTitle: 'Naivasha', photographer: 'Rotsee2', source: 'https://commons.wikimedia.org/wiki/File:Naivasha.jpg', license: 'CC BY-SA 3.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0/' },
  { name: 'Nanyuki', region: 'MOUNTAIN COUNTRY', image: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/87/Nanyuki_main_street.jpg/960px-Nanyuki_main_street.jpg', alt: 'Shops along Nanyuki main street', photoTitle: 'Nanyuki main street', photographer: 'Christiaan Kooyman', source: 'https://commons.wikimedia.org/wiki/File:Nanyuki_main_street.jpg', license: 'CC BY-SA 3.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0/' },
  { name: 'Malindi', region: 'COASTAL GETAWAYS', image: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/9/9e/Pillar_of_Vasco_da_Gama.jpg/960px-Pillar_of_Vasco_da_Gama.jpg', alt: 'Vasco da Gama Pillar in Malindi', photoTitle: 'Pillar of Vasco da Gama', photographer: 'Mgiganteus', source: 'https://commons.wikimedia.org/wiki/File:Pillar_of_Vasco_da_Gama.jpg', license: 'CC BY-SA 3.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0/' },
  { name: 'Watamu', region: 'REEFS & BEACHES', image: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/81/Watamu_Beach%2C_Kenya.JPG/960px-Watamu_Beach%2C_Kenya.JPG', alt: 'Watamu Beach, Kenya', photoTitle: 'Watamu Beach, Kenya', photographer: 'Alsandro', source: 'https://commons.wikimedia.org/wiki/File:Watamu_Beach,_Kenya.JPG', license: 'CC BY-SA 3.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0/' },
  { name: 'Lamu', region: 'ISLAND HERITAGE', image: 'https://upload.wikimedia.org/wikipedia/commons/2/29/Lamu_Old_Town.jpg', alt: 'Historic Lamu Old Town', photoTitle: 'Lamu Old Town', photographer: 'Almaddy2022', source: 'https://commons.wikimedia.org/wiki/File:Lamu_Old_Town.jpg', license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/' },
  { name: 'Nakuru', region: 'RIFT VALLEY', image: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/9/9c/Golden_life_mall%2C_Nakuru.jpg/960px-Golden_life_mall%2C_Nakuru.jpg', alt: 'Golden Life Mall in Nakuru', photoTitle: 'Golden life mall, Nakuru', photographer: 'Leo Hempstone', source: 'https://commons.wikimedia.org/wiki/File:Golden_life_mall,_Nakuru.jpg', license: 'CC0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' },
  { name: 'Kisumu', region: 'LAKE VICTORIA', image: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/1f/Kisumu_rooftop.jpg/960px-Kisumu_rooftop.jpg', alt: 'Kisumu central business district from a rooftop', photoTitle: 'Kisumu rooftop', photographer: 'Leo Hempstone', source: 'https://commons.wikimedia.org/wiki/File:Kisumu_rooftop.jpg', license: 'CC0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' },
  { name: 'Eldoret', region: 'HIGHLAND COUNTRY', image: 'https://upload.wikimedia.org/wikipedia/commons/5/53/City_of_Champions_Monument%2C_Eldoret.jpg', alt: 'City of Champions monument in Eldoret', photoTitle: 'City of Champions Monument, Eldoret', photographer: 'Alfredo Genza', source: 'https://commons.wikimedia.org/wiki/File:City_of_Champions_Monument,_Eldoret.jpg', license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/' },
];

function toggleValue<T>(values: T[], value: T) {
  return values.includes(value) ? values.filter(item => item !== value) : [...values, value];
}

export function MagazineApp() {
  const [location, setLocation] = useState('');
  const [selectedDestination, setSelectedDestination] = useState<StayDestination | null>(null);
  const [destinationOpen, setDestinationOpen] = useState(false);
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [appliedCheckIn, setAppliedCheckIn] = useState('');
  const [appliedCheckOut, setAppliedCheckOut] = useState('');
  const [appliedGuests, setAppliedGuests] = useState<number | null>(null);
  const [guests, setGuests] = useState('1 guest');
  const [search, setSearch] = useState('');
  const [searchValidation, setSearchValidation] = useState('');
  const [searchValidationField, setSearchValidationField] = useState<'checkIn' | 'checkOut' | ''>('');
  const [searchRetry, setSearchRetry] = useState(0);
  const [slowSearch, setSlowSearch] = useState(false);
  const [loadedSearch, setLoadedSearch] = useState('');
  const [saved, setSaved] = useState<string[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [accountPanel, setAccountPanel] = useState<'login' | 'signup' | null>(null);
  const [accountReturnTo, setAccountReturnTo] = useState<string | null>(null);
  const [stays, setStays] = useState<Stay[]>([]);
  const [loadingStays, setLoadingStays] = useState(true);
  const [listingError, setListingError] = useState('');
  const [activePhotoIndexes, setActivePhotoIndexes] = useState<Record<string, number>>({});
  const [minimumPrice, setMinimumPrice] = useState('');
  const [maximumPrice, setMaximumPrice] = useState('');
  const [minimumRating, setMinimumRating] = useState('');
  const [selectedPropertyTypes, setSelectedPropertyTypes] = useState<string[]>([]);
  const [selectedSleeps, setSelectedSleeps] = useState<number[]>([]);
  const [selectedGoodToKnow, setSelectedGoodToKnow] = useState<GoodToKnow[]>([]);
  const [selectedAmenities, setSelectedAmenities] = useState<string[]>([]);
  const { user, isAuthenticated, isLoading: authLoading, logout } = useAuth();

  useEffect(() => {
    let active = true;
    const loadListings = async () => {
      setLoadingStays(true);
      setSlowSearch(false);
      setListingError('');
      const params = new URLSearchParams({
        location: search,
        checkIn: appliedCheckIn,
        checkOut: appliedCheckOut,
      });
      if (appliedGuests !== null) params.set('guests', String(appliedGuests));
      const cacheKey = `airhl:public-stays:${params.toString()}`;
      const cachedStays = readCachedStays(cacheKey);
      if (cachedStays) {
        setStays(cachedStays);
        setLoadedSearch(search);
      }
      try {
        const response = await fetch(`/api/listings/search?${params}`, { cache: 'no-store' });
        const result = await response.json() as { listings?: ListingSearchRow[]; error?: string };
        if (!response.ok || !result.listings) throw new Error(result.error || 'We could not load stays right now.');
        const listings = result.listings;
      if (active) {
        const nextStays = listings.map(listing => ({
          id: listing.id,
          name: listing.name,
          city: listing.city,
          county: listing.county,
          category: listing.category,
          description: listing.description || '',
          price: listing.nightly_rate_kes,
          pricingMode: listing.pricing_mode || 'per_night',
          rating: Number(listing.rating) || 0,
          reviews: Number(listing.review_count) || 0,
          bedrooms: Number(listing.bedrooms) || 0,
          beds: Number(listing.beds) || 0,
          bathrooms: Number(listing.bathrooms) || 0,
          maxGuests: Number(listing.max_guests) || 1,
          amenities: Array.isArray(listing.amenities) ? listing.amenities : [],
          photos: listing.photos.length ? listing.photos : [imageUrl('photo-1510414842594-a61c69b5ae57', 760)],
        }));
        setStays(nextStays);
        setLoadedSearch(search);
        cacheStays(cacheKey, nextStays);
        setListingError('');
        setLoadingStays(false);
      }
      } catch (error) {
        if (active) {
          const reason = !navigator.onLine || error instanceof TypeError
            ? 'The connection was interrupted. Check your internet; stays already loaded on this device remain available.'
            : error instanceof Error ? error.message : 'We could not load stays right now.';
          setListingError(reason);
          setLoadingStays(false);
        }
      }
    };
    void loadListings();
    return () => { active = false; };
  }, [appliedCheckIn, appliedCheckOut, appliedGuests, search, searchRetry]);

  useEffect(() => {
    if (!loadingStays) return;
    const timer = window.setTimeout(() => setSlowSearch(true), 5000);
    return () => window.clearTimeout(timer);
  }, [appliedCheckIn, appliedCheckOut, appliedGuests, loadingStays, search, searchRetry]);

  useEffect(() => {
    if (!stays.some(stay => stay.photos.length > 1)) return;

    const timer = window.setInterval(() => {
      setActivePhotoIndexes(current => {
        const next = { ...current };
        for (const stay of stays) {
          if (stay.photos.length > 1) {
            next[stay.id] = ((current[stay.id] ?? 0) + 1) % stay.photos.length;
          }
        }
        return next;
      });
    }, 4500);

    return () => window.clearInterval(timer);
  }, [stays]);

  const baseStays = useMemo(() => stays.filter(stay => {
    const matchesLocation = !loadedSearch || `${stay.city} ${stay.county} ${stay.name}`.toLowerCase().includes(loadedSearch.toLowerCase());
    return matchesLocation;
  }), [loadedSearch, stays]);

  const searchSuggestions = useMemo(() => {
    const query = normalizeDestination(loadedSearch);
    if (!query || query.length < 3) return [];
    const destinations = new Map<string, StayDestination>();
    for (const destination of stayDestinationGroups.flatMap(group => group.options)) {
      const key = normalizeDestination(destination.searchValue || destination.name);
      if (key && !destinations.has(key)) destinations.set(key, destination);
    }
    const maxDistance = query.length >= 5 ? 2 : 1;
    const matches = [...destinations.values()]
      .map(destination => ({
        destination,
        distance: editDistance(query, normalizeDestination(destination.searchValue || destination.name)),
      }))
      .filter(suggestion => suggestion.distance > 0 && suggestion.distance <= maxDistance)
      .sort((left, right) => left.distance - right.distance)
      .slice(0, 3);
    if (matches.length) return matches;
    return (stayDestinationGroups.find(group => group.name.startsWith('Popular'))?.options ?? [])
      .filter(destination => normalizeDestination(destination.searchValue || destination.name) !== query)
      .slice(0, 3)
      .map(destination => ({ destination, distance: 0 }));
  }, [loadedSearch]);

  const amenityCounts = useMemo(() => Object.fromEntries(
    amenityGroups.flatMap(group => group.options).map(option => [option, baseStays.filter(stay => hasAmenity(stay.amenities, option)).length]),
  ) as Record<string, number>, [baseStays]);
  const propertyTypeCounts = useMemo(() => Object.fromEntries(
    propertyTypeFilters.map(filter => [filter.name, baseStays.filter(stay => filter.categories.includes(stay.category)).length]),
  ) as Record<string, number>, [baseStays]);
  const goodToKnowCounts: Record<GoodToKnow, number> = {
    'Guest favourites': baseStays.filter(stay => isGuestFavourite(stay.rating, stay.reviews)).length,
    'Free cancellation': baseStays.filter(stay => hasAmenity(stay.amenities, 'Free cancellation')).length,
    'Pets allowed': baseStays.filter(stay => hasAmenity(stay.amenities, 'Pets allowed')).length,
  };
  const sleepCounts = [1, 2, 3, 4, 5].map(count => baseStays.filter(stay => stay.maxGuests >= count).length);
  const ratingCounts = [4.5, 4, 3.5].map(rating => baseStays.filter(stay => stay.reviews > 0 && stay.rating >= rating).length);

  const visibleStays = useMemo(() => baseStays.filter(stay => {
    const minPrice = minimumPrice === '' ? 0 : Number(minimumPrice);
    const maxPrice = maximumPrice === '' ? Number.POSITIVE_INFINITY : Number(maximumPrice);
    const minGuests = selectedSleeps.length ? Math.max(...selectedSleeps) : 0;
    const matchesPrice = stay.price >= minPrice && stay.price <= maxPrice;
    const matchesRating = minimumRating === '' || (stay.reviews > 0 && stay.rating >= Number(minimumRating));
    const matchesPropertyType = selectedPropertyTypes.length === 0 || selectedPropertyTypes.some(name =>
      propertyTypeFilters.find(filter => filter.name === name)?.categories.includes(stay.category),
    );
    const matchesSleeps = stay.maxGuests >= minGuests;
    const matchesGoodToKnow = selectedGoodToKnow.every(option => {
      if (option === 'Guest favourites') return isGuestFavourite(stay.rating, stay.reviews);
      return hasAmenity(stay.amenities, option);
    });
    const matchesAmenities = selectedAmenities.every(option => hasAmenity(stay.amenities, option));
    return matchesPrice && matchesRating && matchesPropertyType && matchesSleeps && matchesGoodToKnow && matchesAmenities;
  }), [baseStays, maximumPrice, minimumPrice, minimumRating, selectedAmenities, selectedGoodToKnow, selectedPropertyTypes, selectedSleeps]);

  const clearFilters = () => {
    setMinimumPrice('');
    setMaximumPrice('');
    setMinimumRating('');
    setSelectedPropertyTypes([]);
    setSelectedSleeps([]);
    setSelectedGoodToKnow([]);
    setSelectedAmenities([]);
  };

  const retryListingSearch = () => {
    setSlowSearch(false);
    setSearchRetry(value => value + 1);
  };

  const broadenSearch = () => {
    setCheckIn('');
    setCheckOut('');
    setAppliedCheckIn('');
    setAppliedCheckOut('');
    setAppliedGuests(null);
    setSearch('');
    setLocation('');
    setSelectedDestination(null);
    setSlowSearch(false);
    setSearchRetry(value => value + 1);
  };

  const searchSuggestedDestination = (destination: StayDestination) => {
    setLocation(destination.label);
    setSelectedDestination(destination);
    setSearch(destination.searchValue);
    setSearchValidation('');
    setSearchValidationField('');
  };
  const activeFilterCount = Number(minimumPrice !== '') + Number(maximumPrice !== '') + Number(minimumRating !== '')
    + selectedPropertyTypes.length + selectedSleeps.length + selectedGoodToKnow.length + selectedAmenities.length;

  const destinationQuery = location.trim().toLowerCase().replace(/,\s*kenya$/, '');
  const matchingDestinationGroups = stayDestinationGroups.map(group => ({
    ...group,
    options: group.options.filter(option => !destinationQuery
      || `${option.name} ${option.detail} ${option.searchValue}`.toLowerCase().includes(destinationQuery)),
  })).filter(group => group.options.length > 0);
  const showCountryDestination = !destinationQuery
    || `${entireCountryDestination.name} ${entireCountryDestination.label} ${entireCountryDestination.detail}`.toLowerCase().includes(destinationQuery);

  const selectDestination = (destination: StayDestination) => {
    setLocation(destination.id === entireCountryDestination.id ? 'Kenya' : destination.label);
    setSelectedDestination(destination);
    setDestinationOpen(false);
    setSearchValidation('');
    setSearchValidationField('');
  };

  const submitSearch = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSearchValidation('');
    setSearchValidationField('');
    if (Boolean(checkIn) !== Boolean(checkOut)) {
      const missingField = checkIn ? 'checkOut' : 'checkIn';
      setSearchValidation(missingField === 'checkIn'
        ? 'Choose a check-in date to go with your check-out date.'
        : 'Choose a check-out date to go with your check-in date.');
      setSearchValidationField(missingField);
      document.getElementById(missingField === 'checkIn' ? 'search-check-in' : 'search-check-out')?.focus();
      return;
    }
    if (checkIn && checkOut <= checkIn) {
      setSearchValidation('Choose a check-out date after your check-in date.');
      setSearchValidationField('checkOut');
      document.getElementById('search-check-out')?.focus();
      return;
    }
    setSearch(selectedDestination && location === (selectedDestination.id === entireCountryDestination.id ? 'Kenya' : selectedDestination.label)
      ? selectedDestination.searchValue
      : location.trim());
    setDestinationOpen(false);
    setAppliedCheckIn(checkIn);
    setAppliedCheckOut(checkOut);
    setAppliedGuests(Number.parseInt(guests, 10) || 1);
    document.getElementById('stays')?.scrollIntoView({ behavior: 'smooth' });
  };

  const exploreDestination = (destination: string) => {
    setLocation(destination);
    setSelectedDestination(null);
    setSearch(destination);
    setSearchValidation('');
    setSearchValidationField('');
    setDestinationOpen(false);
    document.getElementById('stays')?.scrollIntoView({ behavior: 'smooth' });
  };

  const toggleSaved = (id: string) => {
    setSaved(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
  };
  const moveStayPhoto = (stay: Stay, direction: -1 | 1) => {
    setActivePhotoIndexes(current => ({
      ...current,
      [stay.id]: ((current[stay.id] ?? 0) + direction + stay.photos.length) % stay.photos.length,
    }));
  };
  const stayDetailsUrl = (stay: Stay) => {
    const requestedGuests = appliedGuests ?? (Number.parseInt(guests, 10) || 1);
    return `/stays/${stay.id}?checkIn=${encodeURIComponent(appliedCheckIn)}&checkOut=${encodeURIComponent(appliedCheckOut)}&guests=${requestedGuests}`;
  };
  const handleStayClick = (event: React.MouseEvent<HTMLAnchorElement>, stay: Stay) => {
    if (authLoading || isAuthenticated) return;
    event.preventDefault();
    setAccountReturnTo(stayDetailsUrl(stay));
    setAccountPanel('login');
  };

  return (
    <div className="marketplace">
      <header className="site-header">
        <BrandLogo href="#home" />
        <nav className={menuOpen ? 'main-nav is-open' : 'main-nav'} aria-label="Main navigation">
          <a href="#stays" onClick={() => setMenuOpen(false)}>Find stays</a>
          <a href="/host" onClick={() => setMenuOpen(false)}>Become a host</a>
          <a href="/messages" onClick={() => setMenuOpen(false)}>Messages</a>
          {user?.role === 'admin' && <a href="/admin" onClick={() => setMenuOpen(false)}>Admin dashboard</a>}
          <a href="#experiences" onClick={() => setMenuOpen(false)}>Experiences</a>
          <a href="#help" onClick={() => setMenuOpen(false)}>Help</a>
        </nav>
        <div className="header-actions">
          <button
            className="account-button"
            aria-label={authLoading ? 'Loading account' : isAuthenticated ? 'Sign out' : 'Sign in'}
            onClick={() => isAuthenticated ? void logout() : setAccountPanel('login')}
            disabled={authLoading}
          >
            <Users size={16} /><span>{authLoading ? '…' : isAuthenticated ? 'Sign out' : 'Sign in'}</span>
          </button>
          <button className="menu-toggle" onClick={() => setMenuOpen(open => !open)} aria-label={menuOpen ? 'Close menu' : 'Open menu'}>
            {menuOpen ? <X size={21} /> : <Menu size={21} />}
          </button>
        </div>
      </header>

      <main>
        <section className="hero" id="home">
          <img className="hero-image" src={imageUrl('photo-1510414842594-a61c69b5ae57', 2200)} alt="A quiet stretch of Kenya's coast at sunrise" />
          <div className="hero-shade" />
          <div className="hero-content">
            <div className="hero-kicker"><span /> KARIBU AIR H&L</div>
            <h1>Somewhere new.<br /><em>Still feels like home.</em></h1>
            <p>Find a place to land, a host who knows the way, and a little more of Kenya to call your own.</p>
            <a className="hero-link" href="#stays">Find your stay <ArrowRight size={17} /></a>
          </div>
          <div className="hero-caption"><span>01 / 04</span><i /> THE KENYAN COAST</div>
        </section>

        <section className="search-section" aria-label="Search for a stay">
          <form className="search-card" onSubmit={submitSearch}>
            <div className="destination-search" onBlur={event => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDestinationOpen(false);
            }}>
              <label className="search-field destination-field" htmlFor="stay-destination">
                <span><MapPin size={16} /> DESTINATION</span>
                <input
                  id="stay-destination"
                  role="combobox"
                  aria-autocomplete="list"
                  aria-expanded={destinationOpen}
                  aria-controls="stay-destination-options"
                  value={location}
                  onFocus={() => setDestinationOpen(true)}
                  onChange={event => {
                    setLocation(event.target.value);
                    setSelectedDestination(null);
                    setDestinationOpen(true);
                  }}
                  placeholder="Search country, town, area or county"
                />
                <ChevronDown className="destination-chevron" size={14} aria-hidden="true" />
              </label>
              {destinationOpen && <div className="destination-suggestions" id="stay-destination-options" role="listbox" aria-label="Stay destinations">
                {showCountryDestination && <button
                  type="button"
                  role="option"
                  aria-selected={selectedDestination?.id === entireCountryDestination.id}
                  className="destination-suggestion destination-country-option"
                  onClick={() => selectDestination(entireCountryDestination)}
                >
                  <MapPin size={15} />
                  <span><strong>{entireCountryDestination.label}</strong><small>{entireCountryDestination.detail}</small></span>
                </button>}
                {matchingDestinationGroups.map(group => <div className="destination-suggestion-group" role="group" aria-label={group.name} key={group.name}>
                  <h3>{group.name}</h3>
                  {group.options.map(option => <button
                    type="button"
                    role="option"
                    aria-selected={selectedDestination?.id === option.id}
                    className="destination-suggestion"
                    key={option.id}
                    onClick={() => selectDestination(option)}
                  >
                    <MapPin size={14} />
                    <span><strong>{option.label}</strong><small>{option.detail}</small></span>
                  </button>)}
                </div>)}
                {!showCountryDestination && matchingDestinationGroups.length === 0 && <p className="destination-no-match">No matching destination. You can still search for “{location.trim()}”.</p>}
              </div>}
            </div>
            <label className="search-field">
              <span><CalendarDays size={15} /> CHECK IN</span>
              <input id="search-check-in" type="date" aria-label="Check-in date" aria-invalid={searchValidationField === 'checkIn'} aria-describedby={searchValidationField === 'checkIn' ? 'search-date-error' : undefined} min={new Date().toISOString().slice(0, 10)} value={checkIn} onChange={event => { setCheckIn(event.target.value); setSearchValidation(''); setSearchValidationField(''); }} />
              {searchValidationField === 'checkIn' && <small className="field-validation" id="search-date-error">{searchValidation}</small>}
            </label>
            <label className="search-field">
              <span><CalendarDays size={15} /> CHECK OUT</span>
              <input id="search-check-out" type="date" aria-label="Check-out date" aria-invalid={searchValidationField === 'checkOut'} aria-describedby={searchValidationField === 'checkOut' ? 'search-date-error' : undefined} min={checkIn || new Date().toISOString().slice(0, 10)} value={checkOut} onChange={event => { setCheckOut(event.target.value); setSearchValidation(''); setSearchValidationField(''); }} />
              {searchValidationField === 'checkOut' && <small className="field-validation" id="search-date-error">{searchValidation}</small>}
            </label>
            <label className="search-field guest-field">
              <span><Users size={15} /> GUESTS</span>
              <select value={guests} onChange={event => setGuests(event.target.value)} aria-label="Number of guests">
                <option>1 guest</option><option>2 guests</option><option>3 guests</option><option>4 guests</option><option>5+ guests</option>
              </select>
              <ChevronDown className="select-chevron" size={14} />
            </label>
            <button className="search-submit" type="submit"><Search size={18} /><span>Search stays</span></button>
          </form>
          <p className="search-availability-note">Choose check-in and check-out dates to show stays available for your whole trip. Booked and host-blocked dates are excluded.</p>
          {searchValidation && !searchValidationField && <p className="search-validation" role="alert">{searchValidation}</p>}
        </section>

        <section className="stays-section section-wrap" id="stays">
          <div className="section-heading stays-heading">
            <div><span className="eyebrow">STAYS WITH A STORY</span><h2>Find your kind of AIR H&amp;L.</h2><p>Thoughtful places, welcoming hosts, and room to make it yours.</p></div>
          </div>
          <div className="stays-layout">
            <section className="stay-filters" aria-label="Filter stays">
            <header className="stay-filters-heading">
              <div><h3>Filters</h3><span>{visibleStays.length} {visibleStays.length === 1 ? 'stay matches' : 'stays match'}{activeFilterCount ? ` · ${activeFilterCount} filters active` : ''}</span></div>
              <button type="button" onClick={clearFilters} disabled={activeFilterCount === 0}>Clear all</button>
            </header>
            <div className="stay-filter-grid">
              <details className="stay-filter-group" open>
                <summary>Your budget</summary>
                <div className="filter-budget">
                  <label><span>Min</span><div><b>KSh</b><input type="number" min="0" step="500" inputMode="numeric" value={minimumPrice} onChange={event => setMinimumPrice(event.target.value)} placeholder="2,500" aria-label="Minimum price per night" /></div></label>
                  <span className="filter-budget-to">to</span>
                  <label><span>Max</span><div><b>KSh</b><input type="number" min="0" step="500" inputMode="numeric" value={maximumPrice} onChange={event => setMaximumPrice(event.target.value)} placeholder="47,000+" aria-label="Maximum price per night" /></div></label>
                </div>
                <small className="filter-help">Price per night</small>
              </details>
              <details className="stay-filter-group" open>
                <summary>Guest rating</summary>
                <div className="filter-options">
                  <label className="filter-option"><input type="radio" name="guest-rating" checked={minimumRating === ''} onChange={() => setMinimumRating('')} /><span>Any rating</span><small>{baseStays.length}</small></label>
                  {[['4.5', '4.5+ Excellent'], ['4', '4+ Very good'], ['3.5', '3.5+ Good']].map(([value, label], index) => (
                    <label className="filter-option" key={value}><input type="radio" name="guest-rating" checked={minimumRating === value} onChange={() => setMinimumRating(value)} /><span>{label}</span><small>{ratingCounts[index]}</small></label>
                  ))}
                </div>
              </details>
              <details className="stay-filter-group">
                <summary>Property type</summary>
                <div className="filter-options">
                  {propertyTypeFilters.map(filter => (
                    <label className="filter-option" key={filter.name}><input type="checkbox" checked={selectedPropertyTypes.includes(filter.name)} onChange={() => setSelectedPropertyTypes(current => toggleValue(current, filter.name))} /><span>{filter.name}</span><small>{propertyTypeCounts[filter.name] || 0}</small></label>
                  ))}
                </div>
              </details>
              <details className="stay-filter-group">
                <summary>Sleeps</summary>
                <div className="filter-options">
                  {[1, 2, 3, 4, 5].map((count, index) => (
                    <label className="filter-option" key={count}><input type="checkbox" checked={selectedSleeps.includes(count)} onChange={() => setSelectedSleeps(current => toggleValue(current, count))} /><span>{count}+ {count === 1 ? 'guest' : 'guests'}</span><small>{sleepCounts[index]}</small></label>
                  ))}
                </div>
              </details>
              <details className="stay-filter-group">
                <summary>Good to know</summary>
                <div className="filter-options">
                  {goodToKnowOptions.map(option => (
                    <label className="filter-option" key={option}><input type="checkbox" checked={selectedGoodToKnow.includes(option)} onChange={() => setSelectedGoodToKnow(current => toggleValue(current, option))} /><span>{option}</span><small>{goodToKnowCounts[option]}</small></label>
                  ))}
                </div>
              </details>
              <details className="stay-filter-group stay-filter-amenities">
                <summary>Amenities</summary>
                <div className="filter-amenity-groups">
                  {amenityGroups.map(group => (
                    <details className="filter-amenity-group" key={group.name}>
                      <summary>{group.name}</summary>
                      <div className="filter-options">
                        {group.options.map(option => (
                          <label className="filter-option" key={option}><input type="checkbox" checked={selectedAmenities.includes(option)} onChange={() => setSelectedAmenities(current => toggleValue(current, option))} /><span>{option}</span><small>{amenityCounts[option] || 0}</small></label>
                        ))}
                      </div>
                    </details>
                  ))}
                </div>
              </details>
            </div>
            </section>
            <div className="stays-results">
              {listingError && !stays.length ? <div className="no-results state-panel error-state" role="alert">
                <MapPin size={22} /><h3>{listingError.startsWith('You are offline') ? 'You are offline.' : 'We could not load stays.'}</h3>
                <p>{listingError} Check your connection, then try again.</p>
                <button onClick={retryListingSearch}>Try again</button>
              </div>
              : loadingStays && !stays.length ? <>
                {slowSearch && <div className="search-progress" role="status">
                  <span className="search-progress-track"><span/></span>
                  <p>This is taking longer than usual. Try a broader search.</p>
                  <button onClick={broadenSearch}>Broaden search</button>
                </div>}
                <div className="stay-grid stay-skeleton-grid" role="status" aria-label="Loading available stays">
                  {Array.from({ length: 4 }, (_, index) => <article className="stay-card" aria-hidden="true" key={index}>
                    <Skeleton className="stay-skeleton-image"/>
                    <div className="stay-details stay-skeleton-details"><Skeleton/><Skeleton/><Skeleton/><Skeleton/></div>
                  </article>)}
                </div>
              </>
              : <>
              {loadedSearch && <div className="results-note"><MapPin size={14} /> Showing stays for <strong>{loadedSearch}</strong><button onClick={() => { setSearch(''); setLocation(''); setSelectedDestination(null); }}>Clear search</button></div>}
              {listingError && <div className="state-callout error-state" role="alert">
                <strong>We could not refresh these stays.</strong>
                <span>{listingError} Showing the stays already loaded. Retry when you are ready.</span>
                <button onClick={retryListingSearch}>Try again</button>
              </div>}
              {loadingStays && <div className="search-progress" role="status">
                <span className="search-progress-track"><span/></span>
                <p>{slowSearch ? 'This is taking longer than usual. Your current stays remain available.' : `Searching ${search || 'all stays'}...`}</p>
                {slowSearch && <button onClick={broadenSearch}>Broaden search</button>}
              </div>}
              {visibleStays.length ? <div className="stay-grid">
            {visibleStays.map(stay => (
              <article className="stay-card" key={stay.id}>
                <div className="stay-image-wrap">
                  <a className="stay-image-link" href={stayDetailsUrl(stay)} onClick={event => handleStayClick(event, stay)} aria-label={`View ${stay.name}`}>
                    <img key={activePhotoIndexes[stay.id] ?? 0} className="stay-image" src={stay.photos[activePhotoIndexes[stay.id] ?? 0]} alt={`${stay.name} photo ${(activePhotoIndexes[stay.id] ?? 0) + 1}`} loading="lazy" />
                  </a>
                  {stay.photos.length > 1 && <>
                    <button className="stay-photo-arrow stay-photo-previous" aria-label={`Previous photo of ${stay.name}`} onClick={() => moveStayPhoto(stay, -1)}><ChevronLeft size={17}/></button>
                    <button className="stay-photo-arrow stay-photo-next" aria-label={`Next photo of ${stay.name}`} onClick={() => moveStayPhoto(stay, 1)}><ChevronRight size={17}/></button>
                    <span className="stay-photo-count" aria-live="polite">{(activePhotoIndexes[stay.id] ?? 0) + 1} / {stay.photos.length}</span>
                  </>}
                  <span className="stay-badge">VERIFIED HOST</span>
                  <button className={saved.includes(stay.id) ? 'save-button saved' : 'save-button'} aria-label={saved.includes(stay.id) ? `Remove ${stay.name} from saved stays` : `Save ${stay.name}`} onClick={() => toggleSaved(stay.id)}>
                    <Heart size={18} fill={saved.includes(stay.id) ? 'currentColor' : 'none'} />
                  </button>
                </div>
                <div className="stay-details">
                  <div className="stay-title-row"><h3><a href={stayDetailsUrl(stay)} onClick={event => handleStayClick(event, stay)}>{stay.name}</a></h3>{stay.reviews ? <span><Star size={14} fill="currentColor" /> {stay.rating.toFixed(1)}</span> : <span className="review-count">New</span>}</div>
                  <p className="stay-location"><MapPin size={13} />{stay.city}, {stay.county}</p>
                  <p className="stay-card-features">{stay.maxGuests} guests · {stay.bedrooms} bedrooms · {stay.beds} beds · {stay.bathrooms} bathrooms</p>
                  {stay.description && <p className="stay-card-description">{stay.description}</p>}
                  {stay.amenities.length > 0 && <ul className="stay-card-amenities" aria-label={`${stay.name} amenities`}>
                    {stay.amenities.slice(0, 3).map(amenity => <li key={amenity}>{amenity}</li>)}
                    {stay.amenities.length > 3 && <li>+{stay.amenities.length - 3} more</li>}
                  </ul>}
                  <div className="stay-bottom"><span className="review-count">{stay.reviews ? `${stay.reviews} guest reviews` : stay.category}</span><p><strong>KSh {stay.price.toLocaleString('en-KE')}</strong> <span>{stay.pricingMode === 'per_guest_night' ? '/ guest / night' : '/ night'}</span></p></div>
                </div>
              </article>
            ))}
              </div> : baseStays.length > 0 ? <div className="no-results state-panel">
                <MapPin size={22}/><h3>No stays match these filters.</h3><p>Clear a few filters to see more available stays.</p>
                <button onClick={clearFilters}>Clear filters</button>
              </div> : loadedSearch ? <div className="no-results state-panel">
                <MapPin size={22}/><h3>No stays found for “{loadedSearch}”.</h3><p>Check the spelling or try one of these destinations instead.</p>
                {searchSuggestions.length > 0 && <div className="destination-corrections" aria-label="Suggested destinations">
                  {searchSuggestions.map(({ destination }) => <button key={destination.id} onClick={() => searchSuggestedDestination(destination)}>{destination.name}</button>)}
                </div>}
                <button onClick={() => { setSearch(''); setLocation(''); setSelectedDestination(null); }}>Show all stays</button>
              </div> : <div className="no-results state-panel">
                <MapPin size={22}/><h3>No stays are published yet.</h3><p>Verified listings will appear here as local hosts join AIR H&amp;L.</p>
                <a href="#host">Learn how to host</a>
              </div>}
              </>}
            </div>
          </div>
        </section>

        <section className="trust-band">
          <div className="trust-intro"><span className="eyebrow">GOOD TO KNOW</span><h2>Travel well.<br /><em>Feel looked after.</em></h2><p>{businessDescription}</p></div>
          <div className="trust-item"><span className="trust-icon"><ShieldCheck size={21} /></span><div><h3>People-first stays</h3><p>Meet local hosts and find the right place for your trip.</p></div></div>
          <div className="trust-item"><span className="trust-icon"><Check size={21} /></span><div><h3>Payments made local</h3><p>Designed for M-Pesa and the ways Kenya moves.</p></div></div>
          <div className="trust-item"><span className="trust-icon"><MapPin size={21} /></span><div><h3>Made for Kenya</h3><p>Discover stays and experiences from coast to country.</p></div></div>
        </section>

        <section className="host-section section-wrap" id="host">
          <div className="host-photo">
            <img src={imageUrl('photo-1613977257363-707ba9348227', 1200)} alt="A bright, welcoming home ready for guests" loading="lazy" />
            <div className="host-photo-caption"><span>OPEN YOUR DOOR</span><strong>Good hosting starts at home.</strong></div>
          </div>
          <div className="host-copy">
            <span className="eyebrow">FOR THE HOSTS</span>
            <h2>Your place has<br />a place <em>here.</em></h2>
            <p>Share what makes your corner of Kenya special. Welcome travellers, set your own pace, and grow with a marketplace made for local hosts.</p>
            <ul><li><Check size={16} /> Set up a listing at your pace</li><li><Check size={16} /> Connect directly with your guests</li><li><Check size={16} /> Get support from a local team</li></ul>
            <a className="dark-button" href="/host">Become a host <ArrowRight size={16} /></a>
            <small>No listing fees to get started</small>
          </div>
        </section>

        <section className="experiences-section" id="experiences">
          <div className="section-wrap">
            <div className="section-heading experience-heading">
              <div><span className="eyebrow">MORE THAN A PLACE TO STAY</span><h2>Go a little further.</h2><p>Find experiences that bring you closer to the places and people you came for.</p></div>
            </div>
            <div className="experience-grid destination-grid">
              {featuredDestinations.map((destination, index) => (
                <figure className="destination-card" key={destination.name}>
                  <a
                    className="experience-card"
                    href="#stays"
                    aria-label={`Explore stays in ${destination.name}`}
                    onClick={event => {
                      event.preventDefault();
                      exploreDestination(destination.name);
                    }}
                  >
                    <img src={destination.image} alt={destination.alt} loading="lazy" />
                    <span className="experience-number">{String(index + 1).padStart(2, '0')} / KENYA</span>
                    <div><span>{destination.region}</span><h3>{destination.name}</h3></div>
                    <ArrowRight className="experience-arrow" size={19} />
                  </a>
                  <figcaption className="destination-photo-credit">
                    <a href={destination.source} target="_blank" rel="noreferrer">{destination.photoTitle} · {destination.photographer}</a>
                    <a href={destination.licenseUrl} target="_blank" rel="noreferrer">{destination.license}</a>
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>

        <section className="journey-section section-wrap" id="help">
          <div className="journey-heading"><span className="eyebrow">YOUR TRIP, MADE SIMPLE</span><h2>From hello<br />to <em>“karibu tena.”</em></h2></div>
          <div className="journey-steps">
            <div><span>01</span><h3>Find your place</h3><p>Search stays by destination, dates, and the details that matter to you.</p></div>
            <div><span>02</span><h3>Talk to your host</h3><p>Get to know the person welcoming you and ask about your stay.</p></div>
            <div><span>03</span><h3>Pay your way</h3><p>The platform is designed around local and international payment options.</p></div>
            <div><span>04</span><h3>Make yourself home</h3><p>Arrive, explore, and share a review after your visit.</p></div>
          </div>
        </section>

        <section className="closing-cta">
          <div><span className="eyebrow">YOUR KENYA IS WAITING</span><h2>Come as a guest.<br /><em>Leave feeling at home.</em></h2></div>
          <a href="#stays">Find your stay <ArrowRight size={17} /></a>
        </section>
      </main>

      <footer className="site-footer">
        <div className="footer-main">
          <BrandLogo href="#home" className="wordmark footer-wordmark" />
          <p>Kenya&apos;s home away from home.</p>
          <div className="footer-links"><a href="#stays">Find stays</a><a href="/host">Become a host</a><a href="#experiences">Experiences</a></div>
        </div>
        <div className="footer-bottom"><span>© {new Date().getFullYear()} AIR H&L · Made with Kenya in mind</span><span><ShieldCheck size={14} /> Local stays. Thoughtful travel.</span></div>
      </footer>
      {(accountPanel === 'login' || accountPanel === 'signup') && <AccountDialog
        mode={accountPanel}
        returnTo={accountReturnTo || undefined}
        onMode={mode => setAccountPanel(mode)}
        onClose={() => { setAccountPanel(null); setAccountReturnTo(null); }}
      />}
    </div>
  );
}
