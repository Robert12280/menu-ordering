begin;

select plan(18);

select has_function(
  'public',
  'save_menu_draft',
  array['uuid', 'uuid', 'bigint', 'jsonb', 'jsonb'],
  'atomic versioned menu draft save exists'
);
select has_function(
  'public',
  'publish_menu_snapshot',
  array['uuid', 'uuid', 'bigint'],
  'versioned publish and snapshot RPC exists'
);
select ok(
  has_function_privilege(
    'service_role',
    'public.save_menu_draft(uuid,uuid,bigint,jsonb,jsonb)',
    'execute'
  )
  and not has_function_privilege(
    'authenticated',
    'public.save_menu_draft(uuid,uuid,bigint,jsonb,jsonb)',
    'execute'
  )
  and has_function_privilege(
    'service_role',
    'public.publish_menu_snapshot(uuid,uuid,bigint)',
    'execute'
  )
  and not has_function_privilege(
    'authenticated',
    'public.publish_menu_snapshot(uuid,uuid,bigint)',
    'execute'
  ),
  'only the trusted server boundary can save or publish'
);
select ok(
  not has_function_privilege(
    'authenticated', 'public.publish_room(uuid)', 'execute'
  ),
  'authenticated browser cannot bypass versioned publication through legacy publish'
);
select ok(
  not has_table_privilege('authenticated', 'public.categories', 'insert')
  and not has_table_privilege('authenticated', 'public.menu_items', 'update')
  and not has_table_privilege('authenticated', 'public.option_groups', 'delete')
  and not has_table_privilege('authenticated', 'public.menu_options', 'insert'),
  'browser DML cannot bypass the atomic nested-draft boundary'
);

insert into auth.users (id)
values
  ('81000000-0000-4000-8000-000000000001'),
  ('82000000-0000-4000-8000-000000000002');
insert into public.rooms (id, host_user_id, code, status)
values
  (
    '83000000-0000-4000-8000-000000000003',
    '81000000-0000-4000-8000-000000000001',
    'D7HST2',
    'reviewing'
  ),
  (
    '84000000-0000-4000-8000-000000000004',
    '82000000-0000-4000-8000-000000000002',
    'D7THR2',
    'reviewing'
  );
insert into public.menu_images (id, room_id, storage_path, position)
values (
  '85000000-0000-4000-8000-000000000005',
  '83000000-0000-4000-8000-000000000003',
  '83000000-0000-4000-8000-000000000003/85000000-0000-4000-8000-000000000005',
  0
);
insert into public.recognition_jobs (
  id, room_id, image_id, status, warnings
)
values (
  '86000000-0000-4000-8000-000000000006',
  '83000000-0000-4000-8000-000000000003',
  '85000000-0000-4000-8000-000000000005',
  'completed',
  '[{"code":"missing_price","message":"請確認免費品項"}]'::jsonb
);

select throws_ok(
  $$
    select public.save_menu_draft(
      '83000000-0000-4000-8000-000000000003',
      '82000000-0000-4000-8000-000000000002',
      1,
      '[]'::jsonb,
      '[]'::jsonb
    )
  $$,
  '42501',
  'room not found or not owned by caller',
  'trusted RPC still rejects a wrong host id'
);

create temp table first_save as
select public.save_menu_draft(
  '83000000-0000-4000-8000-000000000003',
  '81000000-0000-4000-8000-000000000001',
  1,
  '[
    {
      "id":"87000000-0000-4000-8000-000000000007",
      "name":"飲料",
      "items":[
        {
          "id":"88000000-0000-4000-8000-000000000008",
          "name":"白開水",
          "description":null,
          "basePriceTwd":0,
          "optionGroups":[
            {
              "id":"89000000-0000-4000-8000-000000000009",
              "name":"杯型",
              "minSelect":1,
              "maxSelect":1,
              "options":[
                {
                  "id":"8a000000-0000-4000-8000-00000000000a",
                  "name":"一般杯",
                  "priceDeltaTwd":0
                }
              ]
            }
          ]
        }
      ]
    }
  ]'::jsonb,
  '[]'::jsonb
) as result;

select is(
  (select result->>'outcome' from first_save),
  'saved',
  'a complete explicitly-free draft saves atomically'
);
select ok(
  (
    select version = 2
    from public.rooms
    where id = '83000000-0000-4000-8000-000000000003'
  )
  and (
    select count(*) = 1
      and bool_and(id = '88000000-0000-4000-8000-000000000008'::uuid)
      and min(base_price_twd) = 0
    from public.menu_items
    where room_id = '83000000-0000-4000-8000-000000000003'
  ),
  'save increments the room version and preserves stable client UUIDs and zero prices'
);
select is(
  (
    select public.save_menu_draft(
      '83000000-0000-4000-8000-000000000003',
      '81000000-0000-4000-8000-000000000001',
      1,
      '[]'::jsonb,
      '[]'::jsonb
    )->>'outcome'
  ),
  'stale',
  'stale saves return the current locked draft instead of overwriting it'
);

create function pg_temp.failed_replace_rolls_back()
returns boolean
language plpgsql
as $$
begin
  begin
    perform public.save_menu_draft(
      '83000000-0000-4000-8000-000000000003',
      '81000000-0000-4000-8000-000000000001',
      2,
      '[
        {"id":"8b000000-0000-4000-8000-00000000000b","name":"A","items":[]},
        {"id":"8b000000-0000-4000-8000-00000000000b","name":"B","items":[]}
      ]'::jsonb,
      '[]'::jsonb
    );
  exception when unique_violation then
    null;
  end;
  return (
    select version = 2
    from public.rooms
    where id = '83000000-0000-4000-8000-000000000003'
  ) and exists (
    select 1 from public.menu_items
    where id = '88000000-0000-4000-8000-000000000008'
      and name = '白開水'
  );
end;
$$;
select ok(
  pg_temp.failed_replace_rolls_back(),
  'a mid-replace failure rolls back every nested row and the room version'
);

select throws_ok(
  $$
    select public.publish_menu_snapshot(
      '83000000-0000-4000-8000-000000000003',
      '81000000-0000-4000-8000-000000000001',
      2
    )
  $$,
  '22023',
  'recognition warnings must be resolved',
  'publish revalidates unresolved actual database warnings under lock'
);

create temp table resolved_save as
select public.save_menu_draft(
  '83000000-0000-4000-8000-000000000003',
  '81000000-0000-4000-8000-000000000001',
  2,
  '[
    {
      "id":"87000000-0000-4000-8000-000000000007",
      "name":"飲料",
      "items":[
        {
          "id":"88000000-0000-4000-8000-000000000008",
          "name":"白開水",
          "description":null,
          "basePriceTwd":0,
          "optionGroups":[
            {
              "id":"89000000-0000-4000-8000-000000000009",
              "name":"杯型",
              "minSelect":1,
              "maxSelect":1,
              "options":[
                {
                  "id":"8a000000-0000-4000-8000-00000000000a",
                  "name":"一般杯",
                  "priceDeltaTwd":0
                }
              ]
            }
          ]
        }
      ]
    }
  ]'::jsonb,
  '[{"jobId":"86000000-0000-4000-8000-000000000006","index":0}]'::jsonb
) as result;
select ok(
  (
    select resolved_warning_indexes = array[0]
      and warnings_resolved_at is not null
    from public.recognition_jobs
    where id = '86000000-0000-4000-8000-000000000006'
  ),
  'save persists only references to actual warning indexes'
);

create temp table publication as
select public.publish_menu_snapshot(
  '83000000-0000-4000-8000-000000000003',
  '81000000-0000-4000-8000-000000000001',
  3
) as result;
select ok(
  (select result->>'inviteToken' ~ '^[0-9a-f]{32}$' from publication)
  and (
    select invite_token_hash = extensions.digest(
      (select result->>'inviteToken' from publication),
      'sha256'
    )
    from public.rooms
    where id = '83000000-0000-4000-8000-000000000003'
  ),
  'publish returns a raw token once and stores only its hash'
);
select is(
  (select result->'snapshot' from publication),
  '{
    "schemaVersion":1,
    "roomId":"83000000-0000-4000-8000-000000000003",
    "version":3,
    "status":"open",
    "categories":[
      {
        "id":"87000000-0000-4000-8000-000000000007",
        "name":"飲料",
        "position":0,
        "items":[
          {
            "id":"88000000-0000-4000-8000-000000000008",
            "name":"白開水",
            "description":null,
            "basePriceTwd":0,
            "position":0,
            "optionGroups":[
              {
                "id":"89000000-0000-4000-8000-000000000009",
                "name":"杯型",
                "minSelect":1,
                "maxSelect":1,
                "position":0,
                "options":[
                  {
                    "id":"8a000000-0000-4000-8000-00000000000a",
                    "name":"一般杯",
                    "priceDeltaTwd":0,
                    "position":0
                  }
                ]
              }
            ]
          }
        ]
      }
    ]
  }'::jsonb,
  'snapshot v1 comes from canonical published rows with stable order, ids, and prices'
);
select throws_ok(
  $$
    select public.publish_menu_snapshot(
      '83000000-0000-4000-8000-000000000003',
      '81000000-0000-4000-8000-000000000001',
      3
    )
  $$,
  '22023',
  'room must be reviewing before publication',
  'duplicate publication cannot retrieve another raw token'
);
set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  '81000000-0000-4000-8000-000000000001',
  true
);
select throws_ok(
  $$select public.publish_room('83000000-0000-4000-8000-000000000003')$$,
  '42501',
  'permission denied for function publish_room',
  'legacy authenticated publish path is closed'
);
select throws_ok(
  $$
    insert into public.categories (room_id, name, position)
    values ('83000000-0000-4000-8000-000000000003', '繞過交易', 9)
  $$,
  '42501',
  'permission denied for table categories',
  'authenticated host cannot directly mutate menu rows'
);
reset role;

-- Commit a separate fixture so two dblink sessions can exercise the row lock.
insert into public.rooms (id, host_user_id, code, status)
values (
  '8c000000-0000-4000-8000-00000000000c',
  '81000000-0000-4000-8000-000000000001',
  'D7RACE',
  'reviewing'
);
insert into public.categories (id, room_id, name, position)
values (
  '8d000000-0000-4000-8000-00000000000d',
  '8c000000-0000-4000-8000-00000000000c',
  '測試',
  0
);
insert into public.menu_items (
  id, room_id, category_id, name, base_price_twd, position
)
values (
  '8e000000-0000-4000-8000-00000000000e',
  '8c000000-0000-4000-8000-00000000000c',
  '8d000000-0000-4000-8000-00000000000d',
  '免費水',
  0,
  0
);
create extension if not exists dblink with schema extensions;
create function public.d7_test_publish_once()
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.publish_menu_snapshot(
    '8c000000-0000-4000-8000-00000000000c',
    '81000000-0000-4000-8000-000000000001',
    1
  );
  perform pg_catalog.pg_sleep(1);
  return 'published';
exception when others then
  return sqlstate || ':' || sqlerrm;
end;
$$;
revoke all on function public.d7_test_publish_once() from public;
grant execute on function public.d7_test_publish_once() to service_role;
commit;

select extensions.dblink_connect(
  'd7_publish_a',
  format(
    'host=%s port=%s dbname=%I user=postgres password=postgres',
    inet_server_addr(),
    inet_server_port(),
    current_database()
  )
);
select extensions.dblink_connect(
  'd7_publish_b',
  format(
    'host=%s port=%s dbname=%I user=postgres password=postgres',
    inet_server_addr(),
    inet_server_port(),
    current_database()
  )
);
select extensions.dblink_exec('d7_publish_a', 'set role service_role');
select extensions.dblink_exec('d7_publish_b', 'set role service_role');
select extensions.dblink_send_query(
  'd7_publish_a',
  'select public.d7_test_publish_once()'
);
select extensions.dblink_send_query(
  'd7_publish_b',
  'select public.d7_test_publish_once()'
);
create temp table concurrent_publish_results (result text);
insert into concurrent_publish_results
select result
from extensions.dblink_get_result('d7_publish_a') as response(result text);
insert into concurrent_publish_results
select result
from extensions.dblink_get_result('d7_publish_b') as response(result text);
select extensions.dblink_disconnect('d7_publish_a');
select extensions.dblink_disconnect('d7_publish_b');
select results_eq(
  $$select result from concurrent_publish_results order by result$$,
  $$
    values
      ('22023:room must be reviewing before publication'::text),
      ('published'::text)
  $$,
  'concurrent publish calls serialize and exactly one can receive a token'
);

begin;
drop function public.d7_test_publish_once();
delete from auth.users
where id in (
  '81000000-0000-4000-8000-000000000001',
  '82000000-0000-4000-8000-000000000002'
);
select * from finish();
commit;
