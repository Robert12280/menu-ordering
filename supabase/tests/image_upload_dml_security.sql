begin;

select plan(14);

insert into auth.users (id)
values
  ('81000000-0000-4000-8000-000000000001'),
  ('82000000-0000-4000-8000-000000000002');

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  '81000000-0000-4000-8000-000000000001',
  true
);
select set_config(
  'test.dml_room_id',
  public.create_room()::text,
  true
);

reset role;
insert into public.menu_images (
  id, room_id, storage_path, mime_type, byte_size, width, height, position
)
values
  (
    '83000000-0000-4000-8000-000000000003',
    current_setting('test.dml_room_id')::uuid,
    current_setting('test.dml_room_id')
      || '/83000000-0000-4000-8000-000000000003',
    'image/webp', 750000, 1500, 1000, 0
  ),
  (
    '84000000-0000-4000-8000-000000000004',
    current_setting('test.dml_room_id')::uuid,
    current_setting('test.dml_room_id')
      || '/84000000-0000-4000-8000-000000000004',
    'image/webp', 750000, 1500, 1000, 1
  );
insert into public.recognition_jobs (room_id, image_id)
values (
  current_setting('test.dml_room_id')::uuid,
  '83000000-0000-4000-8000-000000000003'
);
insert into public.menu_image_upload_reservations (
  image_id, room_id, host_user_id, storage_path, state
)
values (
  '83000000-0000-4000-8000-000000000003',
  current_setting('test.dml_room_id')::uuid,
  '81000000-0000-4000-8000-000000000001',
  current_setting('test.dml_room_id')
    || '/83000000-0000-4000-8000-000000000003',
  'confirmed'
);
insert into storage.objects (bucket_id, name)
values (
  'menu-images',
  current_setting('test.dml_room_id')
    || '/83000000-0000-4000-8000-000000000003'
);

select ok(
  has_table_privilege('authenticated', 'public.menu_images', 'select')
  and not has_table_privilege(
    'authenticated', 'public.menu_images', 'insert'
  )
  and not has_table_privilege(
    'authenticated', 'public.menu_images', 'update'
  )
  and not has_table_privilege(
    'authenticated', 'public.menu_images', 'delete'
  )
  and has_table_privilege('authenticated', 'public.recognition_jobs', 'select')
  and not has_table_privilege(
    'authenticated', 'public.recognition_jobs', 'insert'
  )
  and not has_table_privilege(
    'authenticated', 'public.recognition_jobs', 'update'
  )
  and not has_table_privilege(
    'authenticated', 'public.recognition_jobs', 'delete'
  ),
  'authenticated keeps SELECT but has no direct image or job DML grants'
);

select ok(
  (
    select count(*) = 1
      and bool_and(
        policyname = 'host_select_menu_image_objects'
        and cmd = 'SELECT'
        and with_check is null
      )
    from pg_catalog.pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname in (
        'host_manage_menu_image_objects',
        'host_select_menu_image_objects'
      )
  ),
  'authenticated object policy is ownership-scoped SELECT only'
);

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  '81000000-0000-4000-8000-000000000001',
  true
);

select ok(
  (
    select count(*) = 2
    from public.menu_images
    where room_id = current_setting('test.dml_room_id')::uuid
  )
  and (
    select count(*) = 1
    from public.recognition_jobs
    where room_id = current_setting('test.dml_room_id')::uuid
  ),
  'host SELECT ownership RLS remains available'
);

select is(
  (
    select count(*)
    from storage.objects
    where bucket_id = 'menu-images'
      and name = current_setting('test.dml_room_id')
        || '/83000000-0000-4000-8000-000000000003'
  ),
  1::bigint,
  'host can select its confirmed canonical object'
);

select throws_ok(
  format(
    $sql$
      insert into public.menu_images (
        id, room_id, storage_path, mime_type, byte_size, width, height, position
      ) values (
        '85000000-0000-4000-8000-000000000005',
        %L::uuid,
        %L || '/85000000-0000-4000-8000-000000000005',
        'image/webp', 750000, 1500, 1000, 2
      )
    $sql$,
    current_setting('test.dml_room_id'),
    current_setting('test.dml_room_id')
  ),
  '42501',
  'permission denied for table menu_images',
  'host cannot directly insert menu images'
);

select throws_ok(
  format(
    $sql$
      update public.menu_images
      set width = 1499
      where room_id = %L::uuid
        and id = '83000000-0000-4000-8000-000000000003'
    $sql$,
    current_setting('test.dml_room_id')
  ),
  '42501',
  'permission denied for table menu_images',
  'host cannot directly update menu images'
);

select throws_ok(
  format(
    $sql$
      insert into public.recognition_jobs (room_id, image_id)
      values (
        %L::uuid,
        '84000000-0000-4000-8000-000000000004'
      )
    $sql$,
    current_setting('test.dml_room_id')
  ),
  '42501',
  'permission denied for table recognition_jobs',
  'host cannot directly insert recognition jobs'
);

select throws_ok(
  format(
    'update public.recognition_jobs set status = ''failed'' where room_id = %L::uuid',
    current_setting('test.dml_room_id')
  ),
  '42501',
  'permission denied for table recognition_jobs',
  'host cannot directly update recognition jobs'
);

select throws_ok(
  format(
    'delete from public.recognition_jobs where room_id = %L::uuid',
    current_setting('test.dml_room_id')
  ),
  '42501',
  'permission denied for table recognition_jobs',
  'host cannot directly delete recognition jobs'
);

select throws_ok(
  format(
    $sql$
      delete from public.menu_images
      where room_id = %L::uuid
        and id = '83000000-0000-4000-8000-000000000003'
    $sql$,
    current_setting('test.dml_room_id')
  ),
  '42501',
  'permission denied for table menu_images',
  'host cannot directly delete menu images'
);

select results_eq(
  format(
    $sql$
      with updated as (
        update storage.objects
        set metadata = '{}'::jsonb
        where bucket_id = 'menu-images'
          and name = %L
        returning 1
      )
      select count(*) from updated
    $sql$,
    current_setting('test.dml_room_id')
      || '/83000000-0000-4000-8000-000000000003'
  ),
  $$ values (0::bigint) $$,
  'host cannot update a confirmed canonical object'
);

select throws_ok(
  format(
    $sql$
      delete from storage.objects
      where bucket_id = 'menu-images'
        and name = %L
    $sql$,
    current_setting('test.dml_room_id')
      || '/83000000-0000-4000-8000-000000000003'
  ),
  '42501',
  'Direct deletion from storage tables is not allowed. Use the Storage API instead.',
  'host cannot delete a confirmed canonical object'
);

select set_config(
  'request.jwt.claim.sub',
  '82000000-0000-4000-8000-000000000002',
  true
);
select ok(
  (
    select count(*) = 0
    from public.menu_images
    where room_id = current_setting('test.dml_room_id')::uuid
  )
  and (
    select count(*) = 0
    from public.recognition_jobs
    where room_id = current_setting('test.dml_room_id')::uuid
  ),
  'cross-room SELECT remains hidden by ownership RLS'
);

select is(
  (
    select count(*)
    from storage.objects
    where bucket_id = 'menu-images'
      and name = current_setting('test.dml_room_id')
        || '/83000000-0000-4000-8000-000000000003'
  ),
  0::bigint,
  'wrong host cannot select the confirmed canonical object'
);

select * from finish();
rollback;
