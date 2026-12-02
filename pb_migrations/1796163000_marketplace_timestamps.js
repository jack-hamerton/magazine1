migrate((app) => {
    const collectionNames = [
        "host_profiles",
        "listings",
        "host_verifications",
        "listing_unavailable_dates",
        "bookings",
        "booking_locks",
        "payments",
        "messages",
        "reviews",
        "review_submissions",
        "payouts",
        "experiences",
        "otp_challenges",
        "otp_ip_limits",
    ];

    for (const name of collectionNames) {
        const collection = app.findCollectionByNameOrId(name);
        collection.fields.add(new AutodateField({
            name: "created",
            onCreate: true,
            onUpdate: false,
        }));
        collection.fields.add(new AutodateField({
            name: "updated",
            onCreate: true,
            onUpdate: true,
        }));
        app.save(collection);
    }
}, (app) => {
    const collectionNames = [
        "host_profiles",
        "listings",
        "host_verifications",
        "listing_unavailable_dates",
        "bookings",
        "booking_locks",
        "payments",
        "messages",
        "reviews",
        "review_submissions",
        "payouts",
        "experiences",
        "otp_challenges",
        "otp_ip_limits",
    ];

    for (const name of collectionNames) {
        const collection = app.findCollectionByNameOrId(name);
        collection.fields.removeByName("created");
        collection.fields.removeByName("updated");
        app.save(collection);
    }
});
