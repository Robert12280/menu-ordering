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
  active_image_count integer;
  next_position integer;
  created_job_id uuid;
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
      and name = p_room_id::text || '/' || p_image_id::text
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
    p_room_id::text || '/' || p_image_id::text,
    p_mime_type,
    p_byte_size,
    p_width,
    p_height,
    next_position
  );

  insert into public.recognition_jobs (room_id, image_id)
  values (p_room_id, p_image_id)
  returning id into created_job_id;

  return query
  select p_image_id, created_job_id, next_position, 'queued'::text;
end;
$$;

revoke all on function public.create_menu_image_upload(
  uuid,
  uuid,
  uuid,
  text,
  integer,
  integer,
  integer
) from public, anon, authenticated;

grant execute on function public.create_menu_image_upload(
  uuid,
  uuid,
  uuid,
  text,
  integer,
  integer,
  integer
) to service_role;
