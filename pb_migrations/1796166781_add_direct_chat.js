migrate((app) => {
    const users = app.findCollectionByNameOrId("users");
    const listings = app.findCollectionByNameOrId("listings");
    const conversations = new Collection({
        type: "base",
        name: "support_conversations",
        listRule: null,
        viewRule: null,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
            { type: "select", name: "kind", required: true, maxSelect: 1, values: ["host", "support"] },
            { type: "relation", name: "guest", required: true, maxSelect: 1, collectionId: users.id, cascadeDelete: false },
            { type: "relation", name: "host", maxSelect: 1, collectionId: users.id, cascadeDelete: false },
            { type: "relation", name: "listing", maxSelect: 1, collectionId: listings.id, cascadeDelete: false },
            { type: "text", name: "subject", max: 200 },
            { type: "select", name: "status", required: true, maxSelect: 1, values: ["open", "closed"] },
            new AutodateField({ name: "created", onCreate: true, onUpdate: false }),
            new AutodateField({ name: "updated", onCreate: true, onUpdate: true }),
        ],
        indexes: [
            "CREATE INDEX idx_support_conversations_guest ON support_conversations (guest, status)",
            "CREATE INDEX idx_support_conversations_host ON support_conversations (host, status)",
            "CREATE INDEX idx_support_conversations_kind ON support_conversations (kind, status)",
        ],
    });
    app.save(conversations);

    const messages = new Collection({
        type: "base",
        name: "support_messages",
        listRule: null,
        viewRule: null,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
            { type: "relation", name: "conversation", required: true, maxSelect: 1, collectionId: conversations.id, cascadeDelete: true },
            { type: "relation", name: "sender", required: true, maxSelect: 1, collectionId: users.id, cascadeDelete: false },
            { type: "text", name: "body", required: true, max: 5000 },
            new AutodateField({ name: "created", onCreate: true, onUpdate: false }),
            new AutodateField({ name: "updated", onCreate: true, onUpdate: true }),
        ],
        indexes: ["CREATE INDEX idx_support_messages_conversation ON support_messages (conversation, created)"],
    });
    app.save(messages);
}, (app) => {
    for (const name of ["support_messages", "support_conversations"]) {
        app.delete(app.findCollectionByNameOrId(name));
    }
});
