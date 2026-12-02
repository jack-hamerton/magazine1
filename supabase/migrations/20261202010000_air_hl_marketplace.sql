create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  phone text not null unique,
  full_name text not null check (char_length(full_name) between 2 and 120),
  phone_verified boolean not null default false,
  role text not null default 'guest' check (role in ('guest', 'host', 'admin')),
  host_status text not null default 'not_applied'
    check (host_status in ('not_applied', 'pending', 'approved', 'rejected', 'suspended')),
  host_contact_phone text,
  host_payout_phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.host_profiles (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null unique references public.profiles(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 2 and 120),
  avatar_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.listings (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references public.profiles(id) on delete restrict,
  name text not null check (char_length(name) between 4 and 120),
  category text not null check (category in ('Apartment', 'Villa', 'Hotel', 'Lodge', 'Homestay', 'Tent camp', 'Safari lodge', 'Beach house', 'Event venue', 'Farm stay')),
  description text not null default '' check (char_length(description) <= 5000),
  city text not null check (char_length(city) between 1 and 100),
  county text not null check (char_length(county) between 1 and 100),
  latitude double precision check (latitude between -5 and 5),
  longitude double precision check (longitude between 33 and 42),
  bedrooms integer not null default 1 check (bedrooms between 0 and 100),
  beds integer not null default 1 check (beds between 1 and 200),
  bathrooms numeric(4,1) not null default 1 check (bathrooms between 0.5 and 100),
  max_guests integer not null check (max_guests between 1 and 50),
  amenities text[] not null default '{}',
  nightly_rate_kes integer not null check (nightly_rate_kes between 1 and 100000000),
  weekend_rate_kes integer not null default 0 check (weekend_rate_kes between 0 and 100000000),
  monthly_rate_kes integer not null default 0 check (monthly_rate_kes between 0 and 100000000),
  pricing_mode text not null default 'per_night' check (pricing_mode in ('per_night', 'per_guest_night')),
  photos text[] not null default '{}',
  status text not null default 'draft' check (status in ('draft', 'pending_review', 'published', 'rejected', 'suspended')),
  rating_average numeric(3,2) not null default 0 check (rating_average between 0 and 5),
  review_count integer not null default 0 check (review_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index listings_status_city_idx on public.listings(status, city);
create index listings_host_idx on public.listings(host_id);

create table public.host_verifications (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references public.profiles(id) on delete cascade,
  document_type text not null check (document_type in ('national_id', 'passport', 'selfie', 'ownership', 'lease', 'kra_pin')),
  document_path text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index host_verifications_status_idx on public.host_verifications(status, created_at);

create table public.listing_ownership_documents (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null unique references public.listings(id) on delete cascade,
  document_type text not null check (document_type in ('ownership', 'lease', 'other')),
  document_paths text[] not null check (cardinality(document_paths) between 1 and 5),
  created_at timestamptz not null default now()
);

create table public.listing_unavailable_dates (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  check_in date not null,
  check_out date not null,
  check (check_out > check_in),
  created_at timestamptz not null default now()
);
create index listing_unavailable_dates_overlap_idx
  on public.listing_unavailable_dates(listing_id, check_in, check_out);

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete restrict,
  guest_id uuid not null references public.profiles(id) on delete restrict,
  check_in date not null,
  check_out date not null,
  guests integer not null check (guests between 1 and 50),
  nightly_rate_kes integer not null check (nightly_rate_kes > 0),
  subtotal_kes integer not null check (subtotal_kes > 0),
  commission_kes integer not null check (commission_kes >= 0),
  total_kes integer not null check (total_kes > 0),
  host_payout_kes integer not null check (host_payout_kes >= 0),
  status text not null default 'pending_payment'
    check (status in ('pending_payment', 'confirmed', 'checked_in', 'checked_out', 'cancelled', 'disputed')),
  payment_expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (check_out > check_in),
  check (total_kes = subtotal_kes),
  check (commission_kes = round(subtotal_kes * 0.05)),
  check (host_payout_kes = subtotal_kes - commission_kes)
);
create index bookings_listing_dates_idx on public.bookings(listing_id, check_in, check_out);
create index bookings_guest_status_idx on public.bookings(guest_id, status);

create table public.booking_locks (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  booking_id uuid references public.bookings(id) on delete cascade,
  date_key date not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique(listing_id, date_key)
);
create index booking_locks_expiry_idx on public.booking_locks(expires_at);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.bookings(id) on delete restrict,
  provider text not null default 'intasend' check (provider = 'intasend'),
  method text not null check (method in ('mpesa_stk', 'checkout')),
  amount_kes integer not null check (amount_kes > 0),
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'refunded')),
  provider_invoice_id text unique,
  provider_checkout_id text,
  provider_payload jsonb not null default '{}',
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete restrict,
  body text not null default '' check (char_length(body) <= 5000),
  attachment_path text,
  attachment_type text check (attachment_type in ('image', 'audio', 'location')),
  created_at timestamptz not null default now(),
  check (body <> '' or attachment_path is not null)
);
create index messages_booking_created_idx on public.messages(booking_id, created_at);

create table public.support_conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'support' check (kind = 'support'),
  guest_id uuid not null references public.profiles(id) on delete cascade,
  subject text not null default 'AIR H&L Support' check (char_length(subject) <= 200),
  status text not null default 'open' check (status in ('open', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index support_conversations_guest_status_idx on public.support_conversations(guest_id, status);
create unique index support_one_open_conversation_per_guest_idx
  on public.support_conversations(guest_id) where status = 'open';

create table public.support_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.support_conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete restrict,
  body text not null check (char_length(body) between 1 and 5000),
  created_at timestamptz not null default now()
);
create index support_messages_conversation_idx on public.support_messages(conversation_id, created_at);

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  cleanliness integer check (cleanliness between 1 and 5),
  security integer check (security between 1 and 5),
  communication integer check (communication between 1 and 5),
  value_for_money integer check (value_for_money between 1 and 5),
  location integer check (location between 1 and 5),
  body text not null default '' check (char_length(body) <= 3000),
  created_at timestamptz not null default now()
);
create index reviews_listing_created_idx on public.reviews(listing_id, created_at desc);

create table public.review_submissions (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  reviewer_id uuid not null references public.profiles(id) on delete cascade,
  reviewee_id uuid not null references public.profiles(id) on delete cascade,
  review_id uuid not null unique references public.reviews(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique(booking_id, reviewer_id)
);

create table public.payouts (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.bookings(id) on delete restrict,
  host_id uuid not null references public.profiles(id) on delete restrict,
  amount_kes integer not null check (amount_kes >= 0),
  status text not null default 'blocked' check (status in ('blocked', 'pending', 'released', 'failed')),
  provider_reference text unique,
  released_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.otp_challenges (
  phone_hash text primary key,
  code_hash text not null,
  request_ip_hash text not null,
  attempts integer not null default 0 check (attempts between 0 and 5),
  expires_at timestamptz not null,
  sent_at timestamptz not null
);
create table public.otp_ip_limits (
  ip_hash text primary key,
  requests integer not null default 0 check (requests >= 0),
  window_start timestamptz not null
);
create table public.admin_bootstrap_claims (
  key text primary key check (key = 'first-admin'),
  claimed_at timestamptz not null default now()
);

create table public.experiences (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references public.profiles(id) on delete restrict,
  title text not null check (char_length(title) between 4 and 120),
  description text not null default '' check (char_length(description) <= 3000),
  city text not null check (char_length(city) between 1 and 100),
  price_kes integer not null check (price_kes > 0),
  cover_image_path text,
  status text not null default 'draft' check (status in ('draft', 'pending_review', 'published', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'profiles', 'host_profiles', 'listings', 'host_verifications',
    'bookings', 'payments', 'support_conversations', 'payouts', 'experiences'
  ] loop
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', table_name || '_set_updated_at', table_name);
  end loop;
end;
$$;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles(id, email, phone, full_name, phone_verified)
  values (
    new.id,
    lower(new.email),
    coalesce(new.raw_user_meta_data ->> 'phone', ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', 'Guest'),
    coalesce((new.raw_user_meta_data ->> 'phone_verified')::boolean, false)
  )
  on conflict (id) do update set
    email = excluded.email,
    phone = excluded.phone,
    full_name = excluded.full_name,
    phone_verified = excluded.phone_verified;
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_auth_user();

create or replace function public.issue_phone_otp(
  p_phone_hash text,
  p_code_hash text,
  p_ip_hash text,
  p_expires_at timestamptz,
  p_sent_at timestamptz
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_limit public.otp_ip_limits%rowtype;
  current_challenge public.otp_challenges%rowtype;
begin
  insert into public.otp_ip_limits(ip_hash, requests, window_start)
  values (p_ip_hash, 1, p_sent_at)
  on conflict (ip_hash) do nothing;
  select * into current_limit from public.otp_ip_limits where ip_hash = p_ip_hash for update;
  if current_limit.window_start > p_sent_at - interval '1 hour' and current_limit.requests >= 10 then
    return 'ip_limited';
  elsif current_limit.window_start > p_sent_at - interval '1 hour' then
    update public.otp_ip_limits set requests = requests + 1 where ip_hash = p_ip_hash;
  else
    update public.otp_ip_limits set requests = 1, window_start = p_sent_at where ip_hash = p_ip_hash;
  end if;

  insert into public.otp_challenges(phone_hash, code_hash, request_ip_hash, attempts, expires_at, sent_at)
  values (p_phone_hash, p_code_hash, p_ip_hash, 0, p_expires_at, p_sent_at)
  on conflict (phone_hash) do nothing;
  select * into current_challenge from public.otp_challenges where phone_hash = p_phone_hash for update;
  if current_challenge.sent_at > p_sent_at - interval '1 minute' then
    return 'phone_limited';
  end if;
  update public.otp_challenges set
    code_hash = p_code_hash,
    request_ip_hash = p_ip_hash,
    attempts = 0,
    expires_at = p_expires_at,
    sent_at = p_sent_at
  where phone_hash = p_phone_hash;
  return 'sent';
end;
$$;

create or replace function public.consume_phone_otp(p_phone_hash text, p_code_hash text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_challenge public.otp_challenges%rowtype;
begin
  select * into current_challenge from public.otp_challenges
    where phone_hash = p_phone_hash for update;
  if not found or current_challenge.expires_at <= now() or current_challenge.attempts >= 5 then
    return false;
  end if;
  if current_challenge.code_hash <> p_code_hash then
    update public.otp_challenges set attempts = attempts + 1 where phone_hash = p_phone_hash;
    return false;
  end if;
  delete from public.otp_challenges where phone_hash = p_phone_hash;
  return true;
end;
$$;

create or replace function public.create_booking(
  p_listing_id uuid,
  p_guest_id uuid,
  p_check_in date,
  p_check_out date,
  p_guests integer
)
returns table(id uuid, total_kes integer, nights integer, guests integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  stay public.listings%rowtype;
  day_count integer;
  day_offset integer;
  subtotal bigint := 0;
  day_date date;
  day_rate integer;
  month_count integer;
  covered_nights integer;
  commission integer;
  expiry timestamptz := now() + interval '15 minutes';
  new_booking_id uuid;
begin
  if p_check_out <= p_check_in or p_check_in < (now() at time zone 'Africa/Nairobi')::date
     or p_guests < 1 or p_guests > 50 then
    raise exception 'invalid_booking';
  end if;
  day_count := p_check_out - p_check_in;
  if day_count > 365 then raise exception 'booking_too_long'; end if;

  perform pg_advisory_xact_lock(hashtextextended(p_listing_id::text, 0));
  select * into stay from public.listings where listings.id = p_listing_id and status = 'published' for share;
  if not found then raise exception 'listing_unavailable'; end if;
  if stay.host_id = p_guest_id then raise exception 'cannot_book_own_listing'; end if;
  if p_guests > stay.max_guests then raise exception 'guest_limit_exceeded'; end if;

  delete from public.booking_locks where listing_id = p_listing_id and expires_at <= now();
  if exists (
    select 1 from public.listing_unavailable_dates d
    where d.listing_id = p_listing_id and d.check_in < p_check_out and d.check_out > p_check_in
  ) or exists (
    select 1 from public.bookings b
    where b.listing_id = p_listing_id
      and b.check_in < p_check_out and b.check_out > p_check_in
      and (b.status in ('confirmed', 'checked_in', 'disputed')
        or (b.status = 'pending_payment' and b.payment_expires_at > now()))
  ) then
    raise exception 'dates_unavailable';
  end if;

  month_count := day_count / 30;
  covered_nights := case when month_count > 0 and stay.monthly_rate_kes > 0 then month_count * 30 else 0 end;
  for day_offset in 0..(day_count - 1) loop
    day_date := p_check_in + day_offset;
    day_rate := case
      when day_offset < covered_nights then 0
      when extract(dow from day_date) in (5, 6) and stay.weekend_rate_kes > 0 then stay.weekend_rate_kes
      else stay.nightly_rate_kes
    end;
    subtotal := subtotal + day_rate;
  end loop;
  if covered_nights > 0 then subtotal := subtotal + month_count::bigint * stay.monthly_rate_kes; end if;
  if stay.pricing_mode = 'per_guest_night' then subtotal := subtotal * p_guests; end if;
  if subtotal < 1 or subtotal > 2147483647 then raise exception 'invalid_booking_total'; end if;
  commission := round(subtotal * 0.05)::integer;

  insert into public.bookings(
    listing_id, guest_id, check_in, check_out, guests, nightly_rate_kes,
    subtotal_kes, commission_kes, total_kes, host_payout_kes, status, payment_expires_at
  ) values (
    p_listing_id, p_guest_id, p_check_in, p_check_out, p_guests,
    round(subtotal / day_count)::integer, subtotal::integer, commission,
    subtotal::integer, subtotal::integer - commission, 'pending_payment', expiry
  ) returning bookings.id into new_booking_id;

  insert into public.booking_locks(listing_id, booking_id, date_key, expires_at)
  select p_listing_id, new_booking_id, p_check_in + offset_day, expiry
  from generate_series(0, day_count - 1) as days(offset_day);
  insert into public.payouts(booking_id, host_id, amount_kes, status)
  values (new_booking_id, stay.host_id, subtotal::integer - commission, 'blocked');

  return query select new_booking_id, subtotal::integer, day_count, p_guests;
end;
$$;

create or replace function public.finalize_intasend_payment(
  p_invoice_id text,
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
    where provider_invoice_id = p_invoice_id for update;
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

create or replace function public.submit_stay_review(
  p_booking_id uuid,
  p_reviewer_id uuid,
  p_reviewee_id uuid,
  p_rating integer,
  p_cleanliness integer,
  p_security integer,
  p_communication integer,
  p_value_for_money integer,
  p_location integer,
  p_body text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  booking_row public.bookings%rowtype;
  listing_row public.listings%rowtype;
  new_review_id uuid;
begin
  select * into booking_row from public.bookings where id = p_booking_id for update;
  if not found or booking_row.status <> 'checked_out' then raise exception 'booking_not_reviewable'; end if;
  select * into listing_row from public.listings where id = booking_row.listing_id;
  if p_reviewer_id not in (booking_row.guest_id, listing_row.host_id) then raise exception 'not_booking_participant'; end if;
  if p_reviewee_id <> (case when p_reviewer_id = booking_row.guest_id then listing_row.host_id else booking_row.guest_id end) then
    raise exception 'invalid_review_target';
  end if;
  insert into public.reviews(
    listing_id, rating, cleanliness, security, communication, value_for_money, location, body
  ) values (
    booking_row.listing_id, p_rating, p_cleanliness, p_security, p_communication, p_value_for_money, p_location, p_body
  ) returning id into new_review_id;
  insert into public.review_submissions(booking_id, reviewer_id, reviewee_id, review_id)
    values (p_booking_id, p_reviewer_id, p_reviewee_id, new_review_id);
  update public.listings set
    rating_average = (select round(avg(rating)::numeric, 2) from public.reviews where listing_id = booking_row.listing_id),
    review_count = (select count(*) from public.reviews where listing_id = booking_row.listing_id)
    where id = booking_row.listing_id;
  return new_review_id;
end;
$$;

create or replace function public.public_listing_search(
  p_destination text default null,
  p_guests integer default null,
  p_check_in date default null,
  p_check_out date default null
)
returns setof public.listings
language sql
stable
security definer
set search_path = ''
as $$
  select l.* from public.listings l
  join public.profiles h on h.id = l.host_id and h.host_status = 'approved'
  where l.status = 'published'
    and (p_destination is null or p_destination = '' or l.city ilike '%' || p_destination || '%' or l.county ilike '%' || p_destination || '%')
    and (p_guests is null or l.max_guests >= p_guests)
    and (
      p_check_in is null or p_check_out is null
      or (
        not exists (
          select 1 from public.listing_unavailable_dates d
          where d.listing_id = l.id and d.check_in < p_check_out and d.check_out > p_check_in
        )
        and not exists (
          select 1 from public.bookings b
          where b.listing_id = l.id and b.check_in < p_check_out and b.check_out > p_check_in
            and (b.status in ('confirmed', 'checked_in', 'disputed')
              or (b.status = 'pending_payment' and b.payment_expires_at > now()))
        )
      )
    )
  order by l.created_at desc;
$$;

alter table public.profiles enable row level security;
alter table public.host_profiles enable row level security;
alter table public.listings enable row level security;
alter table public.host_verifications enable row level security;
alter table public.listing_ownership_documents enable row level security;
alter table public.listing_unavailable_dates enable row level security;
alter table public.bookings enable row level security;
alter table public.booking_locks enable row level security;
alter table public.payments enable row level security;
alter table public.messages enable row level security;
alter table public.support_conversations enable row level security;
alter table public.support_messages enable row level security;
alter table public.reviews enable row level security;
alter table public.review_submissions enable row level security;
alter table public.payouts enable row level security;
alter table public.otp_challenges enable row level security;
alter table public.otp_ip_limits enable row level security;
alter table public.admin_bootstrap_claims enable row level security;
alter table public.experiences enable row level security;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin');
$$;

create policy "Profiles are visible to their owner and admins"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.is_admin());
create policy "Approved host profiles are public"
  on public.host_profiles for select to anon, authenticated
  using (exists (select 1 from public.profiles p where p.id = host_id and p.host_status = 'approved'));
create policy "Hosts and admins manage host profiles"
  on public.host_profiles for all to authenticated
  using (host_id = (select auth.uid()) or public.is_admin())
  with check (host_id = (select auth.uid()) or public.is_admin());
create policy "Published stays are public"
  on public.listings for select to anon, authenticated
  using (status = 'published' and exists (select 1 from public.profiles p where p.id = host_id and p.host_status = 'approved')
    or host_id = (select auth.uid()) or public.is_admin());
create policy "Hosts manage their own listings"
  on public.listings for all to authenticated
  using (host_id = (select auth.uid()) or public.is_admin())
  with check ((host_id = (select auth.uid()) and exists (
    select 1 from public.profiles p where p.id = host_id and p.role = 'host' and p.host_status = 'approved'
  )) or public.is_admin());
create policy "Hosts and admins view host verification"
  on public.host_verifications for select to authenticated
  using (host_id = (select auth.uid()) or public.is_admin());
create policy "Hosts view their property proof"
  on public.listing_ownership_documents for select to authenticated
  using (exists (select 1 from public.listings l where l.id = listing_id and l.host_id = (select auth.uid())) or public.is_admin());
create policy "Hosts manage availability"
  on public.listing_unavailable_dates for all to authenticated
  using (exists (select 1 from public.listings l where l.id = listing_id and l.host_id = (select auth.uid())) or public.is_admin())
  with check (exists (select 1 from public.listings l where l.id = listing_id and l.host_id = (select auth.uid())) or public.is_admin());
create policy "Booking parties and admins can view bookings"
  on public.bookings for select to authenticated
  using (guest_id = (select auth.uid()) or exists (
    select 1 from public.listings l where l.id = listing_id and l.host_id = (select auth.uid())
  ) or public.is_admin());
create policy "Booking parties and admins can view payment records"
  on public.payments for select to authenticated
  using (exists (select 1 from public.bookings b where b.id = booking_id and (
    b.guest_id = (select auth.uid()) or exists (select 1 from public.listings l where l.id = b.listing_id and l.host_id = (select auth.uid()))
  )) or public.is_admin());
create policy "Confirmed booking parties can view messages"
  on public.messages for select to authenticated
  using (exists (select 1 from public.bookings b join public.listings l on l.id = b.listing_id
    where b.id = booking_id and b.status in ('confirmed', 'checked_in', 'checked_out', 'disputed')
      and (b.guest_id = (select auth.uid()) or l.host_id = (select auth.uid()))));
create policy "Confirmed booking participants can send messages"
  on public.messages for insert to authenticated
  with check (sender_id = (select auth.uid()) and exists (
    select 1 from public.bookings b join public.listings l on l.id = b.listing_id
    where b.id = booking_id and b.status in ('confirmed', 'checked_in', 'checked_out', 'disputed')
      and (b.guest_id = (select auth.uid()) or l.host_id = (select auth.uid()))
  ));
create policy "Conversation owner or admin can view support threads"
  on public.support_conversations for select to authenticated
  using (guest_id = (select auth.uid()) or public.is_admin());
create policy "Guests start support threads"
  on public.support_conversations for insert to authenticated
  with check (guest_id = (select auth.uid()) and exists (select 1 from public.profiles p where p.id = guest_id and p.role <> 'admin'));
create policy "Conversation owner or admin can view support messages"
  on public.support_messages for select to authenticated
  using (exists (select 1 from public.support_conversations c where c.id = conversation_id and (c.guest_id = (select auth.uid()) or public.is_admin())));
create policy "Conversation participants send support messages"
  on public.support_messages for insert to authenticated
  with check (sender_id = (select auth.uid()) and exists (
    select 1 from public.support_conversations c where c.id = conversation_id and (c.guest_id = (select auth.uid()) or public.is_admin()) and c.status = 'open'
  ));
create policy "Listing reviews are public"
  on public.reviews for select to anon, authenticated using (true);
create policy "Eligible participants view their review submission"
  on public.review_submissions for select to authenticated
  using (reviewer_id = (select auth.uid()) or reviewee_id = (select auth.uid()) or public.is_admin());
create policy "Parties view payout records"
  on public.payouts for select to authenticated
  using (host_id = (select auth.uid()) or exists (
    select 1 from public.bookings b where b.id = booking_id and b.guest_id = (select auth.uid())
  ) or public.is_admin());
create policy "Published experiences are public"
  on public.experiences for select to anon, authenticated
  using (status = 'published' or host_id = (select auth.uid()) or public.is_admin());

revoke all on public.otp_challenges, public.otp_ip_limits, public.admin_bootstrap_claims from anon, authenticated;
revoke all on function public.issue_phone_otp(text, text, text, timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.consume_phone_otp(text, text) from public, anon, authenticated;
revoke all on function public.create_booking(uuid, uuid, date, date, integer) from public, anon, authenticated;
revoke all on function public.finalize_intasend_payment(text, integer, text) from public, anon, authenticated;
revoke all on function public.submit_stay_review(uuid, uuid, uuid, integer, integer, integer, integer, integer, integer, text) from public, anon, authenticated;
grant execute on function public.issue_phone_otp(text, text, text, timestamptz, timestamptz) to service_role;
grant execute on function public.consume_phone_otp(text, text) to service_role;
grant execute on function public.create_booking(uuid, uuid, date, date, integer) to service_role;
grant execute on function public.finalize_intasend_payment(text, integer, text) to service_role;
grant execute on function public.submit_stay_review(uuid, uuid, uuid, integer, integer, integer, integer, integer, integer, text) to service_role;
grant execute on function public.public_listing_search(text, integer, date, date) to anon, authenticated, service_role;
grant execute on function public.is_admin() to authenticated, service_role;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values
  ('listing-photos', 'listing-photos', true, 10485760, array['image/jpeg', 'image/png', 'image/webp']),
  ('host-verification', 'host-verification', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  ('listing-ownership', 'listing-ownership', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  ('chat-attachments', 'chat-attachments', false, 20971520, array['image/jpeg', 'image/png', 'image/webp', 'audio/webm', 'audio/mp4'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "Public can view listing photos"
  on storage.objects for select to anon, authenticated using (bucket_id = 'listing-photos');
create policy "Hosts can upload listing photos to their own folder"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'listing-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Hosts manage their own listing photos"
  on storage.objects for delete to authenticated
  using (bucket_id = 'listing-photos' and ((storage.foldername(name))[1] = (select auth.uid())::text or public.is_admin()));
create policy "Owners and admins view host verification files"
  on storage.objects for select to authenticated using (bucket_id = 'host-verification' and (
    (storage.foldername(name))[1] = (select auth.uid())::text or public.is_admin()
  ));
create policy "Hosts upload host verification files to their own folder"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'host-verification' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Owners and admins view property proof files"
  on storage.objects for select to authenticated using (bucket_id = 'listing-ownership' and (
    (storage.foldername(name))[1] = (select auth.uid())::text or public.is_admin()
  ));
create policy "Hosts upload property proof to their own folder"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'listing-ownership' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Booking participants access chat attachments"
  on storage.objects for select to authenticated using (bucket_id = 'chat-attachments' and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or public.is_admin()
    or exists (
      select 1 from public.bookings b
      join public.listings l on l.id = b.listing_id
      where b.id::text = (storage.foldername(name))[2]
        and (b.guest_id = (select auth.uid()) or l.host_id = (select auth.uid()))
    )
  ));
create policy "Authenticated users upload chat attachments to their own folder"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end;
$$;

notify pgrst, 'reload schema';
