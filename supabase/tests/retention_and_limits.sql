begin;

select plan(36);

select has_function(
  'public',
  'claim_expired_rooms',
  array['integer', 'timestamp with time zone'],
  'expired-room claim RPC exists with a controllable clock'
);
select has_function(
  'public',
  'finalize_expired_room',
  array['uuid', 'uuid'],
  'expired-room finalize RPC exists'
);
select has_table(
  'public',
  'rate_limit_buckets',
  'rate limit buckets table exists'
);
select has_function(
  'public',
  'consume_rate_limit',
  array['text', 'text', 'integer', 'integer', 'timestamp with time zone'],
  'generic rate-limit consume RPC exists with a controllable clock'
);
select has_function(
  'public',
  'create_room_with_rate_limit',
  array['text', 'text', 'timestamp with time zone'],
  'room creation limit wrapper exists with a controllable clock'
);
select has_function(
  'public',
  'consume_join_failure_rate_limit',
  array['text', 'text', 'timestamp with time zone'],
  'join failure rate-limit wrapper exists with a controllable clock'
);
select ok(
  has_function_privilege(
    'service_role',
    'public.consume_rate_limit(text,text,integer,integer,timestamp with time zone)',
    'execute'
  )
  and not has_function_privilege(
    'authenticated',
    'public.consume_rate_limit(text,text,integer,integer,timestamp with time zone)',
    'execute'
  )
  and not has_function_privilege(
    'anon',
    'public.consume_rate_limit(text,text,integer,integer,timestamp with time zone)',
    'execute'
  ),
  'only the service role may execute the generic rate-limit consume RPC'
);
select ok(
  has_function_privilege(
    'authenticated',
    'public.create_room_with_rate_limit(text,text,timestamp with time zone)',
    'execute'
  )
  and not has_function_privilege(
    'anon',
    'public.create_room_with_rate_limit(text,text,timestamp with time zone)',
    'execute'
  ),
  'authenticated callers may execute the room creation limit wrapper'
);
select ok(
  has_function_privilege(
    'service_role',
    'public.consume_join_failure_rate_limit(text,text,timestamp with time zone)',
    'execute'
  )
  and not has_function_privilege(
    'authenticated',
    'public.consume_join_failure_rate_limit(text,text,timestamp with time zone)',
    'execute'
  )
  and not has_function_privilege(
    'anon',
    'public.consume_join_failure_rate_limit(text,text,timestamp with time zone)',
    'execute'
  ),
  'only the service role may execute the join failure rate-limit wrapper'
);
select ok(
  not has_table_privilege('authenticated', 'public.rate_limit_buckets', 'select')
  and not has_table_privilege('authenticated', 'public.rate_limit_buckets', 'insert')
  and not has_table_privilege('authenticated', 'public.rate_limit_buckets', 'update')
  and not has_table_privilege('authenticated', 'public.rate_limit_buckets', 'delete')
  and not has_table_privilege('service_role', 'public.rate_limit_buckets', 'select')
  and not has_table_privilege('service_role', 'public.rate_limit_buckets', 'insert')
  and not has_table_privilege('service_role', 'public.rate_limit_buckets', 'update')
  and not has_table_privilege('service_role', 'public.rate_limit_buckets', 'delete'),
  'API roles cannot directly access rate-limit buckets'
);

insert into auth.users (id)
values
  ('81000000-0000-4000-8000-000000000001'),
  ('82000000-0000-4000-8000-000000000002'),
  ('83000000-0000-4000-8000-000000000003'),
  ('84000000-0000-4000-8000-000000000004'),
  ('85000000-0000-4000-8000-000000000005'),
  ('86000000-0000-4000-8000-000000000006'),
  ('87000000-0000-4000-8000-000000000007'),
  ('88000000-0000-4000-8000-000000000008'),
  ('89000000-0000-4000-8000-000000000009'),
  ('8a000000-0000-4000-8000-000000000010');

insert into public.rooms (
  id, host_user_id, code, status, locked_at, last_activity_at, expires_at
)
values
  (
    '81111111-1111-4111-8111-111111111111',
    '81000000-0000-4000-8000-000000000001',
    'EXPAA2',
    'locked',
    '2026-07-20T12:00:00Z',
    '2026-07-20T12:00:00Z',
    '2026-07-27T00:00:00Z'
  ),
  (
    '82222222-2222-4222-8222-222222222222',
    '82000000-0000-4000-8000-000000000002',
    'EXPBB3',
    'draft',
    null,
    '2026-07-20T12:00:00Z',
    '2026-07-27T00:00:00Z'
  ),
  (
    '83333333-3333-4333-8333-333333333333',
    '83000000-0000-4000-8000-000000000003',
    'EXPCC4',
    'reviewing',
    null,
    '2026-07-20T12:00:00Z',
    '2026-07-27T00:00:00Z'
  ),
  (
    '84444444-4444-4444-8444-444444444444',
    '84000000-0000-4000-8000-000000000004',
    'EXPDD5',
    'open',
    null,
    '2026-07-20T12:00:00Z',
    '2026-07-27T00:00:00Z'
  ),
  (
    '85555555-5555-4555-8555-555555555555',
    '85000000-0000-4000-8000-000000000005',
    'EXPEE6',
    'open',
    null,
    '2026-07-20T12:00:01Z',
    '2026-07-27T00:00:00Z'
  ),
  (
    '86666666-6666-4666-8666-666666666666',
    '86000000-0000-4000-8000-000000000006',
    'EXPFF7',
    'open',
    null,
    '2026-07-20T12:00:50Z',
    '2026-07-27T00:00:00Z'
  ),
  (
    '87777777-7777-4777-8777-777777777777',
    '87000000-0000-4000-8000-000000000007',
    'EXPGG8',
    'open',
    null,
    '2026-07-20T12:00:30Z',
    '2026-07-27T00:00:00Z'
  ),
  (
    '88888888-8888-4888-8888-888888888888',
    '88000000-0000-4000-8000-000000000008',
    'EXPHH9',
    'open',
    null,
    '2026-07-20T12:00:40Z',
    '2026-07-27T00:00:00Z'
  ),
  (
    '89999999-9999-4999-8999-999999999990',
    '89000000-0000-4000-8000-000000000009',
    'EXPJK2',
    'open',
    null,
    '2026-07-20T12:05:00Z',
    '2026-07-27T00:00:00Z'
  );

insert into public.participants (
  id, room_id, user_id, nickname, nickname_key, role
)
values
  (
    '89111111-1111-4111-8111-111111111111',
    '88888888-8888-4888-8888-888888888888',
    '88000000-0000-4000-8000-000000000008',
    'Host',
    'host',
    'host'
  ),
  (
    '89222222-2222-4222-8222-222222222222',
    '88888888-8888-4888-8888-888888888888',
    '81000000-0000-4000-8000-000000000001',
    'Guest',
    'guest',
    'guest'
  );

insert into public.categories (id, room_id, name, position)
values (
  '89333333-3333-4333-8333-333333333333',
  '88888888-8888-4888-8888-888888888888',
  'Cleanup',
  0
);

insert into public.menu_items (
  id, room_id, category_id, name, base_price_twd, position
)
values (
  '89444444-4444-4444-8444-444444444444',
  '88888888-8888-4888-8888-888888888888',
  '89333333-3333-4333-8333-333333333333',
  'Cascade Item',
  90,
  0
);

insert into public.menu_images (
  id, room_id, storage_path, mime_type, byte_size, width, height, position
)
values (
  '89555555-5555-4555-8555-555555555555',
  '88888888-8888-4888-8888-888888888888',
  '88888888-8888-4888-8888-888888888888/89555555-5555-4555-8555-555555555555',
  'image/webp',
  1000,
  100,
  100,
  0
);

insert into public.recognition_jobs (id, room_id, image_id)
values (
  '89666666-6666-4666-8666-666666666666',
  '88888888-8888-4888-8888-888888888888',
  '89555555-5555-4555-8555-555555555555'
);

insert into public.order_lines (
  id, room_id, participant_id, item_id, option_signature, quantity, unit_price_twd
)
values (
  '89777777-7777-4777-8777-777777777777',
  '88888888-8888-4888-8888-888888888888',
  '89222222-2222-4222-8222-222222222222',
  '89444444-4444-4444-8444-444444444444',
  repeat('0', 64),
  1,
  90
);

insert into public.order_mutations (
  participant_id, mutation_id, room_id, kind, request_hash, result
)
values (
  '89222222-2222-4222-8222-222222222222',
  '89888888-8888-4888-8888-888888888888',
  '88888888-8888-4888-8888-888888888888',
  'upsert',
  repeat('a', 64),
  '{"outcome":"upserted"}'::jsonb
);

insert into public.room_notices (
  id, room_id, notice_type, affected_participant_id, payload
)
values (
  '89999999-9999-4999-8999-999999999999',
  '88888888-8888-4888-8888-888888888888',
  'order_cancelled',
  '89222222-2222-4222-8222-222222222222',
  '{"source":"retention"}'::jsonb
);

commit;
begin;

select ok(
  (
    select provolatile = 's'
    from pg_proc
    where oid = 'private.compute_room_expiry(public.room_status,timestamptz,timestamptz)'::regprocedure
  ),
  'compute_room_expiry is stable because its fallback may consult current time'
);

select ok(
  lower(pg_get_functiondef(
    'public.claim_expired_rooms(integer,timestamp with time zone)'::regprocedure
  )) like '%for update skip locked%',
  'claim_expired_rooms uses skip locked coordination'
);

create temp table fixed_window_first as
select *
from public.consume_rate_limit(
  'join-failure:ip',
  'join-ip-key',
  2,
  600,
  '2026-07-23T12:09:59Z'::timestamptz
);

select ok(
  (select allowed from fixed_window_first)
  and (select count = 1 from fixed_window_first)
  and (select remaining = 1 from fixed_window_first)
  and (select retry_after_seconds = 0 from fixed_window_first)
  and (
    select window_start = '2026-07-23T12:00:00Z'::timestamptz
    from fixed_window_first
  ),
  'first consume uses the exact fixed-window boundary'
);

create temp table fixed_window_second as
select *
from public.consume_rate_limit(
  'join-failure:ip',
  'join-ip-key',
  2,
  600,
  '2026-07-23T12:09:59.999Z'::timestamptz
);

select ok(
  (select allowed from fixed_window_second)
  and (select count = 2 from fixed_window_second)
  and (select remaining = 0 from fixed_window_second),
  'the exact threshold is still allowed inside the same window'
);

create temp table fixed_window_third as
select *
from public.consume_rate_limit(
  'join-failure:ip',
  'join-ip-key',
  2,
  600,
  '2026-07-23T12:09:59.999Z'::timestamptz
);

select ok(
  not (select allowed from fixed_window_third)
  and (select count = 2 from fixed_window_third)
  and (select remaining = 0 from fixed_window_third)
  and (select retry_after_seconds = 1 from fixed_window_third),
  'an over-limit consume reports one second of Retry-After at the window edge'
);

create temp table fixed_window_reset as
select *
from public.consume_rate_limit(
  'join-failure:ip',
  'join-ip-key',
  2,
  600,
  '2026-07-23T12:10:00Z'::timestamptz
);

select ok(
  (select allowed from fixed_window_reset)
  and (select count = 1 from fixed_window_reset)
  and (
    select window_start = '2026-07-23T12:10:00Z'::timestamptz
    from fixed_window_reset
  ),
  'the next exact boundary opens a new fixed window'
);

select set_config(
  'request.jwt.claim.sub',
  '8a000000-0000-4000-8000-000000000010',
  true
);

create temp table successful_room_limit as
select *
from public.create_room_with_rate_limit(
  'create-user-success',
  'create-ip-success',
  '2026-07-23T13:00:00Z'::timestamptz
);

select ok(
  (select room_id is not null from successful_room_limit)
  and (select retry_after_seconds is null from successful_room_limit)
  and exists (
    select 1
    from public.rate_limit_buckets
    where scope = 'create:user'
      and key_hash = 'create-user-success'
      and count = 1
      and window_start = '2026-07-23T13:00:00Z'::timestamptz
  )
  and exists (
    select 1
    from public.rate_limit_buckets
    where scope = 'create:ip'
      and key_hash = 'create-ip-success'
      and count = 1
      and window_start = '2026-07-23T13:00:00Z'::timestamptz
  ),
  'successful room creation consumes both create buckets in the same window'
);

insert into public.rate_limit_buckets (scope, key_hash, window_start, count)
values (
  'create:ip',
  'create-ip-blocked',
  '2026-07-23T13:00:00Z'::timestamptz,
  20
);

create temp table ip_blocked_room_limit as
select *
from public.create_room_with_rate_limit(
  'create-user-should-not-consume',
  'create-ip-blocked',
  '2026-07-23T13:10:00Z'::timestamptz
);

select ok(
  (select room_id is null from ip_blocked_room_limit)
  and (select retry_after_seconds = 3000 from ip_blocked_room_limit)
  and not exists (
    select 1
    from public.rate_limit_buckets
    where scope = 'create:user'
      and key_hash = 'create-user-should-not-consume'
  ),
  'an IP-limited create does not partially consume the user bucket'
);

insert into public.rate_limit_buckets (scope, key_hash, window_start, count)
values (
  'create:user',
  'create-user-blocked',
  '2026-07-23T13:00:00Z'::timestamptz,
  5
);

create temp table user_blocked_room_limit as
select *
from public.create_room_with_rate_limit(
  'create-user-blocked',
  'create-ip-should-not-consume',
  '2026-07-23T13:10:00Z'::timestamptz
);

select ok(
  (select room_id is null from user_blocked_room_limit)
  and (select retry_after_seconds = 3000 from user_blocked_room_limit)
  and not exists (
    select 1
    from public.rate_limit_buckets
    where scope = 'create:ip'
      and key_hash = 'create-ip-should-not-consume'
  ),
  'a user-limited create does not partially consume the IP bucket'
);

create temp table successful_join_failure_limit as
select *
from public.consume_join_failure_rate_limit(
  'join-ip-success',
  'join-device-success',
  '2026-07-23T14:00:00Z'::timestamptz
);

select ok(
  (select allowed from successful_join_failure_limit)
  and (select retry_after_seconds = 0 from successful_join_failure_limit)
  and exists (
    select 1
    from public.rate_limit_buckets
    where scope = 'join-failure:ip'
      and key_hash = 'join-ip-success'
      and count = 1
      and window_start = '2026-07-23T14:00:00Z'::timestamptz
  )
  and exists (
    select 1
    from public.rate_limit_buckets
    where scope = 'join-failure:device'
      and key_hash = 'join-device-success'
      and count = 1
      and window_start = '2026-07-23T14:00:00Z'::timestamptz
  ),
  'successful join failure consume increments both buckets in one window'
);

insert into public.rate_limit_buckets (scope, key_hash, window_start, count)
values (
  'join-failure:device',
  'join-device-blocked',
  '2026-07-23T14:00:00Z'::timestamptz,
  5
);

create temp table blocked_join_failure_device as
select *
from public.consume_join_failure_rate_limit(
  'join-ip-should-not-consume',
  'join-device-blocked',
  '2026-07-23T14:09:00Z'::timestamptz
);

select ok(
  not (select allowed from blocked_join_failure_device)
  and (select retry_after_seconds = 60 from blocked_join_failure_device)
  and not exists (
    select 1
    from public.rate_limit_buckets
    where scope = 'join-failure:ip'
      and key_hash = 'join-ip-should-not-consume'
  ),
  'a device-limited join failure does not partially consume the IP bucket'
);

insert into public.rate_limit_buckets (scope, key_hash, window_start, count)
values (
  'join-failure:ip',
  'join-ip-blocked',
  '2026-07-23T14:00:00Z'::timestamptz,
  10
);

create temp table blocked_join_failure_ip as
select *
from public.consume_join_failure_rate_limit(
  'join-ip-blocked',
  'join-device-should-not-consume',
  '2026-07-23T14:09:00Z'::timestamptz
);

select ok(
  not (select allowed from blocked_join_failure_ip)
  and (select retry_after_seconds = 60 from blocked_join_failure_ip)
  and not exists (
    select 1
    from public.rate_limit_buckets
    where scope = 'join-failure:device'
      and key_hash = 'join-device-should-not-consume'
  ),
  'an IP-limited join failure does not partially consume the device bucket'
);

create extension if not exists dblink with schema extensions;

create function pg_temp.concurrent_join_failure_result()
returns jsonb
language plpgsql
as $$
declare
  connection_string text := format(
    'host=%s port=%s dbname=%I user=postgres password=postgres',
    inet_server_addr(), inet_server_port(), current_database()
  );
  first_result jsonb;
  second_result jsonb;
begin
  perform extensions.dblink_connect('join_failure_seed', connection_string);
  perform extensions.dblink_exec(
    'join_failure_seed',
    $sql$
      insert into public.rate_limit_buckets (scope, key_hash, window_start, count)
      values
        (
          'join-failure:ip',
          'join-ip-concurrent',
          '2026-07-23T15:00:00Z'::timestamptz,
          9
        ),
        (
          'join-failure:device',
          'join-device-concurrent',
          '2026-07-23T15:00:00Z'::timestamptz,
          4
        )
    $sql$
  );
  perform extensions.dblink_disconnect('join_failure_seed');

  perform extensions.dblink_connect('join_failure_a', connection_string);
  perform extensions.dblink_connect('join_failure_b', connection_string);
  perform extensions.dblink_send_query(
    'join_failure_a',
    $sql$
      select row_to_json(result)::text
      from (
        select allowed, retry_after_seconds
        from public.consume_join_failure_rate_limit(
          'join-ip-concurrent',
          'join-device-concurrent',
          '2026-07-23T15:00:00Z'::timestamptz
        ),
        pg_catalog.pg_sleep(2)
      ) as result
    $sql$
  );

  select result::jsonb
  into second_result
  from extensions.dblink(
    'join_failure_b',
    $sql$
      select row_to_json(result)::text
      from public.consume_join_failure_rate_limit(
        'join-ip-concurrent',
        'join-device-concurrent',
        '2026-07-23T15:00:00Z'::timestamptz
      ) as result
    $sql$
  ) as response(result text);

  while extensions.dblink_is_busy('join_failure_a') = 1 loop
    perform pg_catalog.pg_sleep(0.1);
  end loop;

  select result::jsonb
  into first_result
  from extensions.dblink_get_result('join_failure_a') as response(result text);

  perform extensions.dblink_disconnect('join_failure_a');
  perform extensions.dblink_disconnect('join_failure_b');

  return jsonb_build_object('first', first_result, 'second', second_result);
exception when others then
  begin perform extensions.dblink_disconnect('join_failure_seed'); exception when others then null; end;
  begin perform extensions.dblink_disconnect('join_failure_a'); exception when others then null; end;
  begin perform extensions.dblink_disconnect('join_failure_b'); exception when others then null; end;
  raise;
end;
$$;

select set_config(
  'test.concurrent_join_failure_result',
  pg_temp.concurrent_join_failure_result()::text,
  true
);

select is(
  (
    select ((current_setting('test.concurrent_join_failure_result')::jsonb #> '{first}') ->> 'allowed')::boolean::int
  ) + (
    select ((current_setting('test.concurrent_join_failure_result')::jsonb #> '{second}') ->> 'allowed')::boolean::int
  ),
  1,
  'concurrent join failure consumes allow only one success at the shared threshold edge'
);

create temp table exact_claim as
select *
from public.claim_expired_rooms(20, '2026-07-21T12:00:00Z'::timestamptz);

select ok(
  exists (
    select 1 from exact_claim
    where room_id = '81111111-1111-4111-8111-111111111111'
      and status = 'expired'
      and storage_prefix = '81111111-1111-4111-8111-111111111111/'
      and claim_token is not null
  ),
  'locked room expires exactly 24 hours after locked_at and returns its storage prefix'
);

select ok(
  (select count(*) = 1 from exact_claim where room_id = '82222222-2222-4222-8222-222222222222')
  and (select count(*) = 1 from exact_claim where room_id = '83333333-3333-4333-8333-333333333333')
  and (select count(*) = 1 from exact_claim where room_id = '84444444-4444-4444-8444-444444444444'),
  'draft reviewing and open rooms expire after 24 hours without activity'
);

select is(
  (select count(*) from exact_claim where room_id = '85555555-5555-4555-8555-555555555555'),
  0::bigint,
  'a room at 23:59:59 without activity is not claimed'
);

create extension if not exists dblink with schema extensions;

create function pg_temp.concurrent_expired_claim_result()
returns jsonb
language plpgsql
as $$
declare
  connection_string text := format(
    'host=%s port=%s dbname=%I user=postgres password=postgres',
    inet_server_addr(), inet_server_port(), current_database()
  );
  first_result jsonb;
  second_result jsonb;
begin
  perform extensions.dblink_connect('retention_claim_a', connection_string);
  perform extensions.dblink_connect('retention_claim_b', connection_string);
  perform extensions.dblink_exec('retention_claim_a', 'begin');
  perform extensions.dblink_exec('retention_claim_b', 'begin');

  select result::jsonb
  into first_result
  from extensions.dblink(
    'retention_claim_a',
    $sql$
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'roomId', claimed.room_id,
            'claimToken', claimed.claim_token
          )
        ),
        '[]'::jsonb
      )::text
      from public.claim_expired_rooms(10, '2026-07-21T12:00:31Z'::timestamptz) as claimed
    $sql$
  ) as response(result text);

  select result::jsonb
  into second_result
  from extensions.dblink(
    'retention_claim_b',
    $sql$
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'roomId', claimed.room_id,
            'claimToken', claimed.claim_token
          )
        ),
        '[]'::jsonb
      )::text
      from public.claim_expired_rooms(10, '2026-07-21T12:00:31Z'::timestamptz) as claimed
    $sql$
  ) as response(result text);

  perform extensions.dblink_exec('retention_claim_a', 'rollback');
  perform extensions.dblink_exec('retention_claim_b', 'rollback');
  perform extensions.dblink_disconnect('retention_claim_a');
  perform extensions.dblink_disconnect('retention_claim_b');

  return jsonb_build_object('first', first_result, 'second', second_result);
exception when others then
  begin perform extensions.dblink_disconnect('retention_claim_a'); exception when others then null; end;
  begin perform extensions.dblink_disconnect('retention_claim_b'); exception when others then null; end;
  raise;
end;
$$;

select set_config(
  'test.concurrent_claim_result',
  pg_temp.concurrent_expired_claim_result()::text,
  true
);

select is(
  (
    select count(*)
    from jsonb_array_elements(
      current_setting('test.concurrent_claim_result')::jsonb #> '{first}'
    ) as claimed(value)
    where claimed.value->>'roomId' = '87777777-7777-4777-8777-777777777777'
  ) + (
    select count(*)
    from jsonb_array_elements(
      current_setting('test.concurrent_claim_result')::jsonb #> '{second}'
    ) as claimed(value)
    where claimed.value->>'roomId' = '87777777-7777-4777-8777-777777777777'
  ),
  1::bigint,
  'two workers cannot claim the same room simultaneously'
);

create temp table cascade_claim as
select *
from public.claim_expired_rooms(5, '2026-07-21T12:00:41Z'::timestamptz)
where room_id = '88888888-8888-4888-8888-888888888888';

select is(
  public.finalize_expired_room(
    '88888888-8888-4888-8888-888888888888',
    '00000000-0000-4000-8000-000000000000'
  ),
  false,
  'finalization with a wrong claim token fails'
);

select ok(
  public.finalize_expired_room(
    '88888888-8888-4888-8888-888888888888',
    (select claim_token from cascade_claim)
  ),
  'finalization succeeds with the matching claim token'
);

select ok(
  not exists (
    select 1 from public.rooms
    where id = '88888888-8888-4888-8888-888888888888'
  )
  and not exists (
    select 1 from public.participants
    where room_id = '88888888-8888-4888-8888-888888888888'
  )
  and not exists (
    select 1 from public.categories
    where room_id = '88888888-8888-4888-8888-888888888888'
  )
  and not exists (
    select 1 from public.menu_items
    where room_id = '88888888-8888-4888-8888-888888888888'
  )
  and not exists (
    select 1 from public.menu_images
    where room_id = '88888888-8888-4888-8888-888888888888'
  )
  and not exists (
    select 1 from public.recognition_jobs
    where room_id = '88888888-8888-4888-8888-888888888888'
  )
  and not exists (
    select 1 from public.order_lines
    where room_id = '88888888-8888-4888-8888-888888888888'
  )
  and not exists (
    select 1 from public.order_mutations
    where room_id = '88888888-8888-4888-8888-888888888888'
  )
  and not exists (
    select 1 from public.room_notices
    where room_id = '88888888-8888-4888-8888-888888888888'
  ),
  'finalization deletes room rows by cascade'
);

select is(
  (select count(*) from public.claim_expired_rooms(5, '2026-07-21T12:00:41Z'::timestamptz)
    where room_id = '88888888-8888-4888-8888-888888888888'),
  0::bigint,
  'repeating claim after deletion is a no-op'
);

select is(
  public.finalize_expired_room(
    '88888888-8888-4888-8888-888888888888',
    (select claim_token from cascade_claim)
  ),
  false,
  'repeating finalize after deletion is a no-op not an error'
);

select set_config(
  'request.jwt.claim.sub',
  '81000000-0000-4000-8000-000000000001',
  true
);

select throws_ok(
  $$select public.room_snapshot('88888888-8888-4888-8888-888888888888'::uuid)$$,
  'P2006',
  'room not found',
  'a former member sees not found after finalization deletes the room'
);

create temp table boundary_claim as
select *
from public.claim_expired_rooms(5, '2026-07-21T12:05:00Z'::timestamptz)
where room_id = '89999999-9999-4999-8999-999999999990';

select ok(
  (select count(*) = 1 from boundary_claim)
  and (select claim_token is not null from boundary_claim),
  'an expired room is claimable at t0'
);

select is(
  (
    select count(*)
    from public.claim_expired_rooms(5, '2026-07-21T12:19:59Z'::timestamptz)
    where room_id = '89999999-9999-4999-8999-999999999990'
  ),
  0::bigint,
  'a claim is not reclaimable at t0 plus 14 minutes 59 seconds'
);

create temp table boundary_reclaim as
select *
from public.claim_expired_rooms(5, '2026-07-21T12:20:00Z'::timestamptz)
where room_id = '89999999-9999-4999-8999-999999999990';

select ok(
  (select count(*) = 1 from boundary_reclaim)
  and (
    select boundary_reclaim.claim_token <> boundary_claim.claim_token
    from boundary_reclaim, boundary_claim
  ),
  'a claim is reclaimable at t0 plus 15 minutes with a new token'
);

delete from auth.users
where id in (
  '81000000-0000-4000-8000-000000000001',
  '82000000-0000-4000-8000-000000000002',
  '83000000-0000-4000-8000-000000000003',
  '84000000-0000-4000-8000-000000000004',
  '85000000-0000-4000-8000-000000000005',
  '86000000-0000-4000-8000-000000000006',
  '87000000-0000-4000-8000-000000000007',
  '88000000-0000-4000-8000-000000000008'
  ,'89000000-0000-4000-8000-000000000009',
  '8a000000-0000-4000-8000-000000000010'
);

select * from finish();
commit;
