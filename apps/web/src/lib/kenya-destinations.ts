export type StayDestination = {
	id: string;
	name: string;
	label: string;
	detail: string;
	searchValue: string;
};

type Place = readonly [name: string, detail: string];

const makePlaces = (
	group: string,
	places: readonly Place[],
	formatLabel: (name: string) => string = name => `${name}, Kenya`,
	formatSearchValue: (name: string) => string = name => name,
) => places.map(([name, detail], index) => ({
	id: `${group}-${index}`,
	name,
	label: formatLabel(name),
	detail,
	searchValue: formatSearchValue(name),
}));

export const entireCountryDestination: StayDestination = {
	id: 'entire-country',
	name: 'Kenya',
	label: 'Entire country',
	detail: 'Kenya · Search every verified stay',
	searchValue: '',
};

export const stayDestinationGroups = [
	{
		name: 'Popular destinations & towns',
		options: makePlaces('popular', [
			['Nairobi', 'Nairobi County'],
			['Mombasa', 'Mombasa County'],
			['Diani', 'Kwale County'],
			['Kisumu', 'Kisumu County'],
			['Nakuru', 'Nakuru County'],
			['Eldoret', 'Uasin Gishu County'],
			['Thika', 'Kiambu County'],
			['Naivasha', 'Nakuru County'],
			['Malindi', 'Kilifi County'],
			['Kitale', 'Trans Nzoia County'],
			['Nanyuki', 'Laikipia County'],
			['Nyeri', 'Nyeri County'],
			['Meru', 'Meru County'],
			['Migori', 'Migori County'],
			['Maasai Mara', 'Narok County'],
		]),
	},
	{
		name: 'Nairobi neighbourhoods',
		options: makePlaces('neighbourhood', [
			['Westlands', 'Nairobi'],
			['Kilimani', 'Nairobi'],
			['Karen', 'Nairobi'],
			['Gigiri', 'Nairobi'],
			['Lavington', 'Nairobi'],
			['Kileleshwa', 'Nairobi'],
			['Riverside', 'Nairobi'],
			['Parklands', 'Nairobi'],
			['Upper Hill', 'Nairobi'],
			['CBD', 'Nairobi'],
			['South B', 'Nairobi'],
			['South C', 'Nairobi'],
		], name => name),
	},
	{
		name: 'More towns & cities',
		options: makePlaces('town', [
			['Machakos', 'Machakos County'],
			['Kitui', 'Kitui County'],
			['Garissa', 'Garissa County'],
			['Kisii', 'Kisii County'],
			['Kakamega', 'Kakamega County'],
			['Bungoma', 'Bungoma County'],
			['Busia', 'Busia County'],
			['Kericho', 'Kericho County'],
			['Narok', 'Narok County'],
			['Kilifi', 'Kilifi County'],
			['Watamu', 'Kilifi County'],
			['Diani', 'Kwale County'],
		]),
	},
	{
		name: 'Counties',
		options: makePlaces('county', [
			['Baringo County', 'County'],
			['Bomet County', 'County'],
			['Bungoma County', 'County'],
			['Busia County', 'County'],
			['Elgeyo-Marakwet County', 'County'],
			['Embu County', 'County'],
			['Garissa County', 'County'],
			['Homa Bay County', 'County'],
			['Isiolo County', 'County'],
			['Kajiado County', 'County'],
			['Kakamega County', 'County'],
			['Kericho County', 'County'],
			['Kiambu County', 'County'],
			['Kilifi County', 'County'],
			['Kirinyaga County', 'County'],
			['Kisii County', 'County'],
			['Kisumu County', 'County'],
			['Kitui County', 'County'],
			['Kwale County', 'County'],
			['Laikipia County', 'County'],
			['Lamu County', 'County'],
			['Machakos County', 'County'],
			['Makueni County', 'County'],
			['Mandera County', 'County'],
			['Marsabit County', 'County'],
			['Meru County', 'County'],
			['Migori County', 'County'],
			['Mombasa County', 'County'],
			["Murang'a County", 'County'],
			['Nairobi County', 'County'],
			['Nakuru County', 'County'],
			['Nandi County', 'County'],
			['Narok County', 'County'],
			['Nyamira County', 'County'],
			['Nyandarua County', 'County'],
			['Nyeri County', 'County'],
			['Samburu County', 'County'],
			['Siaya County', 'County'],
			['Taita-Taveta County', 'County'],
			['Tana River County', 'County'],
			['Tharaka-Nithi County', 'County'],
			['Trans Nzoia County', 'County'],
			['Turkana County', 'County'],
			['Uasin Gishu County', 'County'],
			['Vihiga County', 'County'],
			['Wajir County', 'County'],
			['West Pokot County', 'County'],
		], name => name, name => name.replace(/ County$/, '')),
	},
];
