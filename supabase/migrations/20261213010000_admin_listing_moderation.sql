alter table public.listings
  add column admin_hold_reason text
    check (admin_hold_reason is null or char_length(admin_hold_reason) between 10 and 1000);

create or replace function public.admin_hold_listing(
  p_listing_id uuid,
  p_reason text,
  p_admin_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  listing_row public.listings%rowtype;
  support_conversation_id uuid;
begin
  if char_length(btrim(coalesce(p_reason, ''))) not between 10 and 1000 then
    raise exception 'A valid moderation reason is required.';
  end if;

  if not exists (
    select 1 from public.profiles
    where id = p_admin_id and role = 'admin'
  ) then
    raise exception 'Admin access is required.';
  end if;

  select * into listing_row
  from public.listings
  where id = p_listing_id
  for update;

  if not found or listing_row.status <> 'published' then
    raise exception 'Only a published property can be taken off the guest market.';
  end if;

  update public.listings
  set status = 'pending_review',
      admin_hold_reason = btrim(p_reason)
  where id = p_listing_id;

  insert into public.support_conversations(kind, guest_id, subject, status)
  values ('support', listing_row.host_id, 'Property review: ' || listing_row.name, 'open')
  on conflict (guest_id) where status = 'open'
  do update set updated_at = now()
  returning id into support_conversation_id;

  insert into public.support_messages(conversation_id, sender_id, body)
  values (
    support_conversation_id,
    p_admin_id,
    'Your property "' || listing_row.name ||
    '" has been taken off the guest marketplace and placed pending review by an administrator. Reason: ' ||
    btrim(p_reason) ||
    ' Reply to this message if you have questions.'
  );
end;
$$;

create or replace function public.admin_restore_listing(
  p_listing_id uuid,
  p_admin_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  listing_row public.listings%rowtype;
  support_conversation_id uuid;
begin
  if not exists (
    select 1 from public.profiles
    where id = p_admin_id and role = 'admin'
  ) then
    raise exception 'Admin access is required.';
  end if;

  select * into listing_row
  from public.listings
  where id = p_listing_id
  for update;

  if not found or listing_row.status <> 'pending_review' or listing_row.admin_hold_reason is null then
    raise exception 'This property is not on an administrator hold.';
  end if;

  if not exists (
    select 1 from public.profiles
    where id = listing_row.host_id and host_status = 'approved'
  ) or cardinality(listing_row.photos) < 5 then
    raise exception 'The host and property must remain eligible for publication.';
  end if;

  update public.listings
  set status = 'published',
      admin_hold_reason = null
  where id = p_listing_id;

  insert into public.support_conversations(kind, guest_id, subject, status)
  values ('support', listing_row.host_id, 'Property review: ' || listing_row.name, 'open')
  on conflict (guest_id) where status = 'open'
  do update set updated_at = now()
  returning id into support_conversation_id;

  insert into public.support_messages(conversation_id, sender_id, body)
  values (
    support_conversation_id,
    p_admin_id,
    'Your property "' || listing_row.name ||
    '" has been restored to the guest marketplace after administrator review.'
  );
end;
$$;

revoke all on function public.admin_hold_listing(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.admin_restore_listing(uuid, uuid) from public, anon, authenticated;
grant execute on function public.admin_hold_listing(uuid, text, uuid) to service_role;
grant execute on function public.admin_restore_listing(uuid, uuid) to service_role;

notify pgrst, 'reload schema';
