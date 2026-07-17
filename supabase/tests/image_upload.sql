begin;

create extension if not exists dblink with schema extensions;

select plan(13);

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
    );
  end loop;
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
    values (
      '44000000-0000-4000-8000-000000000004',
      '33000000-0000-4000-8000-000000000003',
      'D4MNPR'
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
        )
      on conflict do nothing;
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
