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
stable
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

create table public.rate_limit_buckets (
  scope text not null,
  key_hash text not null,
  window_start timestamptz not null,
  count integer not null,
  constraint rate_limit_buckets_pkey primary key (scope, key_hash, window_start),
  constraint rate_limit_buckets_count_check check (count > 0)
);

alter table public.rate_limit_buckets enable row level security;

create function private.rate_limit_window_start(
  p_now timestamptz,
  p_window_seconds integer
)
returns timestamptz
language sql
immutable
set search_path = ''
as $$
  select to_timestamp(
    floor(extract(epoch from p_now) / p_window_seconds) * p_window_seconds
  ) at time zone 'utc';
$$;

create function public.consume_rate_limit(
  p_scope text,
  p_key_hash text,
  p_limit integer,
  p_window_seconds integer,
  p_now timestamptz default now()
)
returns table (
  allowed boolean,
  count integer,
  remaining integer,
  retry_after_seconds integer,
  window_start timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_window_start timestamptz;
  current_window_end timestamptz;
  updated_count integer;
  existing_count integer;
begin
  if p_scope is null
    or p_scope = ''
    or p_key_hash is null
    or p_key_hash = ''
    or p_limit is null
    or p_limit <= 0
    or p_window_seconds is null
    or p_window_seconds <= 0
    or p_now is null then
    raise exception using errcode = '22023', message = 'invalid rate limit arguments';
  end if;

  current_window_start := private.rate_limit_window_start(p_now, p_window_seconds);
  current_window_end := current_window_start + make_interval(secs => p_window_seconds);

  insert into public.rate_limit_buckets as buckets (
    scope,
    key_hash,
    window_start,
    count
  )
  values (
    p_scope,
    p_key_hash,
    current_window_start,
    1
  )
  on conflict on constraint rate_limit_buckets_pkey do update
  set count = buckets.count + 1
  where buckets.count < p_limit
  returning buckets.count into updated_count;

  if updated_count is not null then
    return query
    select
      true,
      updated_count,
      greatest(p_limit - updated_count, 0),
      0,
      current_window_start;
    return;
  end if;

  select buckets.count
  into existing_count
  from public.rate_limit_buckets as buckets
  where buckets.scope = p_scope
    and buckets.key_hash = p_key_hash
    and buckets.window_start = current_window_start;

  return query
  select
    false,
    coalesce(existing_count, p_limit),
    greatest(p_limit - coalesce(existing_count, p_limit), 0),
    greatest(
      1,
      ceil(extract(epoch from current_window_end - p_now))::integer
    ),
    current_window_start;
end;
$$;

create function public.create_room_with_rate_limit(
  p_user_key_hash text,
  p_ip_key_hash text,
  p_now timestamptz default now()
)
returns table (
  room_id uuid,
  retry_after_seconds integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  host_id uuid := auth.uid();
  user_window_start timestamptz;
  ip_window_start timestamptz;
  user_window_end timestamptz;
  ip_window_end timestamptz;
  user_count integer := 0;
  ip_count integer := 0;
  user_retry integer := 0;
  ip_retry integer := 0;
begin
  if host_id is null then
    raise exception using errcode = '42501', message = 'authentication required';
  end if;

  if p_user_key_hash is null
    or p_user_key_hash = ''
    or p_ip_key_hash is null
    or p_ip_key_hash = ''
    or p_now is null then
    raise exception using errcode = '22023', message = 'invalid rate limit arguments';
  end if;

  user_window_start := private.rate_limit_window_start(p_now, 3600);
  ip_window_start := private.rate_limit_window_start(p_now, 3600);
  user_window_end := user_window_start + interval '1 hour';
  ip_window_end := ip_window_start + interval '1 hour';

  perform pg_catalog.pg_advisory_xact_lock(
    hashtextextended(
      'create:user:' || p_user_key_hash || ':' || user_window_start::text,
      0
    )
  );
  perform pg_catalog.pg_advisory_xact_lock(
    hashtextextended(
      'create:ip:' || p_ip_key_hash || ':' || ip_window_start::text,
      0
    )
  );

  select buckets.count
  into user_count
  from public.rate_limit_buckets as buckets
  where buckets.scope = 'create:user'
    and buckets.key_hash = p_user_key_hash
    and buckets.window_start = user_window_start;

  select buckets.count
  into ip_count
  from public.rate_limit_buckets as buckets
  where buckets.scope = 'create:ip'
    and buckets.key_hash = p_ip_key_hash
    and buckets.window_start = ip_window_start;

  if coalesce(user_count, 0) >= 5 or coalesce(ip_count, 0) >= 20 then
    user_retry := case
      when coalesce(user_count, 0) >= 5
        then greatest(1, ceil(extract(epoch from user_window_end - p_now))::integer)
      else 0
    end;
    ip_retry := case
      when coalesce(ip_count, 0) >= 20
        then greatest(1, ceil(extract(epoch from ip_window_end - p_now))::integer)
      else 0
    end;

    return query
    select null::uuid, greatest(user_retry, ip_retry);
    return;
  end if;

  insert into public.rate_limit_buckets as buckets (scope, key_hash, window_start, count)
  values ('create:user', p_user_key_hash, user_window_start, 1)
  on conflict on constraint rate_limit_buckets_pkey do update
  set count = buckets.count + 1;

  insert into public.rate_limit_buckets as buckets (scope, key_hash, window_start, count)
  values ('create:ip', p_ip_key_hash, ip_window_start, 1)
  on conflict on constraint rate_limit_buckets_pkey do update
  set count = buckets.count + 1;

  return query
  select public.create_room(), null::integer;
end;
$$;

create function public.consume_join_failure_rate_limit(
  p_ip_key_hash text,
  p_device_key_hash text,
  p_now timestamptz default now()
)
returns table (
  allowed boolean,
  retry_after_seconds integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_window_start timestamptz;
  current_window_end timestamptz;
  ip_count integer := 0;
  device_count integer := 0;
  ip_retry integer := 0;
  device_retry integer := 0;
begin
  if p_ip_key_hash is null
    or p_ip_key_hash = ''
    or p_device_key_hash is null
    or p_device_key_hash = ''
    or p_now is null then
    raise exception using errcode = '22023', message = 'invalid join failure rate limit arguments';
  end if;

  current_window_start := private.rate_limit_window_start(p_now, 600);
  current_window_end := current_window_start + interval '10 minutes';

  perform pg_catalog.pg_advisory_xact_lock(
    hashtextextended(
      'join-failure:device:' || p_device_key_hash || ':' || current_window_start::text,
      0
    )
  );
  perform pg_catalog.pg_advisory_xact_lock(
    hashtextextended(
      'join-failure:ip:' || p_ip_key_hash || ':' || current_window_start::text,
      0
    )
  );

  select buckets.count
  into device_count
  from public.rate_limit_buckets as buckets
  where buckets.scope = 'join-failure:device'
    and buckets.key_hash = p_device_key_hash
    and buckets.window_start = current_window_start;

  select buckets.count
  into ip_count
  from public.rate_limit_buckets as buckets
  where buckets.scope = 'join-failure:ip'
    and buckets.key_hash = p_ip_key_hash
    and buckets.window_start = current_window_start;

  if coalesce(device_count, 0) >= 5 or coalesce(ip_count, 0) >= 10 then
    device_retry := case
      when coalesce(device_count, 0) >= 5
        then greatest(1, ceil(extract(epoch from current_window_end - p_now))::integer)
      else 0
    end;
    ip_retry := case
      when coalesce(ip_count, 0) >= 10
        then greatest(1, ceil(extract(epoch from current_window_end - p_now))::integer)
      else 0
    end;

    return query
    select false, greatest(device_retry, ip_retry);
    return;
  end if;

  insert into public.rate_limit_buckets as buckets (scope, key_hash, window_start, count)
  values ('join-failure:device', p_device_key_hash, current_window_start, 1)
  on conflict on constraint rate_limit_buckets_pkey do update
  set count = buckets.count + 1;

  insert into public.rate_limit_buckets as buckets (scope, key_hash, window_start, count)
  values ('join-failure:ip', p_ip_key_hash, current_window_start, 1)
  on conflict on constraint rate_limit_buckets_pkey do update
  set count = buckets.count + 1;

  return query
  select true, 0;
end;
$$;

revoke all on function public.set_room_expiry() from public, anon, authenticated, service_role;
revoke all on function public.claim_expired_rooms(integer, timestamptz)
from public, anon, authenticated, service_role;
revoke all on function public.finalize_expired_room(uuid, uuid)
from public, anon, authenticated, service_role;
revoke all on function private.rate_limit_window_start(timestamptz, integer)
from public, anon, authenticated, service_role;
revoke all on function public.consume_rate_limit(
  text, text, integer, integer, timestamptz
)
from public, anon, authenticated, service_role;
revoke all on function public.create_room_with_rate_limit(
  text, text, timestamptz
)
from public, anon, authenticated, service_role;
revoke all on function public.consume_join_failure_rate_limit(
  text, text, timestamptz
)
from public, anon, authenticated, service_role;
revoke all on table public.rate_limit_buckets
from public, anon, authenticated, service_role;

grant execute on function public.claim_expired_rooms(integer, timestamptz)
to service_role;
grant execute on function public.finalize_expired_room(uuid, uuid)
to service_role;
grant execute on function public.consume_rate_limit(
  text, text, integer, integer, timestamptz
)
to service_role;
grant execute on function public.create_room_with_rate_limit(
  text, text, timestamptz
)
to authenticated;
grant execute on function public.consume_join_failure_rate_limit(
  text, text, timestamptz
)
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
