begin;

select plan(36);

select has_table('public', 'rooms', 'rooms exists');
select has_table('public', 'menu_items', 'menu_items exists');
select has_function('public', 'create_room', array[]::text[], 'create_room exists');
select has_function('public', 'publish_room', array['uuid'], 'publish_room exists');
select col_is_pk('public', 'rooms', 'id', 'rooms.id is primary key');
select col_has_check('public', 'menu_items', 'base_price_twd', 'prices are checked');
select policies_are(
  'public',
  'rooms',
  array['host_select_room', 'host_update_room'],
  'rooms has host policies'
);
select policies_are(
  'public',
  'menu_items',
  array['host_manage_menu_items'],
  'items have host policy'
);

select is(
  (
    select array_agg(enumlabel::text order by enumsortorder)
    from pg_enum
    join pg_type on pg_type.oid = pg_enum.enumtypid
    join pg_namespace on pg_namespace.oid = pg_type.typnamespace
    where pg_namespace.nspname = 'public'
      and pg_type.typname = 'room_status'
  ),
  array['draft', 'recognizing', 'reviewing', 'open', 'locked', 'expired']::text[],
  'room_status has exactly the approved values'
);
select has_table('public', 'menu_images', 'menu_images exists');
select has_table('public', 'recognition_jobs', 'recognition_jobs exists');
select has_table('public', 'categories', 'categories exists');
select has_table('public', 'option_groups', 'option_groups exists');
select has_table('public', 'menu_options', 'menu_options exists');
select has_function(
  'public',
  'rotate_room_invite',
  array['uuid'],
  'rotate_room_invite exists'
);
select col_is_unique(
  'public',
  'recognition_jobs',
  'image_id',
  'one recognition job exists per image'
);
select col_has_check(
  'public',
  'recognition_jobs',
  'attempt_count',
  'job attempts are checked'
);
select is(
  (select public from storage.buckets where id = 'menu-images'),
  false,
  'menu-images bucket is private'
);
select ok(
  to_regclass('pgmq."q_menu-recognition"') is not null,
  'menu-recognition queue exists'
);
select ok(
  not has_schema_privilege('authenticated', 'pgmq', 'usage'),
  'authenticated cannot use the queue schema'
);

insert into auth.users (id)
values
  ('10000000-0000-0000-0000-000000000001'),
  ('20000000-0000-0000-0000-000000000002');

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  '10000000-0000-0000-0000-000000000001',
  true
);
select set_config(
  'test.host_room_id',
  public.create_room()::text,
  true
);
select set_config(
  'test.protected_room_id',
  public.create_room()::text,
  true
);
select throws_ok(
  format(
    'update public.rooms set status = ''open'' where id = %L::uuid',
    current_setting('test.protected_room_id')
  ),
  '42501',
  'permission denied for table rooms',
  'host cannot bypass publication by directly opening an empty draft room'
);
select throws_ok(
  format(
    $sql$
      update public.rooms
      set id = '60000000-0000-0000-0000-000000000006',
          host_user_id = '10000000-0000-0000-0000-000000000001',
          code = 'ABCDEF',
          version = 99,
          invite_token_hash = decode(repeat('00', 32), 'hex')
      where id = %L::uuid
    $sql$,
    current_setting('test.protected_room_id')
  ),
  '42501',
  'permission denied for table rooms',
  'host cannot directly mutate room identity, ownership, code, version, or invite hash'
);
select lives_ok(
  format(
    'update public.rooms set last_activity_at = now() where id = %L::uuid',
    current_setting('test.host_room_id')
  ),
  'host can still update room activity time'
);
reset role;
insert into public.categories (id, room_id, name, position)
values (
  '30000000-0000-0000-0000-000000000003',
  current_setting('test.host_room_id')::uuid,
  '主餐',
  0
);
insert into public.menu_items (
  id,
  room_id,
  category_id,
  name,
  base_price_twd,
  position
)
values (
  '40000000-0000-0000-0000-000000000004',
  current_setting('test.host_room_id')::uuid,
  '30000000-0000-0000-0000-000000000003',
  '牛肉麵',
  180,
  0
);
reset role;
insert into public.menu_images (
  id,
  room_id,
  storage_path,
  position
)
values (
  '50000000-0000-0000-0000-000000000005',
  current_setting('test.host_room_id')::uuid,
  current_setting('test.host_room_id')
    || '/50000000-0000-0000-0000-000000000005',
  0
);
insert into storage.objects (bucket_id, name)
values (
  'menu-images',
  current_setting('test.host_room_id')
    || '/50000000-0000-0000-0000-000000000005'
);
set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  '10000000-0000-0000-0000-000000000001',
  true
);
select ok(
  (select count(*) = 2 from public.rooms)
    and (select count(*) = 1 from public.menu_items)
    and (select count(*) = 1 from storage.objects where bucket_id = 'menu-images'),
  'host can create and read its room and menu plus the private image fixture'
);
select throws_ok(
  format(
    'insert into storage.objects (bucket_id, name) values (''menu-images'', %L)',
    current_setting('test.host_room_id')
      || '/extra/50000000-0000-0000-0000-000000000005'
  ),
  '42501',
  'new row violates row-level security policy for table "objects"',
  'host cannot insert a non-canonical image object path'
);
reset role;

insert into storage.objects (bucket_id, name)
values (
  'menu-images',
  current_setting('test.host_room_id')
    || '/legacy/50000000-0000-0000-0000-000000000005'
);

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  '10000000-0000-0000-0000-000000000001',
  true
);
select is(
  (
    select count(*)
    from storage.objects
    where name = current_setting('test.host_room_id')
      || '/legacy/50000000-0000-0000-0000-000000000005'
  ),
  0::bigint,
  'host cannot select a legacy non-canonical image object path'
);
select results_eq(
  format(
    $sql$
      with updated as (
      update storage.objects
      set metadata = '{}'::jsonb
      where name = %L
      returning 1
      )
      select count(*) from updated
    $sql$,
    current_setting('test.host_room_id')
      || '/legacy/50000000-0000-0000-0000-000000000005'
  ),
  $$ values (0::bigint) $$,
  'host cannot update a legacy non-canonical image object path'
);
select ok(
  (
    select count(*) = 1
      and bool_and(
        cmd = 'SELECT'
        and qual ~ 'name = menu_images\.storage_path'
        and with_check is null
      )
    from pg_catalog.pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname = 'host_select_menu_image_objects'
  ),
  'one SELECT-only storage policy uses canonical path ownership'
);
reset role;

create function pg_temp.other_user_is_isolated()
returns boolean
language plpgsql
as $$
declare
  insert_was_denied boolean := false;
begin
  if (select count(*) from public.rooms) <> 0
    or (select count(*) from public.menu_items) <> 0
    or (
      select count(*)
      from storage.objects
      where bucket_id = 'menu-images'
    ) <> 0 then
    return false;
  end if;

  begin
    insert into public.menu_items (
      room_id,
      category_id,
      name,
      base_price_twd,
      position
    )
    values (
      current_setting('test.host_room_id')::uuid,
      '30000000-0000-0000-0000-000000000003',
      '越權品項',
      1,
      1
    );
  exception
    when insufficient_privilege then
      insert_was_denied := true;
  end;

  return insert_was_denied;
end;
$$;

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  '20000000-0000-0000-0000-000000000002',
  true
);
select ok(
  pg_temp.other_user_is_isolated(),
  'another authenticated user cannot read or mutate host data'
);
reset role;

update public.rooms
set status = 'reviewing'
where id = current_setting('test.host_room_id')::uuid;

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  '20000000-0000-0000-0000-000000000002',
  true
);
select throws_ok(
  format(
    'select public.publish_room(%L::uuid)',
    current_setting('test.host_room_id')
  ),
  '42501',
  'permission denied for function publish_room',
  'another user cannot call the closed legacy publish function'
);
reset role;

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  '10000000-0000-0000-0000-000000000001',
  true
);
select throws_ok(
  format(
    'select public.publish_room(%L::uuid)',
    current_setting('test.host_room_id')
  ),
  '42501',
  'permission denied for function publish_room',
  'host cannot bypass versioned publication through the legacy function'
);
reset role;
select set_config(
  'test.invite_token',
  public.publish_menu_snapshot(
    current_setting('test.host_room_id')::uuid,
    '10000000-0000-0000-0000-000000000001'::uuid,
    1
  )->>'inviteToken',
  true
);
set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  '10000000-0000-0000-0000-000000000001',
  true
);
select ok(
  current_setting('test.invite_token') ~ '^[0-9a-f]{32}$',
  'publish returns a 128-bit token'
);
select ok(
  (
    select invite_token_hash = extensions.digest(
      current_setting('test.invite_token'),
      'sha256'
    )
    from public.rooms
    where id = current_setting('test.host_room_id')::uuid
  ),
  'publish stores only the token hash'
);
reset role;
select throws_ok(
  format(
    $sql$
      select public.publish_menu_snapshot(
        %L::uuid,
        '10000000-0000-0000-0000-000000000001'::uuid,
        1
      )
    $sql$,
    current_setting('test.host_room_id')
  ),
  '22023',
  'room must be reviewing before publication',
  'the raw publish token cannot be requested twice'
);

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  '20000000-0000-0000-0000-000000000002',
  true
);
select throws_ok(
  format(
    'select public.rotate_room_invite(%L::uuid)',
    current_setting('test.host_room_id')
  ),
  '42501',
  'room not found or not owned by caller',
  'another user cannot rotate a host invite'
);
reset role;

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  '10000000-0000-0000-0000-000000000001',
  true
);
select set_config(
  'test.rotated_invite_token',
  public.rotate_room_invite(current_setting('test.host_room_id')::uuid),
  true
);
select ok(
  current_setting('test.rotated_invite_token')
    <> current_setting('test.invite_token')
  and (
    select version = 2
      and invite_token_hash = extensions.digest(
        current_setting('test.rotated_invite_token'),
        'sha256'
      )
    from public.rooms
    where id = current_setting('test.host_room_id')::uuid
  ),
  'the host rotates the hash and increments room version'
);
reset role;

select * from finish();
rollback;
