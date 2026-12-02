export const propertyTypeFilters = [
	{ name: 'Apartments', categories: ['Apartment'] },
	{ name: 'Hotels', categories: ['Hotel'] },
	{ name: 'Lodges', categories: ['Lodge', 'Safari lodge'] },
	{ name: 'Guesthouses', categories: ['Homestay'] },
	{ name: 'Villas', categories: ['Villa'] },
	{ name: 'Beach houses', categories: ['Beach house'] },
	{ name: 'Safari lodges', categories: ['Safari lodge'] },
	{ name: 'Camping', categories: ['Tent camp'] },
	{ name: 'Farm stays', categories: ['Farm stay'] },
	{ name: 'Event venues', categories: ['Event venue'] },
];

export const amenityGroups = [
	{ name: 'Essentials', options: ['WiFi', 'Parking', 'Pool', 'Gym', 'Air Conditioning', 'Kitchen', 'Washing Machine', 'Security', 'Housekeeping', 'Breakfast Included', 'Room Service', 'Pet Friendly'] },
	{ name: 'Internet & workspace', options: ['Dedicated Workspace', 'Work Desk', 'Meeting Rooms', 'Conference Room', 'Business Centre', 'Printer & Scanner'] },
	{ name: 'Bedroom & bath', options: ['Fan', 'Heating', 'Mosquito Nets', 'Bathtub', 'Toiletries Provided', 'Bathrobes & Slippers', 'Blackout Curtains', 'Hair Dryer', 'Iron & Ironing Board', 'Extra Bedding', 'Safe Box'] },
	{ name: 'Kitchen & laundry', options: ['Microwave', 'Refrigerator', 'Coffee Maker', 'Kettle', 'Toaster', 'Dishwasher', 'Dryer', 'Laundry Service', 'Dry Cleaning'] },
	{ name: 'Food & drink', options: ['Restaurant', 'Bar', 'Mini Bar', 'Poolside Bar', 'Half Board', 'BBQ Area', 'Outdoor Dining', 'Picnic Area'] },
	{ name: 'Pool, spa & wellness', options: ['Heated Pool', 'Hot Tub', 'Sauna', 'Steam Room', 'Spa', 'Massage', 'Yoga Space', 'Sun Loungers', 'Pool Towels'] },
	{ name: 'Outdoors', options: ['Balcony', 'Terrace', 'Rooftop Terrace', 'Garden', 'Fireplace', 'Shared Lounge', 'Beachfront', 'Beach Access', 'Private Beach', 'Beach Towels'] },
	{ name: 'Family', options: ['Family Rooms', 'Kids Club', 'Babysitting', 'Crib / Cot', 'High Chair', 'Board Games', 'Games Room', 'Kids Playground'] },
	{ name: 'Entertainment', options: ['Smart TV', 'Netflix', 'HDTV with Netflix & Prime Video', 'Home Cinema', 'Streaming Services', 'Sound System', 'Library'] },
	{ name: 'Safety & utilities', options: ['CCTV', '24/7 Reception', 'Elevator', 'Backup Generator', 'Solar Power', 'Backup Water', 'Water Purifier', 'Fire Extinguisher', 'First Aid Kit', 'Wheelchair Accessible', 'EV Charging'] },
	{ name: 'Getting around & services', options: ['Airport Shuttle', 'Airport Pickup', 'Car Rental', 'Bicycle Rental', 'Valet Parking', 'Luggage Storage', 'Concierge', 'Tour Desk', 'Currency Exchange'] },
];

export const listingAmenityGroups = [
	...amenityGroups,
	{ name: 'Booking policies', options: ['Free cancellation'] },
];
export const listingAmenityOptions = listingAmenityGroups.flatMap(group => group.options);

const aliases: Record<string, string[]> = {
	WiFi: ['wi-fi', 'wireless internet'],
	Pool: ['swimming pool'],
	'Air Conditioning': ['AC'],
	Beachfront: ['beach front'],
	'Pet Friendly': ['pets allowed'],
	'Pets allowed': ['pet friendly'],
};

const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');

export function hasAmenity(amenities: string[], filter: string) {
	const matches = [filter, ...(aliases[filter] || [])].map(normalize);
	return amenities.some(amenity => matches.includes(normalize(amenity)));
}

export function isGuestFavourite(rating: number, reviews: number) {
	return rating >= 4.5 && reviews > 0;
}
