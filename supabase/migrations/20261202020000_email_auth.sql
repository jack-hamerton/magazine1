alter table public.profiles
  add column if not exists email_verified boolean not null default false;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email is null or btrim(new.email) = '' then
    raise exception 'email_required';
  end if;
  if coalesce(new.raw_user_meta_data ->> 'phone', '') !~ '^\+[1-9][0-9]{7,14}$'
     and not exists (select 1 from public.profiles where id = new.id) then
    raise exception 'valid_phone_required';
  end if;

  if tg_op = 'UPDATE' then
    update public.profiles
    set email = lower(new.email), email_verified = new.email_confirmed_at is not null
    where id = new.id;
    if found then return new; end if;
  end if;

  insert into public.profiles(id, email, phone, full_name, email_verified)
  values (
    new.id,
    lower(new.email),
    coalesce(new.raw_user_meta_data ->> 'phone', ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', 'Guest'),
    new.email_confirmed_at is not null
  )
  on conflict (id) do update set
    email = excluded.email,
    phone = excluded.phone,
    full_name = excluded.full_name,
    email_verified = excluded.email_verified;
  return new;
end;
$$;

drop trigger if exists on_auth_user_email_confirmed on auth.users;
create trigger on_auth_user_email_confirmed
  after update of email_confirmed_at on auth.users
  for each row
  when (old.email_confirmed_at is distinct from new.email_confirmed_at)
  execute function public.handle_new_auth_user();

drop function if exists public.issue_phone_otp(text, text, text, timestamptz, timestamptz);
drop function if exists public.consume_phone_otp(text, text);
drop table if exists public.otp_challenges;
drop table if exists public.otp_ip_limits;

notify pgrst, 'reload schema';
