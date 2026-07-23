alter table public.rooms
add column retention_claim_token uuid,
add column retention_claimed_at timestamptz;

create function private.compute_room_expiry(
  p_status public.room_status,
  p_locked_at timestamptz,
  p_last_activity_at timestamptz
)
returns timestamptz
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_status = 'locked' and p_locked_at is not null then
    return p_locked_at + interval '24 hours';
  end if;

  if p_status in ('draft', 'recognizing', 'reviewing', 'open', 'expired')
    and p_last_activity_at is not null then
    return p_last_activity_at + interval '24 hours';
  end if;

  return coalesce(p_locked_at, p_last_activity_at, now()) + interval '24 hours';
end;
$$;

revoke all on function private.compute_room_expiry(
  public.room_status, timestamptz, timestamptz
) from public, anon, authenticated, service_role;

create function public.set_room_expiry()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE'
    and new.expires_at is distinct from old.expires_at
    and new.locked_at is not distinct from old.locked_at
    and new.last_activity_at is not distinct from old.last_activity_at then
    if old.status is distinct from new.status
      and new.status <> 'expired' then
      new.retention_claim_token := null;
      new.retention_claimed_at := null;
    end if;
    return new;
  end if;

  new.expires_at := private.compute_room_expiry(
    new.status,
    new.locked_at,
    new.last_activity_at
  );

  if tg_op = 'INSERT' then
    return new;
  end if;

  if old.status is distinct from new.status
    and new.status <> 'expired' then
    new.retention_claim_token := null;
    new.retention_claimed_at := null;
  end if;

  return new;
end;
$$;

drop trigger if exists rooms_set_room_expiry on public.rooms;
create trigger rooms_set_room_expiry
before insert or update of status, locked_at, last_activity_at
on public.rooms
for each row execute function public.set_room_expiry();

update public.rooms
set expires_at = private.compute_room_expiry(status, locked_at, last_activity_at);

create index rooms_retention_claim_idx
  on public.rooms (status, expires_at, retention_claimed_at)
  where status = 'expired';

create function public.claim_expired_rooms(
  p_batch_size integer,
  p_now timestamptz default now()
)
returns table (
  room_id uuid,
  status public.room_status,
  claim_token uuid,
  storage_prefix text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  requested_batch_size integer := least(greatest(coalesce(p_batch_size, 0), 0), 500);
begin
  if requested_batch_size = 0 then
    return;
  end if;

  return query
  with candidates as (
    select rooms.id
    from public.rooms
    where rooms.expires_at <= p_now
      and (
        rooms.status <> 'expired'
        or rooms.retention_claimed_at is null
        or rooms.retention_claimed_at <= p_now - interval '15 minutes'
      )
    order by rooms.expires_at, rooms.id
    for update skip locked
    limit requested_batch_size
  ),
  claimed as (
    update public.rooms
    set status = 'expired',
        retention_claim_token = extensions.gen_random_uuid(),
        retention_claimed_at = p_now
    where public.rooms.id in (select candidates.id from candidates)
    returning public.rooms.id, public.rooms.status, public.rooms.retention_claim_token
  )
  select
    claimed.id,
    claimed.status,
    claimed.retention_claim_token,
    claimed.id::text || '/'
  from claimed
  order by claimed.id;
end;
$$;

create function public.finalize_expired_room(
  p_room_id uuid,
  p_claim_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_room_id is null or p_claim_token is null then
    return false;
  end if;

  delete from public.rooms
  where rooms.id = p_room_id
    and rooms.status = 'expired'
    and rooms.retention_claim_token = p_claim_token;

  return found;
end;
$$;

revoke all on function public.set_room_expiry() from public, anon, authenticated, service_role;
revoke all on function public.claim_expired_rooms(integer, timestamptz)
from public, anon, authenticated, service_role;
revoke all on function public.finalize_expired_room(uuid, uuid)
from public, anon, authenticated, service_role;

grant execute on function public.claim_expired_rooms(integer, timestamptz)
to service_role;
grant execute on function public.finalize_expired_room(uuid, uuid)
to service_role;

select cron.schedule(
  'cleanup-expired-rooms-every-two-hours',
  '0 */2 * * *',
  $cron$
    select net.http_post(
      url := secrets.project_url || '/functions/v1/cleanup-expired-rooms',
      headers := jsonb_build_object(
        'content-type', 'application/json',
        'x-cleanup-cron-secret', secrets.cleanup_secret
      ),
      body := '{}'::jsonb
    )
    from (
      select
        max(decrypted_secret) filter (where name = 'project_url') as project_url,
        max(decrypted_secret) filter (
          where name = 'cleanup_expired_rooms_cron_secret'
        ) as cleanup_secret
      from vault.decrypted_secrets
    ) as secrets
    where secrets.project_url is not null
      and secrets.cleanup_secret is not null;
  $cron$
);
