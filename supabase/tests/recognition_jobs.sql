begin;

select plan(31);

select has_function(
  'public',
  'claim_recognition_job',
  array['uuid'],
  'conditional recognition-job claim exists'
);
select has_function(
  'public',
  'complete_recognition_job',
  array['uuid', 'uuid', 'jsonb', 'jsonb'],
  'token-guarded completion exists'
);
select has_function(
  'public',
  'fail_recognition_job',
  array['uuid', 'uuid', 'boolean', 'text', 'jsonb'],
  'token-guarded failure transition exists'
);
select has_function(
  'public',
  'list_recognition_pages',
  array['uuid'],
  'service-only page result reader exists'
);
select has_function(
  'public',
  'read_recognition_queue',
  array[]::text[],
  'fixed queue reader exists'
);
select has_function(
  'public',
  'delete_recognition_queue_message',
  array['bigint'],
  'fixed queue delete exists'
);

select ok(
  has_function_privilege(
    'service_role', 'public.claim_recognition_job(uuid)', 'execute'
  )
  and not has_function_privilege(
    'authenticated', 'public.claim_recognition_job(uuid)', 'execute'
  )
  and not has_function_privilege(
    'anon', 'public.claim_recognition_job(uuid)', 'execute'
  ),
  'only service role can claim recognition jobs'
);

select ok(
  has_function_privilege(
    'service_role', 'public.read_recognition_queue()', 'execute'
  )
  and has_function_privilege(
    'service_role',
    'public.delete_recognition_queue_message(bigint)',
    'execute'
  )
  and not has_function_privilege(
    'authenticated', 'public.read_recognition_queue()', 'execute'
  )
  and not has_function_privilege(
    'anon', 'public.read_recognition_queue()', 'execute'
  ),
  'queue wrappers are not exposed to browser roles'
);

select ok(
  not has_schema_privilege('authenticated', 'pgmq', 'usage')
  and not has_schema_privilege('anon', 'pgmq', 'usage'),
  'queue schema remains unavailable to browser roles'
);

select ok(
  exists (
    select 1
    from cron.job
    where jobname = 'recognize-menu-pages-every-minute'
      and schedule = '* * * * *'
  ),
  'recovery Cron invokes recognition every minute'
);

select ok(
  lower(pg_get_functiondef(
    'public.create_menu_image_upload(uuid,uuid,uuid,text,integer,integer,integer)'::regprocedure
  )) like '%pgmq.send%menu-recognition%',
  'image confirmation durably enqueues in its database transaction'
);

insert into auth.users (id)
values ('71000000-0000-4000-8000-000000000001');

insert into public.rooms (id, host_user_id, code)
values (
  '72000000-0000-4000-8000-000000000002',
  '71000000-0000-4000-8000-000000000001',
  'ABC234'
);

insert into public.menu_image_upload_reservations (
  image_id, room_id, host_user_id, storage_path
)
values (
  '73000000-0000-4000-8000-000000000003',
  '72000000-0000-4000-8000-000000000002',
  '71000000-0000-4000-8000-000000000001',
  '72000000-0000-4000-8000-000000000002/73000000-0000-4000-8000-000000000003'
);

insert into storage.objects (bucket_id, name)
values (
  'menu-images',
  '72000000-0000-4000-8000-000000000002/73000000-0000-4000-8000-000000000003'
);

create temp table confirmed_upload as
select *
from public.create_menu_image_upload(
  '72000000-0000-4000-8000-000000000002',
  '71000000-0000-4000-8000-000000000001',
  '73000000-0000-4000-8000-000000000003',
  'image/webp',
  750000,
  1500,
  1000
);

select is(
  (
    select count(*)
    from pgmq."q_menu-recognition"
    where message->>'jobId' = (select job_id::text from confirmed_upload)
  ),
  1::bigint,
  'confirmation creates one durable queue message for its job'
);

create function pg_temp.enqueue_rolls_back_with_confirmation()
returns boolean
language plpgsql
as $$
declare
  rolled_back_job_id uuid;
begin
  begin
    insert into public.menu_image_upload_reservations (
      image_id, room_id, host_user_id, storage_path
    )
    values (
      '74000000-0000-4000-8000-000000000004',
      '72000000-0000-4000-8000-000000000002',
      '71000000-0000-4000-8000-000000000001',
      '72000000-0000-4000-8000-000000000002/74000000-0000-4000-8000-000000000004'
    );
    insert into storage.objects (bucket_id, name)
    values (
      'menu-images',
      '72000000-0000-4000-8000-000000000002/74000000-0000-4000-8000-000000000004'
    );

    select job_id into rolled_back_job_id
    from public.create_menu_image_upload(
      '72000000-0000-4000-8000-000000000002',
      '71000000-0000-4000-8000-000000000001',
      '74000000-0000-4000-8000-000000000004',
      'image/webp',
      750000,
      1500,
      1000
    );
    raise exception 'force rollback';
  exception when raise_exception then
    null;
  end;

  return not exists (
    select 1 from public.menu_images
    where id = '74000000-0000-4000-8000-000000000004'
  )
  and not exists (
    select 1 from public.recognition_jobs
    where id = rolled_back_job_id
  )
  and not exists (
    select 1 from pgmq."q_menu-recognition"
    where message->>'jobId' = rolled_back_job_id::text
  );
end;
$$;

select ok(
  pg_temp.enqueue_rolls_back_with_confirmation(),
  'job, image, and queue message roll back together'
);

create temp table first_claim as
select *
from public.claim_recognition_job((select job_id from confirmed_upload));

select is(
  (select outcome from first_claim),
  'claimed',
  'queued job is claimed conditionally'
);

select ok(
  (select processing_token is not null from first_claim),
  'claim assigns a unique processing token'
);

select ok(
  (
    select lease_expires_at between
      statement_timestamp() + interval '4 minutes 59 seconds'
      and statement_timestamp() + interval '5 minutes 1 second'
    from public.recognition_jobs
    where id = (select job_id from confirmed_upload)
  ),
  'claim grants a five-minute lease'
);

select is(
  (
    select outcome
    from public.claim_recognition_job((select job_id from confirmed_upload))
  ),
  'busy',
  'an active lease cannot be claimed by a duplicate delivery'
);

update public.recognition_jobs
set lease_expires_at = now() - interval '1 second'
where id = (select job_id from confirmed_upload);

create temp table reclaimed as
select *
from public.claim_recognition_job((select job_id from confirmed_upload));

select is(
  (select outcome from reclaimed),
  'claimed',
  'expired processing work is reclaimable'
);

select isnt(
  (select processing_token from reclaimed),
  (select processing_token from first_claim),
  'reclaim assigns a different processing token'
);

select is(
  public.complete_recognition_job(
    (select job_id from confirmed_upload),
    (select processing_token from first_claim),
    '{"schemaVersion":1,"categories":[],"warnings":[]}'::jsonb,
    '{"schemaVersion":1,"categories":[],"warnings":[]}'::jsonb
  ),
  false,
  'an expired token cannot finalize reclaimed work'
);

select is(
  public.fail_recognition_job(
    (select job_id from confirmed_upload),
    (select processing_token from reclaimed),
    true,
    'provider_unavailable',
    null
  ),
  'retryable',
  'first retryable provider failure returns to queued'
);

select ok(
  (
    select status = 'queued' and attempt_count = 1
    from public.recognition_jobs
    where id = (select job_id from confirmed_upload)
  ),
  'retryable failure increments attempts without becoming terminal'
);

create temp table second_claim as
select * from public.claim_recognition_job((select job_id from confirmed_upload));
select is(
  public.fail_recognition_job(
    (select job_id from confirmed_upload),
    (select processing_token from second_claim),
    true,
    'timeout',
    null
  ),
  'retryable',
  'second retryable provider failure remains queued'
);

create temp table third_claim as
select * from public.claim_recognition_job((select job_id from confirmed_upload));
select is(
  public.fail_recognition_job(
    (select job_id from confirmed_upload),
    (select processing_token from third_claim),
    true,
    'timeout',
    '{"schemaVersion":1,"categories":[],"warnings":[]}'::jsonb
  ),
  'failed',
  'third retryable provider failure becomes terminal'
);

select ok(
  (
    select status = 'failed' and attempt_count = 3
    from public.recognition_jobs
    where id = (select job_id from confirmed_upload)
  ),
  'terminal retry count is persisted'
);

select is(
  (
    select outcome
    from public.claim_recognition_job((select job_id from confirmed_upload))
  ),
  'skipped',
  'terminal duplicate delivery is skipped'
);

insert into public.rooms (id, host_user_id, code)
values (
  '75000000-0000-4000-8000-000000000005',
  '71000000-0000-4000-8000-000000000001',
  'DEF567'
);
insert into public.menu_images (
  id, room_id, storage_path, mime_type, byte_size, width, height, position
)
values (
  '76000000-0000-4000-8000-000000000006',
  '75000000-0000-4000-8000-000000000005',
  '75000000-0000-4000-8000-000000000005/76000000-0000-4000-8000-000000000006',
  'image/webp', 1000, 100, 100, 0
);
insert into public.recognition_jobs (id, room_id, image_id)
values (
  '77000000-0000-4000-8000-000000000007',
  '75000000-0000-4000-8000-000000000005',
  '76000000-0000-4000-8000-000000000006'
);

create temp table completion_claim as
select *
from public.claim_recognition_job(
  '77000000-0000-4000-8000-000000000007'
);

select is(
  public.complete_recognition_job(
    '77000000-0000-4000-8000-000000000007',
    (select processing_token from completion_claim),
    '{"schemaVersion":1,"categories":[{"name":"飲料","items":[{"name":"紅茶","description":null,"basePriceTwd":40,"optionGroups":[]}]}],"warnings":[]}'::jsonb,
    '{"schemaVersion":1,"categories":[{"name":"飲料","items":[{"name":"紅茶","description":null,"basePriceTwd":40,"optionGroups":[]}]}],"warnings":[]}'::jsonb
  ),
  true,
  'the current token completes the job'
);

select ok(
  (
    select status = 'completed' and raw_result is not null
    from public.recognition_jobs
    where id = '77000000-0000-4000-8000-000000000007'
  ),
  'completion stores the raw model result'
);

select ok(
  exists (
    select 1
    from public.menu_items
    where room_id = '75000000-0000-4000-8000-000000000005'
      and name = '紅茶'
      and base_price_twd = 40
  ),
  'completion stores the normalized relational draft'
);

select is(
  (
    select status = 'reviewing'
    from public.rooms
    where id = '75000000-0000-4000-8000-000000000005'
  ),
  true,
  'the all-terminal room transitions to reviewing in the same transaction'
);

insert into public.rooms (id, host_user_id, code)
values (
  '78000000-0000-4000-8000-000000000008',
  '71000000-0000-4000-8000-000000000001',
  'GHJ678'
);
insert into public.menu_images (
  id, room_id, storage_path, mime_type, byte_size, width, height, position
)
values (
  '79000000-0000-4000-8000-000000000009',
  '78000000-0000-4000-8000-000000000008',
  '78000000-0000-4000-8000-000000000008/79000000-0000-4000-8000-000000000009',
  'image/webp', 1000, 100, 100, 0
);
insert into public.recognition_jobs (id, room_id, image_id)
values (
  '70000000-0000-4000-8000-000000000010',
  '78000000-0000-4000-8000-000000000008',
  '79000000-0000-4000-8000-000000000009'
);
create temp table terminal_claim as
select *
from public.claim_recognition_job(
  '70000000-0000-4000-8000-000000000010'
);

select is(
  public.fail_recognition_job(
    '70000000-0000-4000-8000-000000000010',
    (select processing_token from terminal_claim),
    false,
    'refusal',
    '{"schemaVersion":1,"categories":[],"warnings":[]}'::jsonb
  ),
  'failed',
  'explicitly terminal provider errors fail immediately'
);

select * from finish();
rollback;
