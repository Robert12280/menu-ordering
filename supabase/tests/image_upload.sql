begin;

create extension if not exists dblink with schema extensions;

select plan(42);

select has_function(
  'public',
  'create_menu_image_upload',
  array['uuid', 'uuid', 'uuid', 'text', 'integer', 'integer', 'integer'],
  'atomic image confirmation RPC exists'
);

select is(
  (
    select prosecdef
    from pg_proc
    where oid = 'public.create_menu_image_upload(uuid,uuid,uuid,text,integer,integer,integer)'::regprocedure
  ),
  true,
  'image confirmation RPC is security definer'
);

select ok(
  lower(pg_get_functiondef(
    'public.create_menu_image_upload(uuid,uuid,uuid,text,integer,integer,integer)'::regprocedure
  )) like '%for update%',
  'image confirmation locks the room before counting images'
);

select ok(
  has_function_privilege(
    'service_role',
    'public.create_menu_image_upload(uuid,uuid,uuid,text,integer,integer,integer)',
    'execute'
  )
  and not has_function_privilege(
    'anon',
    'public.create_menu_image_upload(uuid,uuid,uuid,text,integer,integer,integer)',
    'execute'
  )
  and not has_function_privilege(
    'authenticated',
    'public.create_menu_image_upload(uuid,uuid,uuid,text,integer,integer,integer)',
    'execute'
  ),
  'only service-role callers can execute image confirmation'
);

select has_table(
  'public',
  'menu_image_upload_reservations',
  'upload reservation table exists'
);

select ok(
  (
    select relrowsecurity
    from pg_class
    where oid = 'public.menu_image_upload_reservations'::regclass
  ),
  'upload reservations have row-level security enabled'
);

select ok(
  (
    select pg_get_expr(pg_index.indpred, pg_index.indrelid)
      like '%prepared%'
      and pg_get_expr(pg_index.indpred, pg_index.indrelid)
        like '%aborted%'
    from pg_index
    join pg_class on pg_class.oid = pg_index.indexrelid
    where pg_class.relname = 'menu_image_upload_reservations_expiry_idx'
  ),
  'reservation expiry index covers prepared and aborted cleanup states'
);

select has_function(
  'public',
  'prepare_menu_image_upload',
  array['uuid', 'uuid', 'uuid'],
  'service-only prepare RPC exists'
);

select has_function(
  'public',
  'abort_menu_image_upload',
  array['uuid', 'uuid', 'uuid'],
  'service-only abort RPC exists'
);

select ok(
  has_function_privilege(
    'service_role',
    'public.prepare_menu_image_upload(uuid,uuid,uuid)',
    'execute'
  )
  and has_function_privilege(
    'service_role',
    'public.abort_menu_image_upload(uuid,uuid,uuid)',
    'execute'
  )
  and not has_function_privilege(
    'authenticated',
    'public.prepare_menu_image_upload(uuid,uuid,uuid)',
    'execute'
  )
  and not has_function_privilege(
    'authenticated',
    'public.abort_menu_image_upload(uuid,uuid,uuid)',
    'execute'
  ),
  'only service-role callers can prepare or abort upload reservations'
);

select ok(
  not has_table_privilege(
    'authenticated',
    'public.menu_image_upload_reservations',
    'insert'
  )
  and not has_table_privilege(
    'authenticated',
    'public.menu_image_upload_reservations',
    'update'
  )
  and not has_table_privilege(
    'authenticated',
    'public.menu_image_upload_reservations',
    'delete'
  )
  and not has_table_privilege(
    'anon',
    'public.menu_image_upload_reservations',
    'insert'
  ),
  'browser roles have no upload reservation DML privileges'
);

insert into auth.users (id)
values
  ('11000000-0000-4000-8000-000000000001'),
  ('22000000-0000-4000-8000-000000000002');

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  '11000000-0000-4000-8000-000000000001',
  true
);
select set_config(
  'test.upload_room_id',
  public.create_room()::text,
  true
);

select throws_ok(
  format(
    $sql$
      select * from public.create_menu_image_upload(
        %L::uuid,
        '11000000-0000-4000-8000-000000000001'::uuid,
        '50000000-0000-4000-8000-000000000000'::uuid,
        'image/webp',
        750000,
        1500,
        1000
      )
    $sql$,
    current_setting('test.upload_room_id')
  ),
  '42501',
  'permission denied for function create_menu_image_upload',
  'authenticated hosts cannot call the privileged confirmation RPC directly'
);

reset role;
do $storage_fixtures$
declare
  image_number integer;
  fixture_image_id uuid;
begin
  for image_number in 1..8 loop
    fixture_image_id := (
      '51000000-0000-4000-8000-'
      || lpad(image_number::text, 12, '0')
    )::uuid;
    insert into storage.objects (bucket_id, name)
    values (
      'menu-images',
      current_setting('test.upload_room_id') || '/' || fixture_image_id
    ) on conflict do nothing;
  end loop;
  insert into storage.objects (bucket_id, name)
  values
    (
      'menu-images',
      current_setting('test.upload_room_id')
        || '/54000000-0000-4000-8000-000000000004'
    ),
    (
      'menu-images',
      current_setting('test.upload_room_id')
        || '/59000000-0000-4000-8000-000000000009'
    )
  on conflict do nothing;
end;
$storage_fixtures$;

set local role service_role;

select throws_ok(
  format(
    $sql$
      select * from public.create_menu_image_upload(
        %L::uuid,
        '22000000-0000-4000-8000-000000000002'::uuid,
        '53000000-0000-4000-8000-000000000003'::uuid,
        'image/webp',
        750000,
        1500,
        1000
      )
    $sql$,
    current_setting('test.upload_room_id')
  ),
  '42501',
  'room not found or not owned by host',
  'service role cannot confirm for the wrong host identity'
);

select is(
  public.prepare_menu_image_upload(
    current_setting('test.upload_room_id')::uuid,
    '11000000-0000-4000-8000-000000000001'::uuid,
    '51000000-0000-4000-8000-000000000001'::uuid
  ),
  current_setting('test.upload_room_id')
    || '/51000000-0000-4000-8000-000000000001',
  'prepare creates a canonical server-owned reservation'
);

do $prepare_fixtures$
declare
  image_number integer;
  fixture_image_id uuid;
begin
  for image_number in 2..8 loop
    fixture_image_id := (
      '51000000-0000-4000-8000-'
      || lpad(image_number::text, 12, '0')
    )::uuid;
    perform public.prepare_menu_image_upload(
      current_setting('test.upload_room_id')::uuid,
      '11000000-0000-4000-8000-000000000001'::uuid,
      fixture_image_id
    );
  end loop;
  perform public.prepare_menu_image_upload(
    current_setting('test.upload_room_id')::uuid,
    '11000000-0000-4000-8000-000000000001'::uuid,
    '50000000-0000-4000-8000-000000000000'::uuid
  );
  perform public.prepare_menu_image_upload(
    current_setting('test.upload_room_id')::uuid,
    '11000000-0000-4000-8000-000000000001'::uuid,
    '54000000-0000-4000-8000-000000000004'::uuid
  );
  perform public.prepare_menu_image_upload(
    current_setting('test.upload_room_id')::uuid,
    '11000000-0000-4000-8000-000000000001'::uuid,
    '59000000-0000-4000-8000-000000000009'::uuid
  );
end;
$prepare_fixtures$;

select throws_ok(
  format(
    $sql$
      select * from public.create_menu_image_upload(
        %L::uuid,
        '11000000-0000-4000-8000-000000000001'::uuid,
        '50000000-0000-4000-8000-000000000000'::uuid,
        'image/webp',
        750000,
        1500,
        1000
      )
    $sql$,
    current_setting('test.upload_room_id')
  ),
  'P0001',
  'uploaded_object_missing',
  'service confirmation rejects a missing canonical object'
);

select results_eq(
  format(
    $sql$
      select image_id, position, status
      from public.create_menu_image_upload(
        %L::uuid,
        '11000000-0000-4000-8000-000000000001'::uuid,
        '51000000-0000-4000-8000-000000000001'::uuid,
        'image/webp',
        750000,
        1500,
        1000
      )
    $sql$,
    current_setting('test.upload_room_id')
  ),
  $$ values (
    '51000000-0000-4000-8000-000000000001'::uuid,
    0,
    'queued'::text
  ) $$,
  'confirmation creates the first queued image at position zero'
);

reset role;
select ok(
  (
    select count(*) = 1
      and bool_and(
        menu_images.storage_path = menu_images.room_id::text
          || '/' || menu_images.id::text
      )
    from public.menu_images
    join public.recognition_jobs
      on recognition_jobs.room_id = menu_images.room_id
      and recognition_jobs.image_id = menu_images.id
    where menu_images.room_id = current_setting('test.upload_room_id')::uuid
  ),
  'image and job are created together with the canonical storage path'
);

set local role service_role;

select results_eq(
  format(
    $sql$
      select image_id, job_id, position, status
      from public.create_menu_image_upload(
        %L::uuid,
        '11000000-0000-4000-8000-000000000001'::uuid,
        '51000000-0000-4000-8000-000000000001'::uuid,
        'image/webp',
        750000,
        1500,
        1000
      )
    $sql$,
    current_setting('test.upload_room_id')
  ),
  format(
    $sql$
      select image_id, job_id, position, status
      from public.create_menu_image_upload(
        %L::uuid,
        '11000000-0000-4000-8000-000000000001'::uuid,
        '51000000-0000-4000-8000-000000000001'::uuid,
        'image/webp',
        750000,
        1500,
        1000
      )
    $sql$,
    current_setting('test.upload_room_id')
  ),
  'an exact confirmation retry returns the existing image and job'
);

reset role;
select ok(
  (
    select count(*) = 1
    from public.menu_images
    where room_id = current_setting('test.upload_room_id')::uuid
  )
  and (
    select count(*) = 1
    from public.recognition_jobs
    where room_id = current_setting('test.upload_room_id')::uuid
  ),
  'an exact retry does not create duplicate images or jobs'
);

set local role service_role;
select throws_ok(
  format(
    $sql$
      select * from public.create_menu_image_upload(
        %L::uuid,
        '11000000-0000-4000-8000-000000000001'::uuid,
        '51000000-0000-4000-8000-000000000001'::uuid,
        'image/webp',
        750000,
        1499,
        1000
      )
    $sql$,
    current_setting('test.upload_room_id')
  ),
  'P0001',
  'image_confirmation_conflict',
  'a retry with mismatched metadata returns a stable conflict'
);

select is(
  public.abort_menu_image_upload(
    current_setting('test.upload_room_id')::uuid,
    '11000000-0000-4000-8000-000000000001'::uuid,
    '51000000-0000-4000-8000-000000000001'::uuid
  ),
  false,
  'confirm-first makes abort refuse to delete the referenced object'
);

select is(
  public.abort_menu_image_upload(
    current_setting('test.upload_room_id')::uuid,
    '11000000-0000-4000-8000-000000000001'::uuid,
    '54000000-0000-4000-8000-000000000004'::uuid
  ),
  true,
  'abort atomically transitions a prepared reservation to aborted'
);

select is(
  public.abort_menu_image_upload(
    current_setting('test.upload_room_id')::uuid,
    '11000000-0000-4000-8000-000000000001'::uuid,
    '54000000-0000-4000-8000-000000000004'::uuid
  ),
  true,
  'an aborted reservation remains eligible for idempotent cleanup retry'
);

select is(
  public.abort_menu_image_upload(
    current_setting('test.upload_room_id')::uuid,
    '11000000-0000-4000-8000-000000000001'::uuid,
    '57000000-0000-4000-8000-000000000007'::uuid
  ),
  false,
  'abort refuses cleanup when no reservation exists'
);

select throws_ok(
  format(
    $sql$
      select public.abort_menu_image_upload(
        %L::uuid,
        '22000000-0000-4000-8000-000000000002'::uuid,
        '54000000-0000-4000-8000-000000000004'::uuid
      )
    $sql$,
    current_setting('test.upload_room_id')
  ),
  '42501',
  'upload reservation not owned by host',
  'abort refuses cleanup for a wrong host identity'
);

select throws_ok(
  format(
    $sql$
      select * from public.create_menu_image_upload(
        %L::uuid,
        '11000000-0000-4000-8000-000000000001'::uuid,
        '54000000-0000-4000-8000-000000000004'::uuid,
        'image/webp',
        750000,
        1500,
        1000
      )
    $sql$,
    current_setting('test.upload_room_id')
  ),
  'P0001',
  'upload_reservation_aborted',
  'abort-first makes a later confirmation fail without inserting rows'
);

reset role;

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
  'authenticated hosts retain SELECT but have no image or job DML grants'
);

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  '11000000-0000-4000-8000-000000000001',
  true
);

select ok(
  (
    select count(*) = 1
    from public.menu_images
    where room_id = current_setting('test.upload_room_id')::uuid
  )
  and (
    select count(*) = 1
    from public.recognition_jobs
    where room_id = current_setting('test.upload_room_id')::uuid
  ),
  'the host can still select owned image and job rows through RLS'
);

select set_config(
  'request.jwt.claim.sub',
  '22000000-0000-4000-8000-000000000002',
  true
);

select ok(
  (
    select count(*) = 0
    from public.menu_images
    where room_id = current_setting('test.upload_room_id')::uuid
  )
  and (
    select count(*) = 0
    from public.recognition_jobs
    where room_id = current_setting('test.upload_room_id')::uuid
  ),
  'another authenticated user cannot select the host image or job rows'
);

select set_config(
  'request.jwt.claim.sub',
  '11000000-0000-4000-8000-000000000001',
  true
);

select throws_ok(
  format(
    $sql$
      insert into public.menu_images (
        id, room_id, storage_path, mime_type, byte_size, width, height, position
      ) values (
        '55000000-0000-4000-8000-000000000005'::uuid,
        %L::uuid,
        %L || '/55000000-0000-4000-8000-000000000005',
        'image/webp', 750000, 1500, 1000, 9
      )
    $sql$,
    current_setting('test.upload_room_id'),
    current_setting('test.upload_room_id')
  ),
  '42501',
  'permission denied for table menu_images',
  'authenticated hosts cannot directly insert menu images'
);

select throws_ok(
  format(
    'update public.menu_images set width = 1499 where room_id = %L::uuid',
    current_setting('test.upload_room_id')
  ),
  '42501',
  'permission denied for table menu_images',
  'authenticated hosts cannot directly update menu images'
);

select throws_ok(
  format(
    'delete from public.menu_images where room_id = %L::uuid',
    current_setting('test.upload_room_id')
  ),
  '42501',
  'permission denied for table menu_images',
  'authenticated hosts cannot directly delete menu images'
);

select throws_ok(
  format(
    $sql$
      insert into public.recognition_jobs (room_id, image_id)
      values (
        %L::uuid,
        '51000000-0000-4000-8000-000000000001'::uuid
      )
    $sql$,
    current_setting('test.upload_room_id')
  ),
  '42501',
  'permission denied for table recognition_jobs',
  'authenticated hosts cannot directly insert recognition jobs'
);

select throws_ok(
  format(
    'update public.recognition_jobs set status = ''failed'' where room_id = %L::uuid',
    current_setting('test.upload_room_id')
  ),
  '42501',
  'permission denied for table recognition_jobs',
  'authenticated hosts cannot directly update recognition jobs'
);

select throws_ok(
  format(
    'delete from public.recognition_jobs where room_id = %L::uuid',
    current_setting('test.upload_room_id')
  ),
  '42501',
  'permission denied for table recognition_jobs',
  'authenticated hosts cannot directly delete recognition jobs'
);

select throws_ok(
  format(
    $sql$
      insert into public.menu_image_upload_reservations (
        image_id, room_id, host_user_id, storage_path
      ) values (
        '56000000-0000-4000-8000-000000000006'::uuid,
        %L::uuid,
        '11000000-0000-4000-8000-000000000001'::uuid,
        %L || '/56000000-0000-4000-8000-000000000006'
      )
    $sql$,
    current_setting('test.upload_room_id'),
    current_setting('test.upload_room_id')
  ),
  '42501',
  'permission denied for table menu_image_upload_reservations',
  'authenticated hosts cannot directly create upload reservations'
);

reset role;
set local role service_role;

select throws_ok(
  format(
    $sql$
      select * from public.create_menu_image_upload(
        %L::uuid,
        '11000000-0000-4000-8000-000000000001'::uuid,
        '52000000-0000-4000-8000-000000000002'::uuid,
        'image/jpeg',
        750000,
        1500,
        1000
      )
    $sql$,
    current_setting('test.upload_room_id')
  ),
  '22023',
  'invalid normalized image metadata',
  'the RPC independently rejects non-WebP metadata'
);

do $fill_room$
declare
  image_number integer;
  next_image_id uuid;
begin
  for image_number in 2..8 loop
    next_image_id := (
      '51000000-0000-4000-8000-'
      || lpad(image_number::text, 12, '0')
    )::uuid;
    perform public.create_menu_image_upload(
      current_setting('test.upload_room_id')::uuid,
      '11000000-0000-4000-8000-000000000001'::uuid,
      next_image_id,
      'image/webp',
      750000,
      1500,
      1000
    );
  end loop;
end;
$fill_room$;

select throws_ok(
  format(
    $sql$
      select * from public.create_menu_image_upload(
        %L::uuid,
        '11000000-0000-4000-8000-000000000001'::uuid,
        '59000000-0000-4000-8000-000000000009'::uuid,
        'image/webp',
        750000,
        1500,
        1000
      )
    $sql$,
    current_setting('test.upload_room_id')
  ),
  'P0001',
  'room_image_limit',
  'a ninth confirmation is rejected atomically'
);

reset role;
select ok(
  (
    select count(*) = 8
    from public.menu_images
    where room_id = current_setting('test.upload_room_id')::uuid
  )
  and (
    select count(*) = 8
    from public.recognition_jobs
    where room_id = current_setting('test.upload_room_id')::uuid
  ),
  'the room limit leaves exactly eight images and eight jobs'
);

set local role service_role;
select results_eq(
  format(
    $sql$
      select image_id, job_id, position, status
      from public.create_menu_image_upload(
        %L::uuid,
        '11000000-0000-4000-8000-000000000001'::uuid,
        '51000000-0000-4000-8000-000000000001'::uuid,
        'image/webp',
        750000,
        1500,
        1000
      )
    $sql$,
    current_setting('test.upload_room_id')
  ),
  format(
    $sql$
      select image_id, job_id, position, status
      from public.create_menu_image_upload(
        %L::uuid,
        '11000000-0000-4000-8000-000000000001'::uuid,
        '51000000-0000-4000-8000-000000000001'::uuid,
        'image/webp',
        750000,
        1500,
        1000
      )
    $sql$,
    current_setting('test.upload_room_id')
  ),
  'an existing image retry succeeds even when the room is already full'
);

reset role;

select extensions.dblink_connect(
  'upload_a',
  format(
    'host=%s port=%s dbname=%I user=postgres password=postgres',
    inet_server_addr(),
    inet_server_port(),
    current_database()
  )
);
select extensions.dblink_connect(
  'upload_b',
  format(
    'host=%s port=%s dbname=%I user=postgres password=postgres',
    inet_server_addr(),
    inet_server_port(),
    current_database()
  )
);
select extensions.dblink_connect(
  'upload_check',
  format(
    'host=%s port=%s dbname=%I user=postgres password=postgres',
    inet_server_addr(),
    inet_server_port(),
    current_database()
  )
);

select extensions.dblink_exec(
  'upload_check',
  $$
    delete from auth.users
    where id = '33000000-0000-4000-8000-000000000003';
    insert into auth.users (id)
    values ('33000000-0000-4000-8000-000000000003');
    insert into public.rooms (id, host_user_id, code)
    values
      (
        '44000000-0000-4000-8000-000000000004',
        '33000000-0000-4000-8000-000000000003',
        'D4MNPR'
      ),
      (
        '45000000-0000-4000-8000-000000000005',
        '33000000-0000-4000-8000-000000000003',
        'D4JDEM'
      );
    do $remote_fixture$
    declare
      image_number integer;
      fixture_image_id uuid;
    begin
      for image_number in 1..7 loop
        fixture_image_id := (
          '61000000-0000-4000-8000-'
          || lpad(image_number::text, 12, '0')
        )::uuid;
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
          fixture_image_id,
          '44000000-0000-4000-8000-000000000004',
          '44000000-0000-4000-8000-000000000004/' || fixture_image_id,
          'image/webp',
          750000,
          1500,
          1000,
          image_number - 1
        );
        insert into public.recognition_jobs (room_id, image_id)
        values (
          '44000000-0000-4000-8000-000000000004',
          fixture_image_id
        );
      end loop;
      insert into storage.objects (bucket_id, name)
      values
        (
          'menu-images',
          '44000000-0000-4000-8000-000000000004/'
            || '71000000-0000-4000-8000-000000000008'
        ),
        (
          'menu-images',
          '44000000-0000-4000-8000-000000000004/'
            || '72000000-0000-4000-8000-000000000009'
        ),
        (
          'menu-images',
          '45000000-0000-4000-8000-000000000005/'
            || '73000000-0000-4000-8000-000000000010'
        )
      on conflict do nothing;
      insert into public.menu_image_upload_reservations (
        image_id,
        room_id,
        host_user_id,
        storage_path
      )
      values
        (
          '71000000-0000-4000-8000-000000000008',
          '44000000-0000-4000-8000-000000000004',
          '33000000-0000-4000-8000-000000000003',
          '44000000-0000-4000-8000-000000000004/'
            || '71000000-0000-4000-8000-000000000008'
        ),
        (
          '72000000-0000-4000-8000-000000000009',
          '44000000-0000-4000-8000-000000000004',
          '33000000-0000-4000-8000-000000000003',
          '44000000-0000-4000-8000-000000000004/'
            || '72000000-0000-4000-8000-000000000009'
        ),
        (
          '73000000-0000-4000-8000-000000000010',
          '45000000-0000-4000-8000-000000000005',
          '33000000-0000-4000-8000-000000000003',
          '45000000-0000-4000-8000-000000000005/'
            || '73000000-0000-4000-8000-000000000010'
        );
    end;
    $remote_fixture$;
  $$
);

select extensions.dblink_exec('upload_a', 'set role service_role');
select extensions.dblink_exec('upload_b', 'set role service_role');

create function pg_temp.concurrent_confirmations_leave_eight()
returns boolean
language plpgsql
as $concurrency$
declare
  first_succeeded boolean := true;
  second_succeeded boolean := true;
  remote_image_count bigint;
  remote_job_count bigint;
begin
  perform extensions.dblink_send_query(
    'upload_a',
    $remote$
      do $first$
      begin
        perform public.create_menu_image_upload(
          '44000000-0000-4000-8000-000000000004',
          '33000000-0000-4000-8000-000000000003',
          '71000000-0000-4000-8000-000000000008',
          'image/webp',
          750000,
          1500,
          1000
        );
        perform pg_sleep(0.5);
      end;
      $first$;
    $remote$
  );
  perform pg_sleep(0.05);
  perform extensions.dblink_send_query(
    'upload_b',
    $remote$
      do $second$
      begin
        perform public.create_menu_image_upload(
          '44000000-0000-4000-8000-000000000004',
          '33000000-0000-4000-8000-000000000003',
          '72000000-0000-4000-8000-000000000009',
          'image/webp',
          750000,
          1500,
          1000
        );
      end;
      $second$;
    $remote$
  );

  begin
    perform result
    from extensions.dblink_get_result('upload_a') as response(result text);
  exception when others then
    first_succeeded := false;
  end;

  begin
    perform result
    from extensions.dblink_get_result('upload_b') as response(result text);
  exception when others then
    second_succeeded := false;
  end;

  select image_count, job_count
  into remote_image_count, remote_job_count
  from extensions.dblink(
    'upload_check',
    $query$
      select
        (select count(*) from public.menu_images
          where room_id = '44000000-0000-4000-8000-000000000004'),
        (select count(*) from public.recognition_jobs
          where room_id = '44000000-0000-4000-8000-000000000004')
    $query$
  ) as counts(image_count bigint, job_count bigint);

  return first_succeeded
    and not second_succeeded
    and remote_image_count = 8
    and remote_job_count = 8;
end;
$concurrency$;

select ok(
  pg_temp.concurrent_confirmations_leave_eight(),
  'two concurrent confirmations from seven images allow exactly one insert'
);

select extensions.dblink_connect(
  'upload_same_a',
  format(
    'host=%s port=%s dbname=%I user=postgres password=postgres',
    inet_server_addr(),
    inet_server_port(),
    current_database()
  )
);
select extensions.dblink_connect(
  'upload_same_b',
  format(
    'host=%s port=%s dbname=%I user=postgres password=postgres',
    inet_server_addr(),
    inet_server_port(),
    current_database()
  )
);
select extensions.dblink_exec('upload_same_a', 'set role service_role');
select extensions.dblink_exec('upload_same_b', 'set role service_role');

create function pg_temp.concurrent_same_id_returns_existing()
returns boolean
language plpgsql
as $concurrency$
declare
  first_succeeded boolean := true;
  second_succeeded boolean := true;
  first_result text;
  second_result text;
  remote_image_count bigint;
  remote_job_count bigint;
  remote_confirmed boolean;
begin
  perform extensions.dblink_send_query(
    'upload_same_a',
    $remote$
      with confirmation as materialized (
        select *
        from public.create_menu_image_upload(
          '45000000-0000-4000-8000-000000000005',
          '33000000-0000-4000-8000-000000000003',
          '73000000-0000-4000-8000-000000000010',
          'image/webp',
          750000,
          1500,
          1000
        )
      ), delayed as materialized (
        select pg_sleep(0.5)
      )
      select
        confirmation.image_id::text || '|'
          || confirmation.job_id::text || '|'
          || confirmation.position::text || '|'
          || confirmation.status
      from confirmation
      cross join delayed
    $remote$
  );
  perform pg_sleep(0.05);
  perform extensions.dblink_send_query(
    'upload_same_b',
    $remote$
      select
        confirmation.image_id::text || '|'
          || confirmation.job_id::text || '|'
          || confirmation.position::text || '|'
          || confirmation.status
      from public.create_menu_image_upload(
        '45000000-0000-4000-8000-000000000005',
        '33000000-0000-4000-8000-000000000003',
        '73000000-0000-4000-8000-000000000010',
        'image/webp',
        750000,
        1500,
        1000
      ) as confirmation
    $remote$
  );

  begin
    select result
    into first_result
    from extensions.dblink_get_result('upload_same_a') as response(result text);
  exception when others then
    first_succeeded := false;
  end;

  begin
    select result
    into second_result
    from extensions.dblink_get_result('upload_same_b') as response(result text);
  exception when others then
    second_succeeded := false;
  end;

  select image_count, job_count, is_confirmed
  into remote_image_count, remote_job_count, remote_confirmed
  from extensions.dblink(
    'upload_check',
    $query$
      select
        (select count(*) from public.menu_images
          where room_id = '45000000-0000-4000-8000-000000000005'),
        (select count(*) from public.recognition_jobs
          where room_id = '45000000-0000-4000-8000-000000000005'),
        (select state = 'confirmed'
          from public.menu_image_upload_reservations
          where image_id = '73000000-0000-4000-8000-000000000010')
    $query$
  ) as counts(image_count bigint, job_count bigint, is_confirmed boolean);

  return first_succeeded
    and second_succeeded
    and first_result = second_result
    and remote_image_count = 1
    and remote_job_count = 1
    and remote_confirmed;
end;
$concurrency$;

select ok(
  pg_temp.concurrent_same_id_returns_existing(),
  'two concurrent confirmations for one image return one identical result'
);

select extensions.dblink_disconnect('upload_same_a');
select extensions.dblink_disconnect('upload_same_b');

select extensions.dblink_disconnect('upload_a');
select extensions.dblink_disconnect('upload_b');
select extensions.dblink_exec(
  'upload_check',
  $$ delete from auth.users
     where id = '33000000-0000-4000-8000-000000000003' $$
);
select extensions.dblink_disconnect('upload_check');

select * from finish();
rollback;
