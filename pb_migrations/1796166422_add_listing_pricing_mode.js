migrate((app) => {
    const listings = app.findCollectionByNameOrId("listings");
    listings.fields.add(new SelectField({
        name: "pricing_mode",
        required: true,
        maxSelect: 1,
        values: ["per_night", "per_guest_night"],
    }));
    app.save(listings);
    app.db().newQuery("UPDATE listings SET pricing_mode = 'per_night'").execute();
}, (app) => {
    const listings = app.findCollectionByNameOrId("listings");
    listings.fields.removeByName("pricing_mode");
    app.save(listings);
});
