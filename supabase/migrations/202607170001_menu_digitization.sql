create extension if not exists pgcrypto with schema extensions;
create extension if not exists pgmq;
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

create type public.room_status as enum (
  'draft',
  'recognizing',
  'reviewing',
  'open',
  'locked',
  'expired'
);

create table public.rooms (
  id uuid primary key default extensions.gen_random_uuid(),
  host_user_id uuid not null references auth.users(id) on delete cascade,
  code text not null unique,
  status public.room_status not null default 'draft',
  currency text not null default 'TWD',
  version bigint not null default 1,
  invite_token_hash bytea,
  last_activity_at timestamptz not null default now(),
  locked_at timestamptz,
  expires_at timestamptz not null default (now() + interval '7 days'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rooms_code_check check (code ~ '^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$'),
  constraint rooms_currency_check check (currency = 'TWD'),
  constraint rooms_version_check check (version > 0),
  constraint rooms_invite_token_hash_check check (
    invite_token_hash is null or octet_length(invite_token_hash) = 32
  )
);

create unique index rooms_invite_token_hash_idx
  on public.rooms (invite_token_hash)
  where invite_token_hash is not null;
create index rooms_host_user_id_idx on public.rooms (host_user_id);
create index rooms_status_expires_at_idx on public.rooms (status, expires_at);

create table public.menu_images (
  id uuid primary key default extensions.gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  storage_path text not null,
  mime_type text not null default 'image/webp',
  byte_size integer,
  width integer,
  height integer,
  position integer not null,
  recognition_status text not null default 'pending',
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint menu_images_room_id_id_key unique (room_id, id),
  constraint menu_images_room_id_position_key unique (room_id, position),
  constraint menu_images_storage_path_key unique (storage_path),
  constraint menu_images_storage_path_check check (
    storage_path = room_id::text || '/' || id::text
  ),
  constraint menu_images_byte_size_check check (byte_size is null or byte_size > 0),
  constraint menu_images_width_check check (width is null or width > 0),
  constraint menu_images_height_check check (height is null or height > 0),
  constraint menu_images_position_check check (position >= 0),
  constraint menu_images_recognition_status_check check (
    recognition_status in ('pending', 'processing', 'completed', 'failed')
  )
);

create index menu_images_room_id_idx on public.menu_images (room_id);

create table public.recognition_jobs (
  id uuid primary key default extensions.gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  image_id uuid not null unique,
  status text not null default 'queued',
  attempt_count smallint not null default 0,
  processing_token uuid,
  lease_expires_at timestamptz,
  raw_result jsonb,
  warnings jsonb not null default '[]'::jsonb,
  warnings_resolved_at timestamptz,
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint recognition_jobs_room_image_fkey
    foreign key (room_id, image_id)
    references public.menu_images(room_id, id)
    on delete cascade,
  constraint recognition_jobs_status_check check (
    status in ('queued', 'processing', 'completed', 'failed')
  ),
  constraint recognition_jobs_attempt_count_check check (
    attempt_count between 0 and 3
  ),
  constraint recognition_jobs_warnings_check check (
    jsonb_typeof(warnings) = 'array'
  )
);

create index recognition_jobs_room_id_idx on public.recognition_jobs (room_id);
create index recognition_jobs_claim_idx
  on public.recognition_jobs (status, lease_expires_at, created_at);

create table public.categories (
  id uuid primary key default extensions.gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  name text not null,
  position integer not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint categories_room_id_id_key unique (room_id, id),
  constraint categories_room_id_position_key unique (room_id, position),
  constraint categories_position_check check (position >= 0)
);

create index categories_room_id_idx on public.categories (room_id);

create table public.menu_items (
  id uuid primary key default extensions.gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  category_id uuid not null,
  name text not null,
  description text,
  base_price_twd integer not null,
  is_available boolean not null default true,
  position integer not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint menu_items_room_category_fkey
    foreign key (room_id, category_id)
    references public.categories(room_id, id)
    on delete cascade,
  constraint menu_items_room_id_id_key unique (room_id, id),
  constraint menu_items_category_id_position_key unique (category_id, position),
  constraint menu_items_base_price_twd_check check (base_price_twd >= 0),
  constraint menu_items_position_check check (position >= 0)
);

create index menu_items_room_id_idx on public.menu_items (room_id);
create index menu_items_category_id_idx on public.menu_items (category_id);

create table public.option_groups (
  id uuid primary key default extensions.gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  menu_item_id uuid not null,
  name text not null,
  min_select integer not null default 0,
  max_select integer not null default 1,
  position integer not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint option_groups_room_item_fkey
    foreign key (room_id, menu_item_id)
    references public.menu_items(room_id, id)
    on delete cascade,
  constraint option_groups_room_id_id_key unique (room_id, id),
  constraint option_groups_item_id_position_key unique (menu_item_id, position),
  constraint option_groups_bounds_check check (
    min_select >= 0 and max_select >= 1 and min_select <= max_select
  ),
  constraint option_groups_position_check check (position >= 0)
);

create index option_groups_room_id_idx on public.option_groups (room_id);
create index option_groups_menu_item_id_idx on public.option_groups (menu_item_id);

create table public.menu_options (
  id uuid primary key default extensions.gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  option_group_id uuid not null,
  name text not null,
  price_delta_twd integer not null default 0,
  position integer not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint menu_options_room_group_fkey
    foreign key (room_id, option_group_id)
    references public.option_groups(room_id, id)
    on delete cascade,
  constraint menu_options_group_id_position_key unique (option_group_id, position),
  constraint menu_options_price_delta_twd_check check (price_delta_twd >= 0),
  constraint menu_options_position_check check (position >= 0)
);

create index menu_options_room_id_idx on public.menu_options (room_id);
create index menu_options_option_group_id_idx on public.menu_options (option_group_id);

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger rooms_set_updated_at
before update on public.rooms
for each row execute function public.set_updated_at();
create trigger menu_images_set_updated_at
before update on public.menu_images
for each row execute function public.set_updated_at();
create trigger recognition_jobs_set_updated_at
before update on public.recognition_jobs
for each row execute function public.set_updated_at();
create trigger categories_set_updated_at
before update on public.categories
for each row execute function public.set_updated_at();
create trigger menu_items_set_updated_at
before update on public.menu_items
for each row execute function public.set_updated_at();
create trigger option_groups_set_updated_at
before update on public.option_groups
for each row execute function public.set_updated_at();
create trigger menu_options_set_updated_at
before update on public.menu_options
for each row execute function public.set_updated_at();

create function public.create_room()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  random_bytes bytea;
  room_code text;
  room_id uuid;
  host_id uuid := auth.uid();
begin
  if host_id is null then
    raise exception using errcode = '42501', message = 'authentication required';
  end if;

  for attempt in 1..20 loop
    random_bytes := extensions.gen_random_bytes(6);
    room_code := '';
    for byte_index in 0..5 loop
      room_code := room_code || substr(
        alphabet,
        (get_byte(random_bytes, byte_index) % length(alphabet)) + 1,
        1
      );
    end loop;

    begin
      insert into public.rooms (host_user_id, code)
      values (host_id, room_code)
      returning id into room_id;
      return room_id;
    exception
      when unique_violation then
        null;
    end;
  end loop;

  raise exception 'unable to allocate a unique room code';
end;
$$;

create function public.publish_room(p_room_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_room public.rooms%rowtype;
  raw_token text;
begin
  select *
  into target_room
  from public.rooms
  where id = p_room_id
  for update;

  if not found or target_room.host_user_id is distinct from auth.uid() then
    raise exception using errcode = '42501', message = 'room not found or not owned by caller';
  end if;

  if target_room.status <> 'reviewing' then
    raise exception using errcode = '22023', message = 'room must be reviewing before publication';
  end if;

  if not exists (
    select 1 from public.menu_items where room_id = p_room_id
  ) then
    raise exception using errcode = '22023', message = 'room must contain at least one menu item';
  end if;

  if exists (
    select 1 from public.categories where room_id = p_room_id and btrim(name) = ''
    union all
    select 1 from public.menu_items where room_id = p_room_id and btrim(name) = ''
    union all
    select 1 from public.option_groups where room_id = p_room_id and btrim(name) = ''
    union all
    select 1 from public.menu_options where room_id = p_room_id and btrim(name) = ''
  ) then
    raise exception using errcode = '22023', message = 'menu names cannot be empty';
  end if;

  if exists (
    select 1
    from public.option_groups as option_group
    left join public.menu_options as menu_option
      on menu_option.option_group_id = option_group.id
    where option_group.room_id = p_room_id
    group by option_group.id
    having option_group.min_select < 0
      or option_group.max_select < 1
      or option_group.min_select > option_group.max_select
      or option_group.max_select > count(menu_option.id)
  ) then
    raise exception using errcode = '22023', message = 'menu option bounds are invalid';
  end if;

  if exists (
    select 1
    from public.recognition_jobs
    where room_id = p_room_id
      and jsonb_array_length(warnings) > 0
      and warnings_resolved_at is null
  ) then
    raise exception using errcode = '22023', message = 'recognition warnings must be resolved';
  end if;

  raw_token := encode(extensions.gen_random_bytes(16), 'hex');
  update public.rooms
  set status = 'open',
      invite_token_hash = extensions.digest(raw_token, 'sha256'),
      last_activity_at = now()
  where id = p_room_id;

  return raw_token;
end;
$$;

create function public.rotate_room_invite(p_room_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_room public.rooms%rowtype;
  raw_token text;
begin
  select *
  into target_room
  from public.rooms
  where id = p_room_id
  for update;

  if not found or target_room.host_user_id is distinct from auth.uid() then
    raise exception using errcode = '42501', message = 'room not found or not owned by caller';
  end if;

  if target_room.status <> 'open' then
    raise exception using errcode = '22023', message = 'only open room invites can be rotated';
  end if;

  raw_token := encode(extensions.gen_random_bytes(16), 'hex');
  update public.rooms
  set invite_token_hash = extensions.digest(raw_token, 'sha256'),
      version = version + 1,
      last_activity_at = now()
  where id = p_room_id;

  return raw_token;
end;
$$;

alter table public.rooms enable row level security;
alter table public.menu_images enable row level security;
alter table public.recognition_jobs enable row level security;
alter table public.categories enable row level security;
alter table public.menu_items enable row level security;
alter table public.option_groups enable row level security;
alter table public.menu_options enable row level security;

create policy host_select_room
on public.rooms
for select
to authenticated
using ((select auth.uid()) = host_user_id);

create policy host_update_room
on public.rooms
for update
to authenticated
using ((select auth.uid()) = host_user_id)
with check ((select auth.uid()) = host_user_id);

create policy host_manage_menu_images
on public.menu_images
for all
to authenticated
using (
  exists (
    select 1
    from public.rooms
    where rooms.id = menu_images.room_id
      and rooms.host_user_id = (select auth.uid())
  )
)
with check (
  exists (
    select 1
    from public.rooms
    where rooms.id = menu_images.room_id
      and rooms.host_user_id = (select auth.uid())
  )
);

create policy host_manage_recognition_jobs
on public.recognition_jobs
for all
to authenticated
using (
  exists (
    select 1
    from public.rooms
    where rooms.id = recognition_jobs.room_id
      and rooms.host_user_id = (select auth.uid())
  )
)
with check (
  exists (
    select 1
    from public.rooms
    where rooms.id = recognition_jobs.room_id
      and rooms.host_user_id = (select auth.uid())
  )
);

create policy host_manage_categories
on public.categories
for all
to authenticated
using (
  exists (
    select 1
    from public.rooms
    where rooms.id = categories.room_id
      and rooms.host_user_id = (select auth.uid())
  )
)
with check (
  exists (
    select 1
    from public.rooms
    where rooms.id = categories.room_id
      and rooms.host_user_id = (select auth.uid())
  )
);

create policy host_manage_menu_items
on public.menu_items
for all
to authenticated
using (
  exists (
    select 1
    from public.rooms
    where rooms.id = menu_items.room_id
      and rooms.host_user_id = (select auth.uid())
  )
)
with check (
  exists (
    select 1
    from public.rooms
    where rooms.id = menu_items.room_id
      and rooms.host_user_id = (select auth.uid())
  )
);

create policy host_manage_option_groups
on public.option_groups
for all
to authenticated
using (
  exists (
    select 1
    from public.rooms
    where rooms.id = option_groups.room_id
      and rooms.host_user_id = (select auth.uid())
  )
)
with check (
  exists (
    select 1
    from public.rooms
    where rooms.id = option_groups.room_id
      and rooms.host_user_id = (select auth.uid())
  )
);

create policy host_manage_menu_options
on public.menu_options
for all
to authenticated
using (
  exists (
    select 1
    from public.rooms
    where rooms.id = menu_options.room_id
      and rooms.host_user_id = (select auth.uid())
  )
)
with check (
  exists (
    select 1
    from public.rooms
    where rooms.id = menu_options.room_id
      and rooms.host_user_id = (select auth.uid())
  )
);

grant select on public.rooms to authenticated;
revoke update on public.rooms from authenticated;
grant update (last_activity_at) on public.rooms to authenticated;
grant select, insert, update, delete on public.menu_images to authenticated;
grant select, insert, update, delete on public.recognition_jobs to authenticated;
grant select, insert, update, delete on public.categories to authenticated;
grant select, insert, update, delete on public.menu_items to authenticated;
grant select, insert, update, delete on public.option_groups to authenticated;
grant select, insert, update, delete on public.menu_options to authenticated;

revoke all on function public.create_room() from public;
revoke all on function public.publish_room(uuid) from public;
revoke all on function public.rotate_room_invite(uuid) from public;
revoke all on function public.set_updated_at() from public;
grant execute on function public.create_room() to authenticated;
grant execute on function public.publish_room(uuid) to authenticated;
grant execute on function public.rotate_room_invite(uuid) to authenticated;

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'menu-images',
  'menu-images',
  false,
  4194304,
  array['image/webp']
);

create policy host_manage_menu_image_objects
on storage.objects
for all
to authenticated
using (
  bucket_id = 'menu-images'
  and exists (
    select 1
    from public.menu_images
    join public.rooms on rooms.id = menu_images.room_id
    where name = menu_images.storage_path
      and menu_images.room_id::text = (storage.foldername(name))[1]
      and menu_images.id::text = storage.filename(name)
      and rooms.host_user_id = (select auth.uid())
  )
)
with check (
  bucket_id = 'menu-images'
  and exists (
    select 1
    from public.menu_images
    join public.rooms on rooms.id = menu_images.room_id
    where name = menu_images.storage_path
      and menu_images.room_id::text = (storage.foldername(name))[1]
      and menu_images.id::text = storage.filename(name)
      and rooms.host_user_id = (select auth.uid())
  )
);

select pgmq.create('menu-recognition');

revoke all on schema pgmq from public, anon, authenticated;
revoke all on all tables in schema pgmq from public, anon, authenticated;
revoke all on all sequences in schema pgmq from public, anon, authenticated;
revoke all on all functions in schema pgmq from public, anon, authenticated;
grant usage on schema pgmq to service_role;
grant all on all tables in schema pgmq to service_role;
grant all on all sequences in schema pgmq to service_role;
grant execute on all functions in schema pgmq to service_role;

create function public.replace_room_menu_draft(
  p_room_id uuid,
  p_merged_result jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  category_record record;
  item_record record;
  group_record record;
  option_record record;
  created_category_id uuid;
  created_item_id uuid;
  created_group_id uuid;
begin
  if p_merged_result is null
    or p_merged_result->>'schemaVersion' <> '1'
    or jsonb_typeof(p_merged_result->'categories') <> 'array'
    or jsonb_typeof(p_merged_result->'warnings') <> 'array' then
    raise exception using
      errcode = '22023',
      message = 'invalid merged recognition draft';
  end if;

  delete from public.categories where room_id = p_room_id;

  for category_record in
    select value, ordinality
    from jsonb_array_elements(p_merged_result->'categories')
      with ordinality as category(value, ordinality)
    order by ordinality
  loop
    insert into public.categories (room_id, name, position)
    values (
      p_room_id,
      category_record.value->>'name',
      category_record.ordinality - 1
    )
    returning id into created_category_id;

    for item_record in
      select value, ordinality
      from jsonb_array_elements(category_record.value->'items')
        with ordinality as item(value, ordinality)
      order by ordinality
    loop
      insert into public.menu_items (
        room_id,
        category_id,
        name,
        description,
        base_price_twd,
        position
      )
      values (
        p_room_id,
        created_category_id,
        item_record.value->>'name',
        item_record.value->>'description',
        (item_record.value->>'basePriceTwd')::integer,
        item_record.ordinality - 1
      )
      returning id into created_item_id;

      for group_record in
        select value, ordinality
        from jsonb_array_elements(item_record.value->'optionGroups')
          with ordinality as option_group(value, ordinality)
        order by ordinality
      loop
        insert into public.option_groups (
          room_id,
          menu_item_id,
          name,
          min_select,
          max_select,
          position
        )
        values (
          p_room_id,
          created_item_id,
          group_record.value->>'name',
          (group_record.value->>'minSelect')::integer,
          (group_record.value->>'maxSelect')::integer,
          group_record.ordinality - 1
        )
        returning id into created_group_id;

        for option_record in
          select value, ordinality
          from jsonb_array_elements(group_record.value->'options')
            with ordinality as menu_option(value, ordinality)
          order by ordinality
        loop
          insert into public.menu_options (
            room_id,
            option_group_id,
            name,
            price_delta_twd,
            position
          )
          values (
            p_room_id,
            created_group_id,
            option_record.value->>'name',
            (option_record.value->>'priceDeltaTwd')::integer,
            option_record.ordinality - 1
          );
        end loop;
      end loop;
    end loop;
  end loop;
end;
$$;

create function public.claim_recognition_job(p_job_id uuid)
returns table (
  outcome text,
  job_id uuid,
  room_id uuid,
  image_id uuid,
  storage_path text,
  processing_token uuid,
  attempt_count smallint
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_room_id uuid;
  target_job public.recognition_jobs%rowtype;
  target_image public.menu_images%rowtype;
  new_token uuid;
begin
  select recognition_jobs.room_id
  into target_room_id
  from public.recognition_jobs
  where recognition_jobs.id = p_job_id;

  if not found then
    return query select
      'skipped'::text, null::uuid, null::uuid, null::uuid,
      null::text, null::uuid, null::smallint;
    return;
  end if;

  perform 1
  from public.rooms
  where rooms.id = target_room_id
  for update;

  select *
  into target_job
  from public.recognition_jobs
  where recognition_jobs.id = p_job_id
  for update;

  if target_job.status in ('completed', 'failed') then
    return query select
      'skipped'::text, target_job.id, target_job.room_id, target_job.image_id,
      null::text, null::uuid, target_job.attempt_count;
    return;
  end if;

  if target_job.status = 'processing'
    and target_job.lease_expires_at > now() then
    return query select
      'busy'::text, target_job.id, target_job.room_id, target_job.image_id,
      null::text, null::uuid, target_job.attempt_count;
    return;
  end if;

  if exists (
    select 1
    from public.recognition_jobs as other_job
    where other_job.room_id = target_job.room_id
      and other_job.id <> target_job.id
      and other_job.status = 'processing'
      and other_job.lease_expires_at > now()
  ) then
    return query select
      'busy'::text, target_job.id, target_job.room_id, target_job.image_id,
      null::text, null::uuid, target_job.attempt_count;
    return;
  end if;

  select *
  into target_image
  from public.menu_images
  where menu_images.room_id = target_job.room_id
    and menu_images.id = target_job.image_id;

  new_token := extensions.gen_random_uuid();
  update public.recognition_jobs
  set status = 'processing',
      processing_token = new_token,
      lease_expires_at = now() + interval '5 minutes',
      failure_reason = null
  where recognition_jobs.id = target_job.id
    and (
      recognition_jobs.status = 'queued'
      or (
        recognition_jobs.status = 'processing'
        and recognition_jobs.lease_expires_at <= now()
      )
    );

  if not found then
    return query select
      'busy'::text, target_job.id, target_job.room_id, target_job.image_id,
      null::text, null::uuid, target_job.attempt_count;
    return;
  end if;

  update public.menu_images
  set recognition_status = 'processing',
      failure_reason = null
  where menu_images.id = target_job.image_id;

  update public.rooms
  set status = 'recognizing'
  where rooms.id = target_job.room_id
    and rooms.status in ('draft', 'recognizing');

  return query select
    'claimed'::text,
    target_job.id,
    target_job.room_id,
    target_job.image_id,
    target_image.storage_path,
    new_token,
    target_job.attempt_count;
end;
$$;

create function public.list_recognition_pages(p_room_id uuid)
returns table (
  job_id uuid,
  "position" integer,
  status text,
  raw_result jsonb
)
language sql
security definer
set search_path = ''
as $$
  select
    recognition_jobs.id,
    menu_images.position,
    recognition_jobs.status,
    recognition_jobs.raw_result
  from public.recognition_jobs
  join public.menu_images
    on menu_images.room_id = recognition_jobs.room_id
    and menu_images.id = recognition_jobs.image_id
  where recognition_jobs.room_id = p_room_id
  order by menu_images.position;
$$;

create function public.complete_recognition_job(
  p_job_id uuid,
  p_processing_token uuid,
  p_raw_result jsonb,
  p_merged_result jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_room_id uuid;
  target_job public.recognition_jobs%rowtype;
begin
  select recognition_jobs.room_id
  into target_room_id
  from public.recognition_jobs
  where recognition_jobs.id = p_job_id;

  if not found then return false; end if;

  perform 1 from public.rooms where rooms.id = target_room_id for update;
  select *
  into target_job
  from public.recognition_jobs
  where recognition_jobs.id = p_job_id
  for update;

  if target_job.status <> 'processing'
    or target_job.processing_token is distinct from p_processing_token then
    return false;
  end if;

  if p_raw_result is null
    or p_raw_result->>'schemaVersion' <> '1'
    or jsonb_typeof(p_raw_result->'categories') <> 'array'
    or jsonb_typeof(p_raw_result->'warnings') <> 'array' then
    raise exception using errcode = '22023', message = 'invalid recognition result';
  end if;

  update public.recognition_jobs
  set status = 'completed',
      raw_result = p_raw_result,
      warnings = p_raw_result->'warnings',
      processing_token = null,
      lease_expires_at = null,
      failure_reason = null
  where recognition_jobs.id = p_job_id
    and recognition_jobs.processing_token = p_processing_token;

  update public.menu_images
  set recognition_status = 'completed',
      failure_reason = null
  where menu_images.id = target_job.image_id;

  if not exists (
    select 1 from public.recognition_jobs
    where recognition_jobs.room_id = target_job.room_id
      and recognition_jobs.status not in ('completed', 'failed')
  ) then
    if p_merged_result is null then
      raise exception using
        errcode = '22023',
        message = 'terminal room requires merged recognition draft';
    end if;
    perform public.replace_room_menu_draft(target_job.room_id, p_merged_result);
    update public.recognition_jobs
    set warnings = p_merged_result->'warnings'
    where recognition_jobs.id = p_job_id;
    update public.rooms
    set status = 'reviewing'
    where rooms.id = target_job.room_id
      and rooms.status = 'recognizing';
  end if;

  return true;
end;
$$;

create function public.fail_recognition_job(
  p_job_id uuid,
  p_processing_token uuid,
  p_retryable boolean,
  p_failure_reason text,
  p_merged_result jsonb
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_room_id uuid;
  target_job public.recognition_jobs%rowtype;
  next_attempt smallint;
  next_status text;
begin
  select recognition_jobs.room_id
  into target_room_id
  from public.recognition_jobs
  where recognition_jobs.id = p_job_id;

  if not found then return 'lost'; end if;

  perform 1 from public.rooms where rooms.id = target_room_id for update;
  select *
  into target_job
  from public.recognition_jobs
  where recognition_jobs.id = p_job_id
  for update;

  if target_job.status <> 'processing'
    or target_job.processing_token is distinct from p_processing_token then
    return 'lost';
  end if;

  next_attempt := target_job.attempt_count + 1;
  if p_retryable and next_attempt < 3 then
    next_status := 'queued';
  else
    next_status := 'failed';
  end if;

  update public.recognition_jobs
  set status = next_status,
      attempt_count = next_attempt,
      processing_token = null,
      lease_expires_at = null,
      failure_reason = left(coalesce(p_failure_reason, 'provider_error'), 100),
      warnings = case
        when next_status = 'failed' and p_merged_result is not null
          then p_merged_result->'warnings'
        else recognition_jobs.warnings
      end
  where recognition_jobs.id = p_job_id
    and recognition_jobs.processing_token = p_processing_token;

  update public.menu_images
  set recognition_status = case
        when next_status = 'queued' then 'pending'
        else 'failed'
      end,
      failure_reason = left(coalesce(p_failure_reason, 'provider_error'), 100)
  where menu_images.id = target_job.image_id;

  if next_status = 'failed'
    and not exists (
      select 1 from public.recognition_jobs
      where recognition_jobs.room_id = target_job.room_id
        and recognition_jobs.status not in ('completed', 'failed')
    ) then
    if p_merged_result is null then
      raise exception using
        errcode = '22023',
        message = 'terminal room requires merged recognition draft';
    end if;
    perform public.replace_room_menu_draft(target_job.room_id, p_merged_result);
    update public.rooms
    set status = 'reviewing'
    where rooms.id = target_job.room_id
      and rooms.status = 'recognizing';
  end if;

  return case when next_status = 'queued' then 'retryable' else 'failed' end;
end;
$$;

create function public.read_recognition_queue()
returns table (msg_id bigint, message jsonb)
language sql
security definer
set search_path = ''
as $$
  select queue_message.msg_id, queue_message.message
  from pgmq.read('menu-recognition', 330, 4) as queue_message;
$$;

create function public.delete_recognition_queue_message(p_msg_id bigint)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select pgmq.delete('menu-recognition', p_msg_id);
$$;

revoke all on function public.replace_room_menu_draft(uuid, jsonb)
from public, anon, authenticated, service_role;
revoke all on function public.claim_recognition_job(uuid)
from public, anon, authenticated;
revoke all on function public.list_recognition_pages(uuid)
from public, anon, authenticated;
revoke all on function public.complete_recognition_job(uuid, uuid, jsonb, jsonb)
from public, anon, authenticated;
revoke all on function public.fail_recognition_job(uuid, uuid, boolean, text, jsonb)
from public, anon, authenticated;
revoke all on function public.read_recognition_queue()
from public, anon, authenticated;
revoke all on function public.delete_recognition_queue_message(bigint)
from public, anon, authenticated;

grant execute on function public.claim_recognition_job(uuid) to service_role;
grant execute on function public.list_recognition_pages(uuid) to service_role;
grant execute on function public.complete_recognition_job(uuid, uuid, jsonb, jsonb)
to service_role;
grant execute on function public.fail_recognition_job(uuid, uuid, boolean, text, jsonb)
to service_role;
grant execute on function public.read_recognition_queue() to service_role;
grant execute on function public.delete_recognition_queue_message(bigint)
to service_role;

select cron.schedule(
  'recognize-menu-pages-every-minute',
  '* * * * *',
  $cron$
    select net.http_post(
      url := secrets.project_url || '/functions/v1/recognize-menu-page',
      headers := jsonb_build_object(
        'content-type', 'application/json',
        'x-recognition-worker-secret', secrets.worker_secret
      ),
      body := '{}'::jsonb
    )
    from (
      select
        max(decrypted_secret) filter (where name = 'project_url') as project_url,
        max(decrypted_secret) filter (
          where name = 'recognition_worker_secret'
        ) as worker_secret
      from vault.decrypted_secrets
    ) as secrets
    where secrets.project_url is not null
      and secrets.worker_secret is not null;
  $cron$
);
