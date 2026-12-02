/// <reference path="../pb_data/types.d.ts" />

migrate((app) => {
    const messages = app.findCollectionByNameOrId("messages");
    const confirmedBooking = '(booking.status = "confirmed" || booking.status = "checked_in" || booking.status = "checked_out" || booking.status = "disputed")';
    const participant = '(booking.guest = @request.auth.id || booking.listing.host = @request.auth.id)';

    messages.listRule = `${confirmedBooking} && ${participant}`;
    messages.viewRule = `${confirmedBooking} && ${participant}`;
    messages.createRule = `sender = @request.auth.id && ${confirmedBooking} && ${participant} && (body != "" || attachment != "")`;

    app.save(messages);
}, (app) => {
    const messages = app.findCollectionByNameOrId("messages");

    messages.listRule = "booking.guest = @request.auth.id || booking.listing.host = @request.auth.id";
    messages.viewRule = "booking.guest = @request.auth.id || booking.listing.host = @request.auth.id";
    messages.createRule = "sender = @request.auth.id && (booking.guest = @request.auth.id || booking.listing.host = @request.auth.id) && (body != '' || attachment != '')";

    app.save(messages);
});
