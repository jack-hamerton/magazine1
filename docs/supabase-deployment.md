# Supabase production deployment

The web app uses Supabase Auth, Postgres, Storage, and Realtime. Render hosts the React Router server; it does not host the database or uploaded files.

## Configure the Supabase project

1. In the Supabase dashboard for the project configured in `render.yaml`, open **SQL Editor** and apply the migrations in order: `supabase/migrations/20261202010000_air_hl_marketplace.sql`, `supabase/migrations/20261202020000_email_auth.sql`, `supabase/migrations/20261202030000_expose_postgrest_schemas.sql`, `supabase/migrations/20261202040000_daraja_mpesa_stk.sql`, then `supabase/migrations/20261213010000_admin_listing_moderation.sql`. On an existing database, apply only migrations that have not already been run; do not rerun the core migration.
2. In **Project Settings → API Keys**, set the project's URL as `SUPABASE_URL` and its publishable key as `SUPABASE_PUBLISHABLE_KEY`. The publishable key is intended for browser use.
3. Store the secret key as Render's private `SUPABASE_SECRET_KEY`. For local development, set it in the ignored `apps/web/.env.local` file as `SUPABASE_SECRET_KEY`. Never use it in a `VITE_` variable, the browser, source control, or chat.
4. In **Authentication → Providers**, enable email and email confirmation, and disable phone sign-in. Keep the **Confirm signup** email template using `{{ .ConfirmationURL }}` so guests verify by opening the email link. Configure the reset-password email template and production SMTP.
5. Configure the allowed site URL and redirect URLs for `https://nena-app.co.ke/` and `https://nena-app.co.ke/password-reset`. Supabase Auth sends signup confirmation links and password reset emails; the app does not send phone verification SMS.
6. Create a Daraja app and configure `DARAJA_CONSUMER_KEY`, `DARAJA_CONSUMER_SECRET`, `DARAJA_SHORTCODE`, and `DARAJA_PASSKEY` in Render. Set `DARAJA_CALLBACK_URL` to the public HTTPS URL ending in `/api/payments/daraja-callback`. The blueprint defaults to the sandbox with `DARAJA_TEST_MODE=true` and keeps live payments disabled. Choose `CustomerPayBillOnline` for a PayBill shortcode or `CustomerBuyGoodsOnline` for a Buy Goods/Till shortcode. After Safaricom activates the shortcode and you complete an authorized end-to-end test, explicitly switch `DARAJA_TEST_MODE` to `false` and enable `ESCROW_PAYOUTS_ENABLED` for live payments.
7. Before deploying the Daraja version, reconcile or expire pending IntaSend payments using the currently deployed app and IntaSend dashboard. The new app does not automatically reconcile legacy IntaSend payment attempts.
8. Deploy the web service. Render's Free instance spins down after inactivity and may delay the first request by 50 seconds or more; use a paid plan before relying on production traffic. Create the first admin at `/admin` using the server-only `ADMIN_BOOTSTRAP_SECRET`, then remove that secret after the one-time setup. Add future admins from the admin dashboard.

For local development, set the required variables in the ignored `apps/web/.env` file used by this workspace. Set the Daraja callback URL to a reachable public HTTPS endpoint; localhost is not reachable by Safaricom. Never commit credentials or put server secrets in a `VITE_` variable. The Vite configuration loads server-only variables without exposing them to the browser bundle.

## Data migration and launch checks

The migrations create marketplace tables, restrictive row-level security, private verification/document buckets, public listing photos, booking RPCs, email-verification profile synchronization, message realtime, listing moderation with host inbox notices, and the PostgREST schema exposure/reload needed for the public search RPC. Apply them in order to an empty or backed-up project and inspect the SQL Editor result before deploying application code. The second migration retires the legacy SMS OTP tables and functions.

The current PocketBase database is not copied automatically. Before cutover, export and validate existing profiles, listings, photos, documents, bookings, reviews, and payout records, and import them into Supabase. Password hashes cannot be moved from PocketBase Auth; existing members need a password reset or a new account sign-in process. Do not remove the old PocketBase service or its data until reconciliation and rollback have been tested.

Guest payments use Daraja M-Pesa STK Push; card checkout is not supported. Host transfers remain manual: admins send the host's 95% externally and record the M-Pesa reference. The application does not send Daraja B2C transfers and does not provide legal escrow.

Before live launch, verify Supabase email-code delivery, resend limits, password recovery, RLS with guest/host/admin accounts, private-file access, overlapping concurrent bookings, message realtime, Daraja STK prompts and callback/status reconciliation, and admin payout-reference uniqueness. No live Supabase migration or provider transaction is performed by the source build.
