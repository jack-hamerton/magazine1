/// <reference path="../pb_data/types.d.ts" />

migrate((app) => {
    const users = app.findCollectionByNameOrId("users");
    users.fields.add(new TextField({ name: "host_payout_phone", max: 20 }));
    app.save(users);

    const payouts = app.findCollectionByNameOrId("payouts");
    payouts.indexes.push("CREATE UNIQUE INDEX idx_payouts_mpesa_receipt ON payouts (provider_reference) WHERE provider_reference != ''");
    app.save(payouts);
    app.db().newQuery("UPDATE payouts SET status = 'pending' WHERE status = 'blocked' AND booking IN (SELECT b.id FROM bookings b WHERE b.status IN ('confirmed', 'checked_in', 'checked_out') AND EXISTS (SELECT 1 FROM payments p WHERE p.booking = b.id AND p.status = 'paid'))").execute();
}, (app) => {
    app.db().newQuery("UPDATE payouts SET status = 'blocked' WHERE status = 'pending'").execute();
    const payouts = app.findCollectionByNameOrId("payouts");
    payouts.indexes = payouts.indexes.filter(index => !index.includes("idx_payouts_mpesa_receipt"));
    app.save(payouts);

    const users = app.findCollectionByNameOrId("users");
    users.fields.removeByName("host_payout_phone");
    app.save(users);
});
