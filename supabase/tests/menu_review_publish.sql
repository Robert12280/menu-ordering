begin;

select plan(28);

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
select has_table(
  'public',
  'published_menu_snapshots',
  'published snapshots have a durable canonical artifact'
);
select has_column(
  'public',
  'rooms',
  'menu_version',
  'menu optimistic version is independent from invite version'
);
select has_function(
  'public',
  'get_published_menu_snapshot',
  array['uuid'],
  'service-only participant snapshot getter is reserved'
);
select has_function(
  'public',
  'rotate_room_invite_for_host',
  array['uuid', 'uuid'],
  'same-origin host route has a trusted invite rotation RPC'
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
  has_function_privilege(
    'service_role', 'public.get_published_menu_snapshot(uuid)', 'execute'
  )
  and not has_function_privilege(
    'authenticated', 'public.get_published_menu_snapshot(uuid)', 'execute'
  )
  and has_function_privilege(
    'service_role',
    'public.rotate_room_invite_for_host(uuid,uuid)',
    'execute'
  )
  and not has_function_privilege(
    'authenticated',
    'public.rotate_room_invite_for_host(uuid,uuid)',
    'execute'
  )
  and not has_table_privilege(
    'authenticated', 'public.published_menu_snapshots', 'select'
  )
  and not has_table_privilege(
    'authenticated', 'public.published_menu_snapshots', 'insert'
  ),
  'snapshot read/write and invite rotation stay behind the trusted server boundary'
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
    select version = 1 and menu_version = 2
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
  'save increments only menu_version and preserves stable client UUIDs and zero prices'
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

create function pg_temp.reject_second_category()
returns trigger
language plpgsql
as $$
begin
  if new.name = 'B' then
    raise exception using errcode = '23514', message = 'forced second-row failure';
  end if;
  return new;
end;
$$;
create trigger d7_force_second_category_failure
before insert or update on public.categories
for each row execute function pg_temp.reject_second_category();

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
        {"id":"8c000000-0000-4000-8000-00000000000c","name":"B","items":[]}
      ]'::jsonb,
      '[]'::jsonb
    );
  exception when check_violation then
    null;
  end;
  return (
    select version = 1 and menu_version = 2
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
drop trigger d7_force_second_category_failure on public.categories;

insert into public.menu_items (
  id, room_id, category_id, name, base_price_twd, position
)
values (
  '8f000000-0000-4000-8000-00000000000f',
  '83000000-0000-4000-8000-000000000003',
  '87000000-0000-4000-8000-000000000007',
  '稍後移除',
  5,
  1
);
insert into public.option_groups (
  id, room_id, menu_item_id, name, min_select, max_select, position
)
values (
  '90000000-0000-4000-8000-000000000010',
  '83000000-0000-4000-8000-000000000003',
  '8f000000-0000-4000-8000-00000000000f',
  '移除群組',
  1,
  1,
  0
);
insert into public.menu_options (
  id, room_id, option_group_id, name, price_delta_twd, position
)
values (
  '91000000-0000-4000-8000-000000000011',
  '83000000-0000-4000-8000-000000000003',
  '90000000-0000-4000-8000-000000000010',
  '移除選項',
  0,
  0
);
create temp table retained_item_marker as
select id, created_at
from public.menu_items
where id = '88000000-0000-4000-8000-000000000008';
create table public.d7_retained_item_reference (
  item_id uuid references public.menu_items(id)
);
insert into public.d7_retained_item_reference
values ('88000000-0000-4000-8000-000000000008');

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

select lives_ok(
  $stable_save$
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
  )
  $stable_save$,
  'saving and reordering retains rows referenced by another table'
);
select ok(
  (
    select menu_item.created_at = marker.created_at
    from public.menu_items as menu_item
    join retained_item_marker as marker using (id)
  )
  and exists (
    select 1 from public.d7_retained_item_reference
    where item_id = '88000000-0000-4000-8000-000000000008'
  ),
  'stable row ids retain their original created marker during save'
);
select ok(
  not exists (
    select 1 from public.menu_items
    where id = '8f000000-0000-4000-8000-00000000000f'
  )
  and not exists (
    select 1 from public.option_groups
    where id = '90000000-0000-4000-8000-000000000010'
  )
  and not exists (
    select 1 from public.menu_options
    where id = '91000000-0000-4000-8000-000000000011'
  ),
  'rows omitted from the complete payload are deleted bottom-up with descendants'
);
drop table public.d7_retained_item_reference;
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
select ok(
  (
    select published_snapshot.snapshot = publication.result->'snapshot'
    from public.published_menu_snapshots as published_snapshot
    cross join publication
    where published_snapshot.room_id = '83000000-0000-4000-8000-000000000003'
      and published_snapshot.menu_version = 3
  )
  and public.get_published_menu_snapshot(
    '83000000-0000-4000-8000-000000000003'
  ) = (select result->'snapshot' from publication),
  'publication persists exactly one canonical snapshot readable through the service getter'
);

select set_config(
  'test.rotated_token',
  public.rotate_room_invite_for_host(
    '83000000-0000-4000-8000-000000000003',
    '81000000-0000-4000-8000-000000000001'
  ),
  true
);
update public.menu_items
set name = '發布後被更動的 live row'
where id = '88000000-0000-4000-8000-000000000008';
select ok(
  public.get_published_menu_snapshot(
    '83000000-0000-4000-8000-000000000003'
  ) = (select result->'snapshot' from publication)
  and (
    select menu_version = 3
      and version = 2
      and invite_token_hash = extensions.digest(
        current_setting('test.rotated_token'),
        'sha256'
      )
    from public.rooms
    where id = '83000000-0000-4000-8000-000000000003'
  ),
  'live-row mutation and invite rotation cannot alter the published snapshot or menu version'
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
