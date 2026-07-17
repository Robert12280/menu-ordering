create table public.menu_image_upload_reservations (
  image_id uuid primary key,
  room_id uuid not null references public.rooms(id) on delete cascade,
  host_user_id uuid not null references auth.users(id) on delete cascade,
  storage_path text not null unique,
  state text not null default 'prepared',
  expires_at timestamptz not null default (now() + interval '1 hour'),
  created_at timestamptz not null default now(),
  constraint menu_image_upload_reservations_storage_path_check check (
    storage_path = room_id::text || '/' || image_id::text
  ),
  constraint menu_image_upload_reservations_state_check check (
    state in ('prepared', 'confirmed', 'aborted')
  )
);

create index menu_image_upload_reservations_expiry_idx
on public.menu_image_upload_reservations (expires_at)
where state in ('prepared', 'aborted');

alter table public.menu_image_upload_reservations enable row level security;

revoke all on public.menu_image_upload_reservations
from public, anon, authenticated;
grant select, insert, update, delete
on public.menu_image_upload_reservations to service_role;

revoke insert, update, delete on public.menu_images from authenticated;
revoke insert, update, delete on public.recognition_jobs from authenticated;

drop policy host_manage_menu_image_objects on storage.objects;

create policy host_select_menu_image_objects
on storage.objects
for select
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
);

create function public.prepare_menu_image_upload(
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

create function public.abort_menu_image_upload(
  p_room_id uuid,
  p_host_user_id uuid,
  p_image_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  reservation public.menu_image_upload_reservations%rowtype;
  canonical_storage_path text;
begin
  if p_room_id is null or p_host_user_id is null or p_image_id is null then
    return false;
  end if;

  canonical_storage_path := p_room_id::text || '/' || p_image_id::text;

  select *
  into reservation
  from public.menu_image_upload_reservations
  where menu_image_upload_reservations.image_id = p_image_id
  for update;

  if not found then
    return false;
  end if;

  if reservation.room_id is distinct from p_room_id
    or reservation.host_user_id is distinct from p_host_user_id
    or reservation.storage_path is distinct from canonical_storage_path then
    raise exception using
      errcode = '42501',
      message = 'upload reservation not owned by host';
  end if;

  if reservation.state = 'confirmed' then
    return false;
  end if;

  if reservation.state = 'prepared' then
    update public.menu_image_upload_reservations
    set state = 'aborted'
    where menu_image_upload_reservations.image_id = p_image_id;
  end if;

  return true;
end;
$$;

create function public.create_menu_image_upload(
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

revoke all on function public.prepare_menu_image_upload(uuid, uuid, uuid)
from public, anon, authenticated;
revoke all on function public.abort_menu_image_upload(uuid, uuid, uuid)
from public, anon, authenticated;
revoke all on function public.create_menu_image_upload(
  uuid,
  uuid,
  uuid,
  text,
  integer,
  integer,
  integer
) from public, anon, authenticated;

grant execute on function public.prepare_menu_image_upload(uuid, uuid, uuid)
to service_role;
grant execute on function public.abort_menu_image_upload(uuid, uuid, uuid)
to service_role;
grant execute on function public.create_menu_image_upload(
  uuid,
  uuid,
  uuid,
  text,
  integer,
  integer,
  integer
) to service_role;
