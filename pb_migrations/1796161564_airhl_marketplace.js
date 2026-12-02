migrate((app) => {
    const users = app.findCollectionByNameOrId("users");
    users.listRule = "id = @request.auth.id";
    users.viewRule = "id = @request.auth.id";
    users.createRule = null;
    users.updateRule = "id = @request.auth.id && @request.body.role:changed = false && @request.body.host_status:changed = false && @request.body.phone_verified:changed = false && @request.body.phone:changed = false";
    users.deleteRule = null;
    users.fields.add(new TextField({ name: "full_name", required: true, min: 2, max: 120 }));
    users.fields.add(new TextField({ name: "phone", required: true, max: 20 }));
    users.fields.add(new BoolField({ name: "phone_verified" }));
    users.fields.add(new SelectField({ name: "role", required: true, maxSelect: 1, values: ["guest", "host", "admin"] }));
    users.fields.add(new SelectField({ name: "host_status", required: true, maxSelect: 1, values: ["not_applied", "pending", "approved", "rejected", "suspended"] }));
    users.indexes.push("CREATE UNIQUE INDEX idx_users_phone ON users (phone)");
    users.indexes.push("CREATE INDEX idx_users_role_status ON users (role, host_status)");
    app.save(users);

    const hostProfiles = new Collection({
        type: "base",
        name: "host_profiles",
        listRule: "host.host_status = 'approved'",
        viewRule: "host.host_status = 'approved'",
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
            { type: "relation", name: "host", required: true, maxSelect: 1, collectionId: users.id, cascadeDelete: false },
            { type: "text", name: "display_name", required: true, max: 120 },
            { type: "file", name: "avatar", maxSelect: 1, maxSize: 5242880, mimeTypes: ["image/jpeg", "image/png", "image/webp"] },
        ],
        indexes: ["CREATE UNIQUE INDEX idx_host_profiles_host ON host_profiles (host)"],
    });
    app.save(hostProfiles);

    const listings = new Collection({
        type: "base",
        name: "listings",
        listRule: "host = @request.auth.id || (status = 'published' && host.host_status = 'approved')",
        viewRule: "host = @request.auth.id || (status = 'published' && host.host_status = 'approved')",
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
            { type: "relation", name: "host", required: true, maxSelect: 1, collectionId: users.id, cascadeDelete: false },
            { type: "text", name: "name", required: true, min: 4, max: 120 },
            { type: "select", name: "category", required: true, maxSelect: 1, values: ["Apartment", "Villa", "Hotel", "Lodge", "Homestay", "Tent camp", "Safari lodge", "Beach house", "Event venue", "Farm stay"] },
            { type: "editor", name: "description", max: 5000 },
            { type: "text", name: "city", required: true, max: 100 },
            { type: "text", name: "county", required: true, max: 100 },
            { type: "number", name: "latitude", min: -5, max: 5 },
            { type: "number", name: "longitude", min: 33, max: 42 },
            { type: "number", name: "bedrooms", min: 0, max: 100 },
            { type: "number", name: "beds", min: 1, max: 200 },
            { type: "number", name: "bathrooms", min: 1, max: 100 },
            { type: "number", name: "max_guests", required: true, min: 1, max: 50 },
            { type: "json", name: "amenities" },
            { type: "number", name: "nightly_rate_kes", required: true, min: 1, max: 100000000 },
            { type: "number", name: "weekend_rate_kes", min: 0, max: 100000000 },
            { type: "number", name: "monthly_rate_kes", min: 0, max: 100000000 },
            { type: "number", name: "rating_average", min: 0, max: 5 },
            { type: "number", name: "review_count", min: 0 },
            { type: "file", name: "photos", required: true, maxSelect: 20, maxSize: 10485760, mimeTypes: ["image/jpeg", "image/png", "image/webp"] },
            { type: "select", name: "status", required: true, maxSelect: 1, values: ["draft", "pending_review", "published", "rejected", "suspended"] },
        ],
        indexes: [
            "CREATE INDEX idx_listings_status_city ON listings (status, city)",
            "CREATE INDEX idx_listings_host ON listings (host)",
        ],
    });
    app.save(listings);

    const verifications = new Collection({
        type: "base",
        name: "host_verifications",
        listRule: "host = @request.auth.id",
        viewRule: "host = @request.auth.id",
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
            { type: "relation", name: "host", required: true, maxSelect: 1, collectionId: users.id, cascadeDelete: false },
            { type: "select", name: "document_type", required: true, maxSelect: 1, values: ["national_id", "passport", "selfie", "ownership", "lease", "kra_pin"] },
            { type: "file", name: "document", required: true, maxSelect: 1, maxSize: 10485760, mimeTypes: ["image/jpeg", "image/png", "image/webp", "application/pdf"], protected: true },
            { type: "select", name: "status", required: true, maxSelect: 1, values: ["pending", "approved", "rejected"] },
        ],
        indexes: ["CREATE INDEX idx_host_verifications_status ON host_verifications (status)"],
    });
    app.save(verifications);

    const unavailableDates = new Collection({
        type: "base",
        name: "listing_unavailable_dates",
        listRule: "listing.host = @request.auth.id",
        viewRule: "listing.host = @request.auth.id",
        createRule: "listing.host = @request.auth.id && check_out > check_in",
        updateRule: null,
        deleteRule: "listing.host = @request.auth.id",
        fields: [
            { type: "relation", name: "listing", required: true, maxSelect: 1, collectionId: listings.id, cascadeDelete: true },
            { type: "date", name: "check_in", required: true },
            { type: "date", name: "check_out", required: true },
        ],
        indexes: ["CREATE INDEX idx_unavailable_listing_dates ON listing_unavailable_dates (listing, check_in, check_out)"],
    });
    app.save(unavailableDates);

    const bookings = new Collection({
        type: "base",
        name: "bookings",
        listRule: "guest = @request.auth.id || listing.host = @request.auth.id",
        viewRule: "guest = @request.auth.id || listing.host = @request.auth.id",
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
            { type: "relation", name: "listing", required: true, maxSelect: 1, collectionId: listings.id, cascadeDelete: false },
            { type: "relation", name: "guest", required: true, maxSelect: 1, collectionId: users.id, cascadeDelete: false },
            { type: "date", name: "check_in", required: true },
            { type: "date", name: "check_out", required: true },
            { type: "number", name: "guests", required: true, min: 1, max: 50 },
            { type: "number", name: "nightly_rate_kes", required: true, min: 1 },
            { type: "number", name: "subtotal_kes", required: true, min: 1 },
            { type: "number", name: "commission_kes", required: true, min: 0 },
            { type: "number", name: "total_kes", required: true, min: 1 },
            { type: "number", name: "host_payout_kes", required: true, min: 0 },
            { type: "select", name: "status", required: true, maxSelect: 1, values: ["pending_payment", "confirmed", "checked_in", "checked_out", "cancelled", "disputed"] },
            { type: "date", name: "payment_expires_at", required: true },
        ],
        indexes: [
            "CREATE INDEX idx_bookings_listing_dates ON bookings (listing, check_in, check_out)",
            "CREATE INDEX idx_bookings_guest_status ON bookings (guest, status)",
        ],
    });
    app.save(bookings);

    const bookingLocks = new Collection({
        type: "base",
        name: "booking_locks",
        listRule: null,
        viewRule: null,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
            { type: "relation", name: "listing", required: true, maxSelect: 1, collectionId: listings.id, cascadeDelete: true },
            { type: "relation", name: "booking", maxSelect: 1, collectionId: bookings.id, cascadeDelete: true },
            { type: "text", name: "date_key", required: true, max: 10 },
            { type: "date", name: "expires_at", required: true },
        ],
        indexes: ["CREATE UNIQUE INDEX idx_booking_locks_listing_date ON booking_locks (listing, date_key)"],
    });
    app.save(bookingLocks);

    const payments = new Collection({
        type: "base",
        name: "payments",
        listRule: "booking.guest = @request.auth.id",
        viewRule: "booking.guest = @request.auth.id",
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
            { type: "relation", name: "booking", required: true, maxSelect: 1, collectionId: bookings.id, cascadeDelete: false },
            { type: "text", name: "provider_invoice_id", max: 200 },
            { type: "text", name: "provider_checkout_id", max: 200 },
            { type: "select", name: "provider", required: true, maxSelect: 1, values: ["intasend"] },
            { type: "select", name: "method", required: true, maxSelect: 1, values: ["mpesa_stk", "checkout"] },
            { type: "number", name: "amount_kes", required: true, min: 1 },
            { type: "select", name: "status", required: true, maxSelect: 1, values: ["pending", "paid", "failed", "refunded"] },
            { type: "json", name: "provider_payload" },
            { type: "date", name: "paid_at" },
        ],
        indexes: [
            "CREATE UNIQUE INDEX idx_payments_invoice ON payments (provider_invoice_id) WHERE provider_invoice_id != ''",
            "CREATE UNIQUE INDEX idx_payments_booking ON payments (booking)",
        ],
    });
    app.save(payments);

    const messages = new Collection({
        type: "base",
        name: "messages",
        listRule: "booking.guest = @request.auth.id || booking.listing.host = @request.auth.id",
        viewRule: "booking.guest = @request.auth.id || booking.listing.host = @request.auth.id",
        createRule: "sender = @request.auth.id && (booking.guest = @request.auth.id || booking.listing.host = @request.auth.id) && (body != '' || attachment != '')",
        updateRule: null,
        deleteRule: null,
        fields: [
            { type: "relation", name: "booking", required: true, maxSelect: 1, collectionId: bookings.id, cascadeDelete: true },
            { type: "relation", name: "sender", required: true, maxSelect: 1, collectionId: users.id, cascadeDelete: false },
            { type: "text", name: "body", max: 5000 },
            { type: "file", name: "attachment", maxSelect: 1, maxSize: 20971520, mimeTypes: ["image/jpeg", "image/png", "image/webp", "audio/webm", "audio/mp4"], protected: true },
            { type: "select", name: "attachment_type", maxSelect: 1, values: ["image", "audio", "location"] },
        ],
        indexes: ["CREATE INDEX idx_messages_booking ON messages (booking)"],
    });
    app.save(messages);

    const reviews = new Collection({
        type: "base",
        name: "reviews",
        listRule: "listing.status = 'published'",
        viewRule: "listing.status = 'published'",
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
            { type: "relation", name: "listing", required: true, maxSelect: 1, collectionId: listings.id, cascadeDelete: false },
            { type: "number", name: "rating", required: true, min: 1, max: 5 },
            { type: "number", name: "cleanliness", min: 1, max: 5 },
            { type: "number", name: "security", min: 1, max: 5 },
            { type: "number", name: "communication", min: 1, max: 5 },
            { type: "number", name: "value_for_money", min: 1, max: 5 },
            { type: "number", name: "location", min: 1, max: 5 },
            { type: "text", name: "body", max: 3000 },
        ],
        indexes: ["CREATE INDEX idx_reviews_listing ON reviews (listing)"],
    });
    app.save(reviews);

    const reviewSubmissions = new Collection({
        type: "base",
        name: "review_submissions",
        listRule: "reviewer = @request.auth.id",
        viewRule: "reviewer = @request.auth.id",
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
            { type: "relation", name: "booking", required: true, maxSelect: 1, collectionId: bookings.id, cascadeDelete: false },
            { type: "relation", name: "reviewer", required: true, maxSelect: 1, collectionId: users.id, cascadeDelete: false },
            { type: "relation", name: "reviewee", required: true, maxSelect: 1, collectionId: users.id, cascadeDelete: false },
            { type: "relation", name: "review", required: true, maxSelect: 1, collectionId: reviews.id, cascadeDelete: true },
        ],
        indexes: ["CREATE UNIQUE INDEX idx_review_submissions_booking_reviewer ON review_submissions (booking, reviewer)"],
    });
    app.save(reviewSubmissions);

    const payouts = new Collection({
        type: "base",
        name: "payouts",
        listRule: "booking.guest = @request.auth.id || booking.listing.host = @request.auth.id",
        viewRule: "booking.guest = @request.auth.id || booking.listing.host = @request.auth.id",
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
            { type: "relation", name: "booking", required: true, maxSelect: 1, collectionId: bookings.id, cascadeDelete: false },
            { type: "relation", name: "host", required: true, maxSelect: 1, collectionId: users.id, cascadeDelete: false },
            { type: "number", name: "amount_kes", required: true, min: 0 },
            { type: "select", name: "status", required: true, maxSelect: 1, values: ["blocked", "pending", "released", "failed"] },
            { type: "text", name: "provider_reference", max: 200 },
            { type: "date", name: "released_at" },
        ],
        indexes: ["CREATE UNIQUE INDEX idx_payouts_booking ON payouts (booking)"],
    });
    app.save(payouts);

    const experiences = new Collection({
        type: "base",
        name: "experiences",
        listRule: "status = 'published'",
        viewRule: "status = 'published'",
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
            { type: "relation", name: "host", required: true, maxSelect: 1, collectionId: users.id, cascadeDelete: false },
            { type: "text", name: "title", required: true, min: 4, max: 120 },
            { type: "editor", name: "description", max: 3000 },
            { type: "text", name: "city", required: true, max: 100 },
            { type: "number", name: "price_kes", required: true, min: 1 },
            { type: "file", name: "cover_image", maxSelect: 1, maxSize: 10485760, mimeTypes: ["image/jpeg", "image/png", "image/webp"] },
            { type: "select", name: "status", required: true, maxSelect: 1, values: ["draft", "pending_review", "published", "rejected"] },
        ],
        indexes: ["CREATE INDEX idx_experiences_status_city ON experiences (status, city)"],
    });
    app.save(experiences);

    const otpChallenges = new Collection({
        type: "base",
        name: "otp_challenges",
        listRule: null,
        viewRule: null,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
            { type: "text", name: "phone_hash", required: true, max: 128 },
            { type: "text", name: "code_hash", required: true, max: 128 },
            { type: "text", name: "request_ip_hash", max: 128 },
            { type: "number", name: "attempts", required: true, min: 0, max: 5 },
            { type: "date", name: "expires_at", required: true },
            { type: "date", name: "sent_at", required: true },
        ],
        indexes: ["CREATE UNIQUE INDEX idx_otp_phone_hash ON otp_challenges (phone_hash)"],
    });
    app.save(otpChallenges);

    const otpIpLimits = new Collection({
        type: "base",
        name: "otp_ip_limits",
        listRule: null,
        viewRule: null,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
            { type: "text", name: "ip_hash", required: true, max: 128 },
            { type: "number", name: "requests", required: true, min: 0 },
            { type: "date", name: "window_start", required: true },
        ],
        indexes: ["CREATE UNIQUE INDEX idx_otp_ip_hash ON otp_ip_limits (ip_hash)"],
    });
    app.save(otpIpLimits);
}, (app) => {
    for (const name of [
        "otp_ip_limits",
        "otp_challenges",
        "experiences",
        "payouts",
        "review_submissions",
        "reviews",
        "messages",
        "payments",
        "booking_locks",
        "bookings",
        "listing_unavailable_dates",
        "host_verifications",
        "listings",
        "host_profiles",
    ]) {
        try {
            app.delete(app.findCollectionByNameOrId(name));
        } catch (error) {
            console.warn("Could not remove PocketBase collection during rollback:", name, error);
        }
    }
    const users = app.findCollectionByNameOrId("users");
    for (const field of ["full_name", "phone", "phone_verified", "role", "host_status"]) {
        users.fields.removeByName(field);
    }
    users.indexes = users.indexes.filter(index => !index.includes("idx_users_phone") && !index.includes("idx_users_role_status"));
    users.listRule = null;
    users.viewRule = null;
    users.createRule = null;
    users.updateRule = null;
    users.deleteRule = null;
    app.save(users);
});
