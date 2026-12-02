/// <reference path="../pb_data/types.d.ts" />

migrate((app) => {
    const listings = app.findCollectionByNameOrId("listings");
    const users = app.findCollectionByNameOrId("users");
    const documents = new Collection({
        type: "base",
        name: "listing_ownership_documents",
        listRule: "listing.host = @request.auth.id",
        viewRule: "listing.host = @request.auth.id",
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
            { type: "relation", name: "listing", required: true, maxSelect: 1, collectionId: listings.id, cascadeDelete: true },
            { type: "select", name: "document_type", required: true, maxSelect: 1, values: ["ownership", "lease", "other"] },
            { type: "file", name: "documents", required: true, maxSelect: 5, maxSize: 10485760, mimeTypes: ["image/jpeg", "image/png", "image/webp", "application/pdf"], protected: true },
        ],
        indexes: ["CREATE UNIQUE INDEX idx_listing_ownership_documents_listing ON listing_ownership_documents (listing)"],
    });
    app.save(documents);
    users.fields.add(new TextField({ name: "host_contact_phone", max: 20 }));
    app.save(users);
}, (app) => {
    const documents = app.findCollectionByNameOrId("listing_ownership_documents");
    app.delete(documents);
    const users = app.findCollectionByNameOrId("users");
    users.fields.removeByName("host_contact_phone");
    app.save(users);
});
