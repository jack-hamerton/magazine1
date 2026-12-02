/// <reference path="../pb_data/types.d.ts" />

migrate((app) => {
    const claims = new Collection({
        type: "base",
        name: "admin_bootstrap_claims",
        listRule: null,
        viewRule: null,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
            { type: "text", name: "key", required: true, max: 40 },
        ],
        indexes: ["CREATE UNIQUE INDEX idx_admin_bootstrap_claims_key ON admin_bootstrap_claims (key)"],
    });
    app.save(claims);
}, (app) => {
    const claims = app.findCollectionByNameOrId("admin_bootstrap_claims");
    app.delete(claims);
});
