alter table public.payments alter column provider set default 'daraja';
alter table public.payments drop constraint if exists payments_provider_check;
alter table public.payments
  add constraint payments_provider_check check (provider in ('intasend', 'daraja'));

create unique index if not exists payments_daraja_checkout_request_id_unique
  on public.payments(provider_checkout_id)
  where provider = 'daraja' and provider_checkout_id is not null;

create or replace function public.finalize_daraja_payment(
  p_checkout_request_id text,
  p_amount_kes integer,
  p_currency text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  payment_row public.payments%rowtype;
  booking_row public.bookings%rowtype;
  lock_count integer;
  expected_nights integer;
begin
  select * into payment_row from public.payments
    where provider = 'daraja' and provider_checkout_id = p_checkout_request_id for update;
  if not found then return 'payment_not_found'; end if;
  if p_currency <> 'KES' or p_amount_kes <> payment_row.amount_kes then return 'amount_mismatch'; end if;
  update public.payments set status = 'paid', paid_at = coalesce(paid_at, now())
    where payments.id = payment_row.id;
  select * into booking_row from public.bookings where bookings.id = payment_row.booking_id for update;
  if booking_row.status in ('confirmed', 'checked_in', 'checked_out') then
    update public.payouts set status = 'pending'
      where booking_id = booking_row.id and status = 'blocked';
    return 'paid';
  end if;
  if booking_row.status <> 'pending_payment' or booking_row.payment_expires_at <= now() then
    return 'paid_requires_support';
  end if;
  expected_nights := booking_row.check_out - booking_row.check_in;
  select count(*) into lock_count from public.booking_locks
    where booking_id = booking_row.id and listing_id = booking_row.listing_id;
  if lock_count <> expected_nights then return 'paid_requires_support'; end if;
  update public.bookings set status = 'confirmed' where bookings.id = booking_row.id;
  update public.booking_locks set expires_at = booking_row.check_out::timestamptz
    where booking_id = booking_row.id;
  update public.payouts set status = 'pending'
    where booking_id = booking_row.id and status = 'blocked';
  return 'paid';
end;
$$;

revoke all on function public.finalize_daraja_payment(text, integer, text) from public, anon, authenticated;
grant execute on function public.finalize_daraja_payment(text, integer, text) to service_role;

notify pgrst, 'reload schema';
