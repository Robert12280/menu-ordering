create schema if not exists private;
revoke all on schema private from public, anon, authenticated, service_role;

create function private.normalize_room_nickname(p_input text)
returns table (display_name text, nickname_key text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized_display text;
  normalized_key text;
  codepoint_text text;
  codepoint_value integer;
  utf16_code_units integer := 0;
  grapheme_count integer := 0;
  visible_base_found boolean := false;
  join_next_base boolean := false;
  previous_base_is_extended_pictographic boolean := false;
  regional_indicator_run integer := 0;
  is_variation_selector boolean;
  is_combining_mark boolean;
  is_default_ignorable boolean;
  is_extended_pictographic boolean;
begin
  normalized_display := pg_catalog.btrim(pg_catalog.regexp_replace(
    p_input, '[[:space:]]+', ' ', 'g'
  ));

  if normalized_display is null or normalized_display = '' then
    raise exception using errcode = 'P1004', message = 'invalid credential';
  end if;

  for codepoint_index in 1..pg_catalog.char_length(normalized_display) loop
    codepoint_text := pg_catalog.substr(
      normalized_display, codepoint_index, 1
    );
    codepoint_value := pg_catalog.ascii(codepoint_text);
    utf16_code_units := utf16_code_units + case
      when codepoint_value > 65535 then 2
      else 1
    end;

    if codepoint_value = 1564
      or codepoint_value between 8206 and 8207
      or codepoint_value between 8234 and 8238
      or codepoint_value between 8294 and 8297 then
      raise exception using errcode = 'P1004', message = 'invalid credential';
    end if;

    if codepoint_value between 0 and 31
      or codepoint_value between 127 and 159 then
      raise exception using errcode = 'P1004', message = 'invalid credential';
    end if;

    is_variation_selector := codepoint_value between 65024 and 65039
      or codepoint_value between 917760 and 917999;
    is_default_ignorable := codepoint_value in (173, 847, 6158, 8203, 8204,
        8205, 8288, 12644, 65279, 65440)
      or codepoint_value between 4447 and 4448
      or codepoint_value between 6068 and 6069
      or codepoint_value between 6155 and 6159
      or codepoint_value between 8234 and 8238
      or codepoint_value between 8288 and 8303
      or codepoint_value between 65520 and 65528
      or codepoint_value between 78896 and 78911
      or codepoint_value between 113824 and 113827
      or codepoint_value between 119155 and 119162
      or codepoint_value between 917504 and 921599;

    if is_default_ignorable
      and codepoint_value <> 8205
      and not is_variation_selector then
      raise exception using errcode = 'P1004', message = 'invalid credential';
    end if;

    if codepoint_value = 32 then
      grapheme_count := grapheme_count + 1;
      join_next_base := false;
      previous_base_is_extended_pictographic := false;
      regional_indicator_run := 0;
      continue;
    end if;

    if codepoint_value = 8205 then
      join_next_base := previous_base_is_extended_pictographic;
      regional_indicator_run := 0;
      continue;
    end if;

    if is_variation_selector then
      continue;
    end if;

    is_combining_mark := codepoint_value between 768 and 879
      or codepoint_value between 1155 and 1161
      or codepoint_value between 1425 and 1469
      or codepoint_value = 1471
      or codepoint_value between 1473 and 1474
      or codepoint_value between 1476 and 1477
      or codepoint_value = 1479
      or codepoint_value between 1552 and 1562
      or codepoint_value between 1611 and 1631
      or codepoint_value = 1648
      or codepoint_value between 1750 and 1756
      or codepoint_value between 1759 and 1764
      or codepoint_value between 1767 and 1768
      or codepoint_value between 1770 and 1773
      or codepoint_value between 7616 and 7679
      or codepoint_value between 8400 and 8447
      or codepoint_value between 65056 and 65071
      or codepoint_value between 127995 and 127999;

    visible_base_found := true;

    if is_combining_mark and grapheme_count > 0 then
      continue;
    end if;

    if codepoint_value between 127462 and 127487 then
      regional_indicator_run := regional_indicator_run + 1;
      if regional_indicator_run % 2 = 1 and not join_next_base then
        grapheme_count := grapheme_count + 1;
      end if;
      join_next_base := false;
      previous_base_is_extended_pictographic := false;
      continue;
    end if;

    regional_indicator_run := 0;
    is_extended_pictographic := codepoint_value in (
        169, 174, 8252, 8265, 8482, 8505, 9000, 9096, 9167,
        9410, 9654, 9664, 10004, 10006, 10013, 10017, 10024,
        10052, 10055, 10060, 10062, 10071, 10145, 10160,
        10175, 11088, 11093, 12336, 12349, 127279, 127374,
        127514, 127535
      )
      or codepoint_value between 8596 and 8601
      or codepoint_value between 8617 and 8618
      or codepoint_value between 8986 and 8987
      or codepoint_value between 9193 and 9203
      or codepoint_value between 9208 and 9210
      or codepoint_value between 9642 and 9643
      or codepoint_value between 9723 and 9726
      or codepoint_value between 9728 and 9733
      or codepoint_value between 9735 and 9746
      or codepoint_value between 9748 and 9861
      or codepoint_value between 9872 and 9989
      or codepoint_value between 9992 and 10002
      or codepoint_value between 10035 and 10036
      or codepoint_value between 10067 and 10069
      or codepoint_value between 10083 and 10087
      or codepoint_value between 10133 and 10135
      or codepoint_value between 10548 and 10549
      or codepoint_value between 11013 and 11015
      or codepoint_value between 11035 and 11036
      or codepoint_value between 126976 and 127231
      or codepoint_value between 127245 and 127247
      or codepoint_value between 127340 and 127345
      or codepoint_value between 127358 and 127359
      or codepoint_value between 127377 and 127386
      or codepoint_value between 127405 and 127461
      or codepoint_value between 127489 and 127503
      or codepoint_value between 127538 and 127546
      or codepoint_value between 127548 and 127551
      or codepoint_value between 127561 and 127994
      or codepoint_value between 128000 and 128317
      or codepoint_value between 128326 and 128591
      or codepoint_value between 128640 and 128767
      or codepoint_value between 128884 and 128895
      or codepoint_value between 128981 and 129023
      or codepoint_value between 129036 and 129039
      or codepoint_value between 129096 and 129103
      or codepoint_value between 129114 and 129119
      or codepoint_value between 129160 and 129167
      or codepoint_value between 129198 and 129279
      or codepoint_value between 129292 and 129338
      or codepoint_value between 129340 and 129349
      or codepoint_value between 129351 and 129791
      or codepoint_value between 130048 and 131069;
    if not (join_next_base and is_extended_pictographic) then
      grapheme_count := grapheme_count + 1;
    end if;
    previous_base_is_extended_pictographic := is_extended_pictographic;
    join_next_base := false;
  end loop;

  if not visible_base_found
    or grapheme_count not between 1 and 20
    or utf16_code_units > 512 then
    raise exception using errcode = 'P1004', message = 'invalid credential';
  end if;

  normalized_key := pg_catalog.lower(normalize(normalized_display, NFKC));
  return query select normalized_display, normalized_key;
end;
$$;

revoke all on function private.normalize_room_nickname(text)
from public, anon, authenticated, service_role;

alter table public.menu_options
  add constraint menu_options_room_group_id_key
  unique (room_id, option_group_id, id);

create table public.participants (
  id uuid primary key default extensions.gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  nickname text not null,
  nickname_key text not null,
  role text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint participants_room_id_id_key unique (room_id, id),
  constraint participants_room_id_user_id_key unique (room_id, user_id),
  constraint participants_room_id_nickname_key_key unique (room_id, nickname_key),
  constraint participants_role_check check (role in ('host', 'guest')),
  constraint participants_nickname_check check (
    octet_length(nickname) between 1 and 1536
  ),
  constraint participants_nickname_key_check check (
    octet_length(nickname_key) between 1 and 4096
  )
);

create unique index participants_one_host_per_room_idx
  on public.participants (room_id)
  where role = 'host';
create index participants_user_id_idx on public.participants (user_id);

create table public.order_lines (
  id uuid primary key default extensions.gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  participant_id uuid not null,
  item_id uuid not null,
  option_signature text not null,
  quantity integer not null,
  unit_price_twd integer not null,
  version bigint not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint order_lines_room_id_id_key unique (room_id, id),
  constraint order_lines_participant_item_signature_key
    unique (participant_id, item_id, option_signature),
  constraint order_lines_room_participant_fkey
    foreign key (room_id, participant_id)
    references public.participants(room_id, id)
    on delete cascade,
  constraint order_lines_room_item_fkey
    foreign key (room_id, item_id)
    references public.menu_items(room_id, id)
    on delete no action
    deferrable initially deferred,
  constraint order_lines_quantity_check check (quantity between 1 and 99),
  constraint order_lines_unit_price_twd_check check (unit_price_twd >= 0),
  constraint order_lines_version_check check (version >= 1),
  constraint order_lines_option_signature_check check (
    option_signature ~ '^[0-9a-f]{64}$'
  )
);

create index order_lines_room_id_idx on public.order_lines (room_id);
create index order_lines_room_participant_idx
  on public.order_lines (room_id, participant_id);

create table public.order_line_options (
  room_id uuid not null,
  order_line_id uuid not null,
  option_group_id uuid not null,
  option_id uuid not null,
  created_at timestamptz not null default now(),
  constraint order_line_options_pkey
    primary key (order_line_id, option_group_id, option_id),
  constraint order_line_options_room_line_fkey
    foreign key (room_id, order_line_id)
    references public.order_lines(room_id, id)
    on delete cascade,
  constraint order_line_options_room_group_fkey
    foreign key (room_id, option_group_id)
    references public.option_groups(room_id, id)
    on delete no action
    deferrable initially deferred,
  constraint order_line_options_room_group_option_fkey
    foreign key (room_id, option_group_id, option_id)
    references public.menu_options(room_id, option_group_id, id)
    on delete no action
    deferrable initially deferred
);

create index order_line_options_room_id_idx
  on public.order_line_options (room_id);

create table public.order_mutations (
  participant_id uuid not null,
  mutation_id uuid not null,
  room_id uuid not null,
  kind text not null,
  status text not null default 'applied',
  request_hash text not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  constraint order_mutations_pkey primary key (participant_id, mutation_id),
  constraint order_mutations_room_participant_fkey
    foreign key (room_id, participant_id)
    references public.participants(room_id, id)
    on delete cascade,
  constraint order_mutations_kind_check check (kind in ('upsert', 'delete')),
  constraint order_mutations_status_check check (status = 'applied'),
  constraint order_mutations_request_hash_check check (
    request_hash ~ '^[0-9a-f]{64}$'
  ),
  constraint order_mutations_result_check check (
    jsonb_typeof(result) = 'object'
  )
);

create index order_mutations_room_id_idx on public.order_mutations (room_id);

create table public.room_notices (
  id uuid primary key default extensions.gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  notice_type text not null,
  affected_participant_id uuid,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  constraint room_notices_room_id_id_key unique (room_id, id),
  constraint room_notices_room_participant_fkey
    foreign key (room_id, affected_participant_id)
    references public.participants(room_id, id)
    on delete cascade,
  constraint room_notices_type_check check (
    notice_type in ('price_changed', 'order_cancelled')
  ),
  constraint room_notices_payload_check check (
    jsonb_typeof(payload) = 'object'
  ),
  constraint room_notices_read_at_check check (
    read_at is null or read_at >= created_at
  )
);

create index room_notices_room_recipient_idx
  on public.room_notices (room_id, affected_participant_id, created_at);

create trigger participants_set_updated_at
before update on public.participants
for each row execute function public.set_updated_at();
create trigger order_lines_set_updated_at
before update on public.order_lines
for each row execute function public.set_updated_at();

insert into public.participants (
  room_id,
  user_id,
  nickname,
  nickname_key,
  role
)
select rooms.id, rooms.host_user_id, 'Host', 'host', 'host'
from public.rooms
where not exists (
  select 1
  from public.participants
  where participants.room_id = rooms.id
    and participants.role = 'host'
);

create function public.is_room_member(p_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.participants
    where participants.room_id = p_room_id
      and participants.user_id = (select auth.uid())
  );
$$;

create function public.is_room_host(p_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.participants
    where participants.room_id = p_room_id
      and participants.user_id = (select auth.uid())
      and participants.role = 'host'
  );
$$;

create function public.current_participant_id(p_room_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select participants.id
  from public.participants
  where participants.room_id = p_room_id
    and participants.user_id = (select auth.uid());
$$;

create or replace function public.create_room()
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
      room_code := room_code || pg_catalog.substr(
        alphabet,
        (pg_catalog.get_byte(random_bytes, byte_index) % pg_catalog.length(alphabet)) + 1,
        1
      );
    end loop;

    begin
      insert into public.rooms (host_user_id, code)
      values (host_id, room_code)
      returning id into room_id;

      insert into public.participants (
        room_id, user_id, nickname, nickname_key, role
      ) values (
        room_id, host_id, 'Host', 'host', 'host'
      );

      return room_id;
    exception
      when unique_violation then
        null;
    end;
  end loop;

  raise exception using
    errcode = 'P0001', message = 'unable to allocate a unique room code';
end;
$$;

create function public.join_room(
  p_invite_token text,
  p_nickname text,
  p_nickname_key text,
  p_room_code text
)
returns table (room_id uuid, participant_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  target_room public.rooms%rowtype;
  normalized_nickname text;
  computed_nickname_key text;
  supplied_nickname_key text;
  normalized_code text;
  existing_participant_id uuid;
begin
  if caller_id is null then
    raise exception using errcode = '42501', message = 'authentication required';
  end if;

  if (p_invite_token is null) = (p_room_code is null) then
    raise exception using errcode = 'P1004', message = 'invalid credential';
  end if;

  select display_name, nickname_key
  into normalized_nickname, computed_nickname_key
  from private.normalize_room_nickname(p_nickname);
  supplied_nickname_key := pg_catalog.lower(pg_catalog.btrim(
    pg_catalog.regexp_replace(
      normalize(p_nickname_key, NFKC), '[[:space:]]+', ' ', 'g'
    )
  ));

  if supplied_nickname_key is distinct from computed_nickname_key then
    raise exception using errcode = 'P1004', message = 'invalid credential';
  end if;

  if p_room_code is not null then
    normalized_code := pg_catalog.upper(pg_catalog.btrim(p_room_code));
    if normalized_code !~ '^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$' then
      raise exception using errcode = 'P1004', message = 'invalid credential';
    end if;

    select rooms.*
    into target_room
    from public.rooms
    where rooms.code = normalized_code
    for update;
  else
    if p_invite_token = '' then
      raise exception using errcode = 'P1004', message = 'invalid credential';
    end if;

    select rooms.*
    into target_room
    from public.rooms
    where rooms.invite_token_hash = extensions.digest(p_invite_token, 'sha256')
    for update;
  end if;

  if not found then
    raise exception using errcode = 'P1004', message = 'invalid credential';
  end if;

  select participants.id
  into existing_participant_id
  from public.participants
  where participants.room_id = target_room.id
    and participants.user_id = caller_id;

  if found then
    return query select target_room.id, existing_participant_id;
    return;
  end if;

  if target_room.status <> 'open' or target_room.expires_at <= now() then
    raise exception using errcode = 'P1003', message = 'room unavailable';
  end if;

  if (
    select count(*)
    from public.participants
    where participants.room_id = target_room.id
  ) >= 20 then
    raise exception using errcode = 'P1002', message = 'room full';
  end if;

  begin
    insert into public.participants (
      room_id, user_id, nickname, nickname_key, role
    ) values (
      target_room.id,
      caller_id,
      normalized_nickname,
      computed_nickname_key,
      'guest'
    )
    returning participants.id into existing_participant_id;
  exception
    when unique_violation then
      raise exception using errcode = 'P1001', message = 'nickname taken';
  end;

  return query select target_room.id, existing_participant_id;
end;
$$;

create or replace function public.prepare_menu_image_upload(
  p_room_id uuid,
  p_host_user_id uuid,
  p_image_id uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_room public.rooms%rowtype;
  canonical_storage_path text;
  existing_reservation public.menu_image_upload_reservations%rowtype;
  active_image_count integer;
begin
  if p_room_id is null or p_host_user_id is null or p_image_id is null then
    raise exception using
      errcode = '22023',
      message = 'invalid upload reservation identity';
  end if;

  select *
  into target_room
  from public.rooms
  where id = p_room_id
  for update;

  if not found
    or target_room.host_user_id is distinct from p_host_user_id then
    raise exception using
      errcode = '42501',
      message = 'room not found or not owned by host';
  end if;

  if target_room.status not in ('draft', 'recognizing', 'reviewing') then
    raise exception using
      errcode = '22023',
      message = 'room does not accept menu writes';
  end if;

  canonical_storage_path := p_room_id::text || '/' || p_image_id::text;

  select *
  into existing_reservation
  from public.menu_image_upload_reservations
  where menu_image_upload_reservations.image_id = p_image_id
  for update;

  if found then
    if existing_reservation.room_id = p_room_id
      and existing_reservation.host_user_id = p_host_user_id
      and existing_reservation.storage_path = canonical_storage_path
      and existing_reservation.state = 'prepared'
      and existing_reservation.expires_at > now() then
      return canonical_storage_path;
    end if;
    raise exception using
      errcode = 'P0001',
      message = 'upload_reservation_conflict';
  end if;

  select count(*)::integer
  into active_image_count
  from public.menu_images
  where room_id = p_room_id;

  if active_image_count >= 8 then
    raise exception using errcode = 'P0001', message = 'room_image_limit';
  end if;

  insert into public.menu_image_upload_reservations (
    image_id,
    room_id,
    host_user_id,
    storage_path
  )
  values (
    p_image_id,
    p_room_id,
    p_host_user_id,
    canonical_storage_path
  );

  return canonical_storage_path;
end;
$$;

create or replace function public.create_menu_image_upload(
  p_room_id uuid,
  p_host_user_id uuid,
  p_image_id uuid,
  p_mime_type text,
  p_byte_size integer,
  p_width integer,
  p_height integer
)
returns table (
  image_id uuid,
  job_id uuid,
  "position" integer,
  status text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_room public.rooms%rowtype;
  reservation public.menu_image_upload_reservations%rowtype;
  existing_upload record;
  active_image_count integer;
  next_position integer;
  created_job_id uuid;
  canonical_storage_path text;
begin
  if p_image_id is null
    or p_mime_type <> 'image/webp'
    or p_byte_size is null
    or p_byte_size <= 0
    or p_byte_size > 4000000
    or p_width is null
    or p_width <= 0
    or p_width > 3000
    or p_height is null
    or p_height <= 0
    or p_height > 3000 then
    raise exception using
      errcode = '22023',
      message = 'invalid normalized image metadata';
  end if;

  select *
  into target_room
  from public.rooms
  where id = p_room_id
  for update;

  if not found
    or target_room.host_user_id is distinct from p_host_user_id then
    raise exception using
      errcode = '42501',
      message = 'room not found or not owned by host';
  end if;

  if target_room.status not in ('draft', 'recognizing', 'reviewing') then
    raise exception using
      errcode = '22023',
      message = 'room does not accept menu writes';
  end if;

  canonical_storage_path := p_room_id::text || '/' || p_image_id::text;

  select *
  into reservation
  from public.menu_image_upload_reservations
  where menu_image_upload_reservations.image_id = p_image_id
  for update;

  if not found then
    raise exception using
      errcode = 'P0001',
      message = 'upload_reservation_missing';
  end if;

  if reservation.room_id is distinct from p_room_id
    or reservation.host_user_id is distinct from p_host_user_id
    or reservation.storage_path is distinct from canonical_storage_path then
    raise exception using
      errcode = '42501',
      message = 'upload reservation not owned by host';
  end if;

  if reservation.state = 'confirmed' then
    select
      menu_images.id as image_id,
      menu_images.storage_path,
      menu_images.mime_type,
      menu_images.byte_size,
      menu_images.width,
      menu_images.height,
      menu_images.position,
      recognition_jobs.id as job_id
    into existing_upload
    from public.menu_images
    join public.recognition_jobs
      on recognition_jobs.room_id = menu_images.room_id
      and recognition_jobs.image_id = menu_images.id
    where menu_images.room_id = p_room_id
      and menu_images.id = p_image_id;

    if found
      and existing_upload.storage_path = canonical_storage_path
      and existing_upload.mime_type = p_mime_type
      and existing_upload.byte_size = p_byte_size
      and existing_upload.width = p_width
      and existing_upload.height = p_height then
      return query
      select
        existing_upload.image_id,
        existing_upload.job_id,
        existing_upload.position,
        'queued'::text;
      return;
    end if;

    raise exception using
      errcode = 'P0001',
      message = 'image_confirmation_conflict';
  end if;

  if reservation.state = 'aborted' then
    raise exception using
      errcode = 'P0001',
      message = 'upload_reservation_aborted';
  end if;

  if reservation.expires_at <= now() then
    raise exception using
      errcode = 'P0001',
      message = 'upload_reservation_expired';
  end if;

  select count(*)::integer, coalesce(max(menu_images.position) + 1, 0)
  into active_image_count, next_position
  from public.menu_images
  where room_id = p_room_id;

  if active_image_count >= 8 then
    raise exception using errcode = 'P0001', message = 'room_image_limit';
  end if;

  if not exists (
    select 1
    from storage.objects
    where bucket_id = 'menu-images'
      and name = canonical_storage_path
  ) then
    raise exception using errcode = 'P0001', message = 'uploaded_object_missing';
  end if;

  insert into public.menu_images (
    id,
    room_id,
    storage_path,
    mime_type,
    byte_size,
    width,
    height,
    position
  )
  values (
    p_image_id,
    p_room_id,
    canonical_storage_path,
    p_mime_type,
    p_byte_size,
    p_width,
    p_height,
    next_position
  );

  insert into public.recognition_jobs (room_id, image_id)
  values (p_room_id, p_image_id)
  returning id into created_job_id;

  perform pgmq.send(
    'menu-recognition',
    jsonb_build_object('jobId', created_job_id)
  );

  update public.menu_image_upload_reservations
  set state = 'confirmed'
  where menu_image_upload_reservations.image_id = p_image_id;

  return query
  select p_image_id, created_job_id, next_position, 'queued'::text;
end;
$$;

create or replace function public.complete_recognition_job(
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
  target_room_status public.room_status;
  target_job public.recognition_jobs%rowtype;
begin
  select recognition_jobs.room_id
  into target_room_id
  from public.recognition_jobs
  where recognition_jobs.id = p_job_id;

  if not found then return false; end if;

  select rooms.status
  into target_room_status
  from public.rooms
  where rooms.id = target_room_id
  for update;

  if not found then return false; end if;

  if target_room_status not in ('draft', 'recognizing', 'reviewing') then
    raise exception using
      errcode = '22023',
      message = 'room does not accept menu writes';
  end if;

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

create function public.upsert_order_line(
  p_room_id uuid,
  p_item_id uuid,
  p_option_ids uuid[],
  p_quantity integer,
  p_expected_version bigint,
  p_mutation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_participant_id uuid;
  target_status public.room_status;
  selected_option_ids uuid[] := coalesce(p_option_ids, '{}'::uuid[]);
  selected_count integer;
  matched_count integer;
  item_price integer;
  option_price integer;
  canonical_price integer;
  canonical_signature text;
  request_hash_value text;
  prior_request_hash text;
  prior_result jsonb;
  target_line public.order_lines%rowtype;
  line_result jsonb;
  previous_price integer;
begin
  if auth.uid() is null then
    raise exception using errcode = '42501', message = 'authentication required';
  end if;

  select rooms.status
  into target_status
  from public.rooms
  where rooms.id = p_room_id
  for update;

  if not found then
    raise exception using errcode = 'P2006', message = 'order target not found';
  end if;

  select participants.id
  into caller_participant_id
  from public.participants
  where participants.room_id = p_room_id
    and participants.user_id = auth.uid();

  if not found then
    raise exception using errcode = 'P2001', message = 'room membership required';
  end if;

  if p_mutation_id is null then
    raise exception using errcode = 'P2004', message = 'invalid order selection';
  end if;

  request_hash_value := pg_catalog.encode(extensions.digest(
    pg_catalog.concat_ws(
      '|',
      'upsert',
      p_room_id::text,
      p_item_id::text,
      coalesce((
        select pg_catalog.string_agg(option_id::text, ',' order by option_id)
        from pg_catalog.unnest(selected_option_ids) as selected(option_id)
      ), ''),
      p_quantity::text,
      p_expected_version::text
    ),
    'sha256'
  ), 'hex');

  select order_mutations.request_hash, order_mutations.result
  into prior_request_hash, prior_result
  from public.order_mutations
  where order_mutations.participant_id = caller_participant_id
    and order_mutations.mutation_id = p_mutation_id;

  if found then
    if prior_request_hash <> request_hash_value then
      raise exception using errcode = 'P2009', message = 'mutation conflict';
    end if;
    return prior_result;
  end if;

  if target_status <> 'open' then
    raise exception using errcode = 'P2002', message = 'room is not open';
  end if;

  if p_quantity is null or p_quantity not between 1 and 99 then
    raise exception using errcode = 'P2005', message = 'invalid quantity';
  end if;

  if p_expected_version is null or p_expected_version < 0 then
    raise exception using errcode = 'P2003', message = 'stale order version';
  end if;

  select menu_items.base_price_twd
  into item_price
  from public.menu_items
  where menu_items.room_id = p_room_id
    and menu_items.id = p_item_id
    and menu_items.is_available;

  if not found then
    raise exception using errcode = 'P2006', message = 'order target not found';
  end if;

  selected_count := pg_catalog.cardinality(selected_option_ids);
  if selected_count <> (
    select count(distinct selected.option_id)
    from pg_catalog.unnest(selected_option_ids) as selected(option_id)
  ) then
    raise exception using errcode = 'P2004', message = 'invalid order selection';
  end if;

  select count(*), coalesce(sum(menu_options.price_delta_twd), 0)
  into matched_count, option_price
  from pg_catalog.unnest(selected_option_ids) as selected(option_id)
  join public.menu_options
    on menu_options.room_id = p_room_id
    and menu_options.id = selected.option_id
  join public.option_groups
    on option_groups.room_id = menu_options.room_id
    and option_groups.id = menu_options.option_group_id
    and option_groups.menu_item_id = p_item_id;

  if matched_count <> selected_count then
    raise exception using errcode = 'P2004', message = 'invalid order selection';
  end if;

  if exists (
    select 1
    from public.option_groups
    where option_groups.room_id = p_room_id
      and option_groups.menu_item_id = p_item_id
      and (
        select count(*)
        from pg_catalog.unnest(selected_option_ids) as selected(option_id)
        join public.menu_options
          on menu_options.room_id = p_room_id
          and menu_options.option_group_id = option_groups.id
          and menu_options.id = selected.option_id
      ) not between option_groups.min_select and option_groups.max_select
  ) then
    raise exception using errcode = 'P2004', message = 'invalid order selection';
  end if;

  canonical_signature := pg_catalog.encode(extensions.digest(
    coalesce((
      select pg_catalog.string_agg(selected.option_id::text, ',' order by selected.option_id)
      from pg_catalog.unnest(selected_option_ids) as selected(option_id)
    ), ''),
    'sha256'
  ), 'hex');
  canonical_price := item_price + option_price;

  select order_lines.*
  into target_line
  from public.order_lines
  where order_lines.participant_id = caller_participant_id
    and order_lines.item_id = p_item_id
    and order_lines.option_signature = canonical_signature
  for update;

  if found then
    if target_line.version <> p_expected_version then
      raise exception using errcode = 'P2003', message = 'stale order version';
    end if;

    previous_price := target_line.unit_price_twd;
    update public.order_lines
    set quantity = p_quantity,
        unit_price_twd = canonical_price,
        version = version + 1
    where id = target_line.id
    returning * into target_line;

    delete from public.order_line_options
    where order_line_id = target_line.id;

    if previous_price <> canonical_price then
      insert into public.room_notices (
        room_id, notice_type, affected_participant_id, payload
      ) values (
        p_room_id,
        'price_changed',
        caller_participant_id,
        pg_catalog.jsonb_build_object(
          'orderLineId', target_line.id,
          'previousUnitPriceTwd', previous_price,
          'unitPriceTwd', canonical_price
        )
      );
    end if;
  else
    if p_expected_version <> 0 then
      raise exception using errcode = 'P2003', message = 'stale order version';
    end if;

    insert into public.order_lines (
      room_id,
      participant_id,
      item_id,
      option_signature,
      quantity,
      unit_price_twd
    ) values (
      p_room_id,
      caller_participant_id,
      p_item_id,
      canonical_signature,
      p_quantity,
      canonical_price
    )
    returning * into target_line;
  end if;

  insert into public.order_line_options (
    room_id, order_line_id, option_group_id, option_id
  )
  select
    p_room_id,
    target_line.id,
    menu_options.option_group_id,
    menu_options.id
  from pg_catalog.unnest(selected_option_ids) as selected(option_id)
  join public.menu_options
    on menu_options.room_id = p_room_id
    and menu_options.id = selected.option_id
  order by menu_options.option_group_id, menu_options.id;

  select pg_catalog.jsonb_build_object(
    'outcome', 'upserted',
    'line', pg_catalog.jsonb_build_object(
      'id', target_line.id,
      'roomId', target_line.room_id,
      'participantId', target_line.participant_id,
      'itemId', target_line.item_id,
      'optionSignature', target_line.option_signature,
      'quantity', target_line.quantity,
      'unitPriceTwd', target_line.unit_price_twd,
      'version', target_line.version,
      'options', coalesce((
        select pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'optionGroupId', order_line_options.option_group_id,
            'optionId', order_line_options.option_id
          )
          order by order_line_options.option_group_id, order_line_options.option_id
        )
        from public.order_line_options
        where order_line_options.order_line_id = target_line.id
      ), '[]'::jsonb)
    )
  ) into line_result;

  insert into public.order_mutations (
    participant_id, mutation_id, room_id, kind, request_hash, result
  ) values (
    caller_participant_id,
    p_mutation_id,
    p_room_id,
    'upsert',
    request_hash_value,
    line_result
  );

  return line_result;
end;
$$;

create function public.delete_order_line(
  p_room_id uuid,
  p_order_line_id uuid,
  p_expected_version bigint,
  p_mutation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_participant_id uuid;
  target_status public.room_status;
  target_line public.order_lines%rowtype;
  request_hash_value text;
  prior_request_hash text;
  prior_result jsonb;
  delete_result jsonb;
begin
  if auth.uid() is null then
    raise exception using errcode = '42501', message = 'authentication required';
  end if;

  select rooms.status
  into target_status
  from public.rooms
  where rooms.id = p_room_id
  for update;

  if not found then
    raise exception using errcode = 'P2006', message = 'order target not found';
  end if;

  select participants.id
  into caller_participant_id
  from public.participants
  where participants.room_id = p_room_id
    and participants.user_id = auth.uid();

  if not found then
    raise exception using errcode = 'P2001', message = 'room membership required';
  end if;

  if p_mutation_id is null then
    raise exception using errcode = 'P2006', message = 'order target not found';
  end if;

  request_hash_value := pg_catalog.encode(extensions.digest(
    pg_catalog.concat_ws(
      '|',
      'delete',
      p_room_id::text,
      p_order_line_id::text,
      p_expected_version::text
    ),
    'sha256'
  ), 'hex');

  select order_mutations.request_hash, order_mutations.result
  into prior_request_hash, prior_result
  from public.order_mutations
  where order_mutations.participant_id = caller_participant_id
    and order_mutations.mutation_id = p_mutation_id;

  if found then
    if prior_request_hash <> request_hash_value then
      raise exception using errcode = 'P2009', message = 'mutation conflict';
    end if;
    return prior_result;
  end if;

  if target_status <> 'open' then
    raise exception using errcode = 'P2002', message = 'room is not open';
  end if;

  select order_lines.*
  into target_line
  from public.order_lines
  where order_lines.room_id = p_room_id
    and order_lines.id = p_order_line_id
  for update;

  if not found then
    raise exception using errcode = 'P2006', message = 'order target not found';
  end if;

  if target_line.participant_id <> caller_participant_id then
    raise exception using errcode = 'P2007', message = 'order ownership required';
  end if;

  if p_expected_version is null or target_line.version <> p_expected_version then
    raise exception using errcode = 'P2003', message = 'stale order version';
  end if;

  delete_result := pg_catalog.jsonb_build_object(
    'outcome', 'deleted',
    'orderLineId', target_line.id,
    'participantId', target_line.participant_id,
    'version', target_line.version
  );

  delete from public.order_lines where id = target_line.id;

  insert into public.order_mutations (
    participant_id, mutation_id, room_id, kind, request_hash, result
  ) values (
    caller_participant_id,
    p_mutation_id,
    p_room_id,
    'delete',
    request_hash_value,
    delete_result
  );

  return delete_result;
end;
$$;

create function public.lock_room(
  p_room_id uuid,
  p_expected_version bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_room public.rooms%rowtype;
begin
  if auth.uid() is null then
    raise exception using errcode = '42501', message = 'authentication required';
  end if;

  select rooms.*
  into target_room
  from public.rooms
  where rooms.id = p_room_id
  for update;

  if not found then
    raise exception using errcode = 'P2006', message = 'room not found';
  end if;

  if not public.is_room_host(p_room_id) then
    raise exception using errcode = 'P2008', message = 'room host required';
  end if;

  if p_expected_version is null or target_room.version <> p_expected_version then
    raise exception using errcode = 'P2003', message = 'stale room version';
  end if;

  if target_room.status <> 'open' then
    raise exception using errcode = 'P2002', message = 'room is not open';
  end if;

  update public.rooms
  set status = 'locked',
      version = version + 1,
      locked_at = now(),
      last_activity_at = now()
  where id = p_room_id
  returning * into target_room;

  return pg_catalog.jsonb_build_object(
    'roomId', target_room.id,
    'status', target_room.status,
    'version', target_room.version,
    'lockedAt', target_room.locked_at
  );
end;
$$;

create function public.room_snapshot(p_room_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  caller_participant_id uuid;
  target_room public.rooms%rowtype;
  published_menu jsonb;
begin
  if auth.uid() is null then
    raise exception using errcode = '42501', message = 'authentication required';
  end if;

  select participants.id
  into caller_participant_id
  from public.participants
  where participants.room_id = p_room_id
    and participants.user_id = auth.uid();

  if not found then
    raise exception using errcode = 'P2001', message = 'room membership required';
  end if;

  select rooms.*
  into target_room
  from public.rooms
  where rooms.id = p_room_id;

  if not found then
    raise exception using errcode = 'P2006', message = 'room not found';
  end if;

  select published_menu_snapshots.snapshot
  into published_menu
  from public.published_menu_snapshots
  where published_menu_snapshots.room_id = p_room_id
  order by published_menu_snapshots.menu_version desc
  limit 1;

  return pg_catalog.jsonb_build_object(
    'schemaVersion', 1,
    'room', pg_catalog.jsonb_build_object(
      'id', target_room.id,
      'status', target_room.status,
      'currency', target_room.currency,
      'version', target_room.version,
      'menuVersion', target_room.menu_version,
      'lockedAt', target_room.locked_at,
      'expiresAt', target_room.expires_at
    ),
    'menu', published_menu,
    'currentParticipantId', caller_participant_id,
    'participants', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', participants.id,
          'nickname', participants.nickname,
          'role', participants.role,
          'createdAt', participants.created_at
        )
        order by participants.created_at, participants.id
      )
      from public.participants
      where participants.room_id = p_room_id
    ), '[]'::jsonb),
    'orderLines', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', order_lines.id,
          'participantId', order_lines.participant_id,
          'itemId', order_lines.item_id,
          'optionSignature', order_lines.option_signature,
          'quantity', order_lines.quantity,
          'unitPriceTwd', order_lines.unit_price_twd,
          'version', order_lines.version,
          'updatedAt', order_lines.updated_at,
          'options', coalesce((
            select pg_catalog.jsonb_agg(
              pg_catalog.jsonb_build_object(
                'optionGroupId', order_line_options.option_group_id,
                'optionId', order_line_options.option_id
              )
              order by order_line_options.option_group_id,
                order_line_options.option_id
            )
            from public.order_line_options
            where order_line_options.room_id = p_room_id
              and order_line_options.order_line_id = order_lines.id
          ), '[]'::jsonb)
        )
        order by order_lines.created_at, order_lines.id
      )
      from public.order_lines
      where order_lines.room_id = p_room_id
    ), '[]'::jsonb),
    'notices', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', room_notices.id,
          'type', room_notices.notice_type,
          'affectedParticipantId', room_notices.affected_participant_id,
          'payload', room_notices.payload,
          'createdAt', room_notices.created_at,
          'readAt', room_notices.read_at
        )
        order by room_notices.created_at, room_notices.id
      )
      from public.room_notices
      where room_notices.room_id = p_room_id
        and (
          room_notices.affected_participant_id is null
          or room_notices.affected_participant_id = caller_participant_id
        )
    ), '[]'::jsonb)
  );
end;
$$;

alter table public.participants enable row level security;
alter table public.order_lines enable row level security;
alter table public.order_line_options enable row level security;
alter table public.order_mutations enable row level security;
alter table public.room_notices enable row level security;

create policy room_members_select_safe_participants
on public.participants
for select
to authenticated
using (public.is_room_member(room_id));

create policy room_members_select_order_lines
on public.order_lines
for select
to authenticated
using (public.is_room_member(room_id));

create policy room_members_select_order_line_options
on public.order_line_options
for select
to authenticated
using (public.is_room_member(room_id));

create policy participants_select_own_mutations
on public.order_mutations
for select
to authenticated
using (
  public.current_participant_id(room_id) = participant_id
);

create policy participants_select_relevant_notices
on public.room_notices
for select
to authenticated
using (
  public.is_room_member(room_id)
  and (
    affected_participant_id is null
    or affected_participant_id = public.current_participant_id(room_id)
  )
);

revoke all on public.participants from public, anon, authenticated;
revoke all on public.order_lines from public, anon, authenticated;
revoke all on public.order_line_options from public, anon, authenticated;
revoke all on public.order_mutations from public, anon, authenticated;
revoke all on public.room_notices from public, anon, authenticated;

grant select (id, room_id, nickname, role, created_at)
on public.participants to authenticated;
grant select on public.order_lines to authenticated;
grant select on public.order_line_options to authenticated;
grant select (
  participant_id, mutation_id, room_id, kind, status, result, created_at
) on public.order_mutations to authenticated;
grant select on public.room_notices to authenticated;

revoke all on function public.is_room_member(uuid) from public, anon;
revoke all on function public.is_room_host(uuid) from public, anon;
revoke all on function public.current_participant_id(uuid) from public, anon;
revoke all on function public.join_room(text, text, text, text) from public, anon;
revoke all on function public.room_snapshot(uuid) from public, anon;
revoke all on function public.upsert_order_line(
  uuid, uuid, uuid[], integer, bigint, uuid
) from public, anon;
revoke all on function public.delete_order_line(
  uuid, uuid, bigint, uuid
) from public, anon;
revoke all on function public.lock_room(uuid, bigint) from public, anon;

grant execute on function public.is_room_member(uuid) to authenticated;
grant execute on function public.is_room_host(uuid) to authenticated;
grant execute on function public.current_participant_id(uuid) to authenticated;
grant execute on function public.join_room(text, text, text, text)
to authenticated;
grant execute on function public.room_snapshot(uuid) to authenticated;
grant execute on function public.upsert_order_line(
  uuid, uuid, uuid[], integer, bigint, uuid
) to authenticated;
grant execute on function public.delete_order_line(
  uuid, uuid, bigint, uuid
) to authenticated;
grant execute on function public.lock_room(uuid, bigint) to authenticated;

alter table realtime.messages enable row level security;

drop policy if exists "room members receive collaboration events"
on realtime.messages;
create policy "room members receive collaboration events"
on realtime.messages
for select
to authenticated
using (
  realtime.messages.extension in ('broadcast', 'presence')
  and case
    when (select realtime.topic())
      ~ '^room:[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    then public.is_room_member(
      pg_catalog.substr((select realtime.topic()), 6)::uuid
    )
    else false
  end
);

drop policy if exists "room members send collaboration events"
on realtime.messages;
create policy "room members send collaboration events"
on realtime.messages
for insert
to authenticated
with check (
  realtime.messages.extension in ('broadcast', 'presence')
  and case
    when (select realtime.topic())
      ~ '^room:[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    then public.is_room_member(
      pg_catalog.substr((select realtime.topic()), 6)::uuid
    )
    else false
  end
);
