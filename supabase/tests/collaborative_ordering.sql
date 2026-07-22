begin;

select plan(173);

select has_table('public', 'participants', 'participants exists');
select has_table('public', 'order_lines', 'order_lines exists');
select has_table('public', 'order_line_options', 'order_line_options exists');
select has_table('public', 'order_mutations', 'order_mutations exists');
select has_table('public', 'room_notices', 'room_notices exists');

select has_function(
  'public', 'join_room', array['text', 'text', 'text', 'text'],
  'authenticated room join RPC exists'
);
select ok(
  pg_catalog.to_regprocedure('public.join_room(uuid,text,text,text,text)') is null,
  'the service-role join RPC signature is absent'
);
select ok(
  pg_catalog.pg_get_function_result(
    'public.join_room(text,text,text,text)'::regprocedure
  ) = 'TABLE(room_id uuid, participant_id uuid, member_joined boolean, room_version bigint)',
  'join returns commit metadata needed for first-member invalidation'
);
select has_function(
  'public', 'room_snapshot', array['uuid'],
  'canonical room snapshot RPC exists'
);
select has_function(
  'public', 'upsert_order_line',
  array['uuid', 'uuid', 'uuid[]', 'integer', 'bigint', 'uuid'],
  'versioned idempotent order upsert RPC exists'
);
select has_function(
  'public', 'delete_order_line',
  array['uuid', 'uuid', 'bigint', 'uuid'],
  'versioned idempotent order delete RPC exists'
);
select has_function(
  'public', 'lock_room', array['uuid', 'bigint'],
  'host room-lock RPC exists'
);
select has_function(
  'public', 'correct_open_menu',
  array['uuid', 'uuid', 'bigint', 'jsonb', 'uuid[]'],
  'published menu correction RPC exists'
);
select has_function(
  'public', 'mark_room_notice_read', array['uuid', 'uuid'],
  'participant notice read RPC exists'
);
select has_function(
  'public', 'is_room_member', array['uuid'],
  'room membership helper exists'
);
select has_function(
  'public', 'is_room_host', array['uuid'],
  'room host helper exists'
);
select has_function(
  'public', 'current_participant_id', array['uuid'],
  'current participant helper exists'
);
select has_function(
  'public', 'is_realtime_topic_member', array['text'],
  'strict Realtime topic membership helper exists'
);
select has_function(
  'private', 'normalize_room_nickname', array['text'],
  'nickname normalization and visibility helper exists'
);

select ok(
  coalesce((
    select prosecdef
      and proconfig = array['search_path=""']::text[]
    from pg_catalog.pg_proc
    where oid = pg_catalog.to_regprocedure(
      'private.normalize_room_nickname(text)'
    )
  ), false),
  'nickname helper is security definer with an empty search path'
);
select ok(
  coalesce((
    select not pg_catalog.has_function_privilege(
        'public', pg_proc.oid, 'execute'
      )
      and not pg_catalog.has_function_privilege(
        'anon', pg_proc.oid, 'execute'
      )
      and not pg_catalog.has_function_privilege(
        'authenticated', pg_proc.oid, 'execute'
      )
      and not pg_catalog.has_function_privilege(
        'service_role', pg_proc.oid, 'execute'
      )
    from pg_catalog.pg_proc
    where oid = pg_catalog.to_regprocedure(
      'private.normalize_room_nickname(text)'
    )
  ), false),
  'nickname helper is not directly executable by API roles'
);

select ok(
  coalesce((
    select prosecdef
    from pg_catalog.pg_proc
    where oid = pg_catalog.to_regprocedure(
      'public.join_room(text,text,text,text)'
    )
  ), false),
  'join RPC is security definer'
);
select ok(
  coalesce((
    select prosecdef
    from pg_catalog.pg_proc
    where oid = pg_catalog.to_regprocedure('public.room_snapshot(uuid)')
  ), false),
  'snapshot RPC is security definer'
);
select ok(
  coalesce((
    select prosecdef
    from pg_catalog.pg_proc
    where oid = pg_catalog.to_regprocedure(
      'public.upsert_order_line(uuid,uuid,uuid[],integer,bigint,uuid)'
    )
  ), false),
  'order upsert RPC is security definer'
);
select ok(
  coalesce((
    select prosecdef
    from pg_catalog.pg_proc
    where oid = pg_catalog.to_regprocedure(
      'public.delete_order_line(uuid,uuid,bigint,uuid)'
    )
  ), false),
  'order delete RPC is security definer'
);
select ok(
  coalesce((
    select prosecdef
    from pg_catalog.pg_proc
    where oid = pg_catalog.to_regprocedure('public.lock_room(uuid,bigint)')
  ), false),
  'room lock RPC is security definer'
);

select ok(
  (
    select count(*) = 8
      and bool_and(proconfig = array['search_path=""']::text[])
    from pg_catalog.pg_proc
    where oid in (
      pg_catalog.to_regprocedure('public.join_room(text,text,text,text)'),
      pg_catalog.to_regprocedure('public.room_snapshot(uuid)'),
      pg_catalog.to_regprocedure(
        'public.upsert_order_line(uuid,uuid,uuid[],integer,bigint,uuid)'
      ),
      pg_catalog.to_regprocedure(
        'public.delete_order_line(uuid,uuid,bigint,uuid)'
      ),
      pg_catalog.to_regprocedure('public.lock_room(uuid,bigint)'),
      pg_catalog.to_regprocedure('public.is_room_member(uuid)'),
      pg_catalog.to_regprocedure('public.is_room_host(uuid)'),
      pg_catalog.to_regprocedure('public.current_participant_id(uuid)')
    )
  ),
  'all collaborative helpers and RPCs pin an empty search path'
);

select ok(
  (
    select count(*) = 5 and bool_and(relrowsecurity)
    from pg_catalog.pg_class
    where oid in (
      pg_catalog.to_regclass('public.participants'),
      pg_catalog.to_regclass('public.order_lines'),
      pg_catalog.to_regclass('public.order_line_options'),
      pg_catalog.to_regclass('public.order_mutations'),
      pg_catalog.to_regclass('public.room_notices')
    )
  ),
  'all collaborative tables enable RLS'
);

select ok(
  (
    select count(*) = 5
      and bool_and(pg_catalog.has_function_privilege(
        'authenticated', pg_proc.oid, 'execute'
      ))
    from pg_catalog.pg_proc
    where oid in (
      pg_catalog.to_regprocedure('public.join_room(text,text,text,text)'),
      pg_catalog.to_regprocedure('public.room_snapshot(uuid)'),
      pg_catalog.to_regprocedure(
        'public.upsert_order_line(uuid,uuid,uuid[],integer,bigint,uuid)'
      ),
      pg_catalog.to_regprocedure(
        'public.delete_order_line(uuid,uuid,bigint,uuid)'
      ),
      pg_catalog.to_regprocedure('public.lock_room(uuid,bigint)')
    )
  ),
  'authenticated may execute the collaborative RPC boundary'
);

select ok(
  coalesce((
    select pg_catalog.has_function_privilege(
        'authenticated', pg_proc.oid, 'execute'
      )
      and not pg_catalog.has_function_privilege(
        'service_role', pg_proc.oid, 'execute'
      )
      and not pg_catalog.has_function_privilege(
        'anon', pg_proc.oid, 'execute'
      )
      and not pg_catalog.has_function_privilege(
        'public', pg_proc.oid, 'execute'
      )
    from pg_catalog.pg_proc
    where oid = pg_catalog.to_regprocedure(
      'public.join_room(text,text,text,text)'
    )
  ), false),
  'only authenticated may execute the join RPC'
);

set local role authenticated;
select throws_ok(
  $$select * from public.join_room(null, 'Amy', 'amy', 'UNCD22')$$,
  'P1004',
  'invalid credential',
  'join derives identity from auth.uid and rejects a missing authenticated subject'
);
reset role;

set local role anon;
select throws_ok(
  $$select * from public.join_room(null, 'Amy', 'amy', 'UNCD22')$$,
  '42501',
  'permission denied for function join_room',
  'anon cannot directly call the service-only join RPC'
);
reset role;

select ok(
  (
    select count(*) = 5
      and bool_and(
        not pg_catalog.has_function_privilege('anon', pg_proc.oid, 'execute')
      )
      and bool_and(
        not pg_catalog.has_function_privilege('public', pg_proc.oid, 'execute')
      )
    from pg_catalog.pg_proc
    where oid in (
      pg_catalog.to_regprocedure('public.join_room(text,text,text,text)'),
      pg_catalog.to_regprocedure('public.room_snapshot(uuid)'),
      pg_catalog.to_regprocedure(
        'public.upsert_order_line(uuid,uuid,uuid[],integer,bigint,uuid)'
      ),
      pg_catalog.to_regprocedure(
        'public.delete_order_line(uuid,uuid,bigint,uuid)'
      ),
      pg_catalog.to_regprocedure('public.lock_room(uuid,bigint)')
    )
  ),
  'anonymous and PUBLIC cannot execute collaborative RPCs'
);

select ok(
  (
    select count(*) = 5
      and bool_and(
        not pg_catalog.has_table_privilege(
          'authenticated', pg_class.oid, 'insert,update,delete'
        )
      )
      and bool_and(
        not pg_catalog.has_table_privilege(
          'anon', pg_class.oid, 'insert,update,delete'
        )
      )
    from pg_catalog.pg_class
    where oid in (
      pg_catalog.to_regclass('public.participants'),
      pg_catalog.to_regclass('public.order_lines'),
      pg_catalog.to_regclass('public.order_line_options'),
      pg_catalog.to_regclass('public.order_mutations'),
      pg_catalog.to_regclass('public.room_notices')
    )
  ),
  'browser roles have no direct collaborative-table DML'
);

select ok(
  (
    select count(*) = 1
      and bool_and(pg_catalog.has_column_privilege(
        'authenticated', pg_class.oid, 'id', 'select'
      ))
      and bool_and(not pg_catalog.has_column_privilege(
        'authenticated', pg_class.oid, 'user_id', 'select'
      ))
      and bool_and(not pg_catalog.has_column_privilege(
        'authenticated', pg_class.oid, 'nickname_key', 'select'
      ))
    from pg_catalog.pg_class
    where oid = pg_catalog.to_regclass('public.participants')
  ),
  'participant browser reads expose safe columns but not auth or nickname keys'
);

select ok(
  (
    select count(*) = 1
      and bool_and(cmd = 'SELECT')
      and bool_and(roles = array['authenticated'::name])
      and bool_and(qual like '%room:%')
      and bool_and(qual like '%broadcast%presence%')
    from pg_catalog.pg_policies
    where schemaname = 'realtime'
      and tablename = 'messages'
      and policyname = 'room members receive collaboration events'
  ),
  'Realtime SELECT authorization is member-scoped to strict private topics'
);

select ok(
  (
    select count(*) = 1
      and bool_and(cmd = 'INSERT')
      and bool_and(roles = array['authenticated'::name])
      and bool_and(with_check like '%room:%')
      and bool_and(with_check like '%presence%')
      and bool_and(with_check not like '%broadcast%')
    from pg_catalog.pg_policies
    where schemaname = 'realtime'
      and tablename = 'messages'
      and policyname = 'room members send collaboration events'
  ),
  'Realtime INSERT authorization only permits a participant own Presence topic'
);

select ok(
  (
    select count(*) = 1
    from pg_catalog.pg_constraint
    where conrelid = pg_catalog.to_regclass('public.participants')
      and contype = 'u'
      and pg_catalog.pg_get_constraintdef(oid)
        = 'UNIQUE (room_id, user_id)'
  ),
  'a user can have only one participant per room'
);
select ok(
  (
    select count(*) = 1
    from pg_catalog.pg_constraint
    where conrelid = pg_catalog.to_regclass('public.participants')
      and contype = 'u'
      and pg_catalog.pg_get_constraintdef(oid)
        = 'UNIQUE (room_id, nickname_key)'
  ),
  'normalized nicknames are unique per room'
);
select ok(
  (
    select count(*) = 1
    from pg_catalog.pg_constraint
    where conrelid = pg_catalog.to_regclass('public.order_lines')
      and contype = 'u'
      and pg_catalog.pg_get_constraintdef(oid)
        = 'UNIQUE (participant_id, item_id, option_signature)'
  ),
  'one canonical option set targets one order line'
);
select ok(
  (
    select count(*) = 1
    from pg_catalog.pg_constraint
    where conrelid = pg_catalog.to_regclass('public.order_mutations')
      and contype in ('p', 'u')
      and pg_catalog.pg_get_constraintdef(oid)
        like '%participant_id, mutation_id%'
  ),
  'mutation idempotency is durable per participant'
);
select ok(
  (
    select count(*) = 1
    from pg_catalog.pg_constraint
    where conrelid = pg_catalog.to_regclass('public.order_line_options')
      and contype in ('p', 'u')
      and pg_catalog.pg_get_constraintdef(oid)
        like '%order_line_id, option_group_id, option_id%'
  ),
  'canonical order options cannot be duplicated'
);
select ok(
  (
    select count(*) >= 5
    from pg_catalog.pg_constraint
    where conrelid in (
      pg_catalog.to_regclass('public.order_lines'),
      pg_catalog.to_regclass('public.order_line_options'),
      pg_catalog.to_regclass('public.order_mutations'),
      pg_catalog.to_regclass('public.room_notices')
    )
      and contype = 'f'
      and pg_catalog.pg_get_constraintdef(oid) like '%room_id%'
  ),
  'collaborative foreign keys enforce same-room relationships'
);
select ok(
  (
    select count(*) >= 6
    from pg_catalog.pg_constraint
    where conrelid in (
      pg_catalog.to_regclass('public.participants'),
      pg_catalog.to_regclass('public.order_lines'),
      pg_catalog.to_regclass('public.order_mutations'),
      pg_catalog.to_regclass('public.room_notices')
    )
      and contype = 'c'
  ),
  'roles, quantities, prices, versions, mutations, and notices are checked'
);
select ok(
  lower(pg_catalog.pg_get_functiondef('public.create_room()'::regprocedure))
    like '%insert into public.participants%',
  'create_room atomically creates the host participant'
);

insert into auth.users (id)
values
  ('c1000000-0000-4000-8000-000000000001'),
  ('c2000000-0000-4000-8000-000000000002'),
  ('c3000000-0000-4000-8000-000000000003'),
  ('c4000000-0000-4000-8000-000000000004'),
  ('c5000000-0000-4000-8000-000000000005'),
  ('c6000000-0000-4000-8000-000000000006'),
  ('c8000000-0000-4000-8000-000000000008'),
  ('c9000000-0000-4000-8000-000000000009'),
  ('ca000000-0000-4000-8000-00000000000a'),
  ('cb000000-0000-4000-8000-00000000000b'),
  ('cc000000-0000-4000-8000-00000000000c'),
  ('cd000000-0000-4000-8000-00000000000d'),
  ('cf000000-0000-4000-8000-00000000000f'),
  ('f0000000-0000-4000-8000-000000000000');

do $capacity_users$
declare
  user_number integer;
begin
  for user_number in 1..20 loop
    insert into auth.users (id)
    values ((
      'f1000000-0000-4000-8000-'
      || lpad(user_number::text, 12, '0')
    )::uuid);
  end loop;
end;
$capacity_users$;

insert into public.rooms (
  id, host_user_id, code, status
) values (
  'ce000000-0000-4000-8000-00000000000e',
  'c1000000-0000-4000-8000-000000000001',
  'UNCD22',
  'open'
);
insert into public.participants (
  room_id, user_id, nickname, nickname_key, role
) values (
  'ce000000-0000-4000-8000-00000000000e',
  'c1000000-0000-4000-8000-000000000001',
  'Host',
  'host',
  'host'
);

create function pg_temp.join_room_as(
  p_user_id uuid,
  p_invite_token text,
  p_nickname text,
  p_nickname_key text,
  p_room_code text
)
returns table (
  room_id uuid,
  participant_id uuid,
  member_joined boolean,
  room_version bigint
)
language plpgsql
set search_path = ''
as $$
begin
  perform pg_catalog.set_config(
    'request.jwt.claim.sub', p_user_id::text, true
  );
  return query
  select *
  from public.join_room(
    p_invite_token,
    p_nickname,
    p_nickname_key,
    p_room_code
  );
end;
$$;

set local role authenticated;
select lives_ok(
  $$select * from pg_temp.join_room_as(
    'ca000000-0000-4000-8000-00000000000a', null, '✈️', '✈️', 'UNCD22'
  )$$,
  'emoji plus a variation selector remains visible'
);

select lives_ok(
  format(
    'select * from pg_temp.join_room_as(%L::uuid, null, %L, %L, %L)',
    'cb000000-0000-4000-8000-00000000000b',
    'A' || repeat('️', 511),
    'a' || repeat('️', 511),
    'UNCD22'
  ),
  'a visible nickname at the 512 UTF-16 code-unit transport bound is accepted'
);

select throws_ok(
  format(
    'select * from pg_temp.join_room_as(%L::uuid, null, %L, %L, %L)',
    'c4000000-0000-4000-8000-000000000004',
    repeat(' ', 512) || 'A',
    'a',
    'UNCD22'
  ),
  'P1004',
  'invalid credential',
  'raw nickname input over 512 UTF-16 code units is rejected before trimming'
);

select throws_ok(
  format(
    'select * from pg_temp.join_room_as(%L::uuid, null, %L, %L, %L)',
    'c4000000-0000-4000-8000-000000000004',
    'Amy',
    repeat(' ', 2048) || 'amy',
    'UNCD22'
  ),
  'P1004',
  'invalid credential',
  'raw supplied nickname key over 2048 UTF-16 code units is rejected before normalization'
);
select throws_ok(
  format(
    'select * from pg_temp.join_room_as(%L::uuid, null, %L, %L, %L)',
    'c4000000-0000-4000-8000-000000000004',
    'Amy',
    repeat('界', 1366),
    'UNCD22'
  ),
  'P1004',
  'invalid credential',
  'raw supplied nickname key over 4096 bytes is rejected before normalization'
);
select throws_ok(
  format(
    'select * from pg_temp.join_room_as(%L::uuid, null, %L, %L, %L)',
    'c4000000-0000-4000-8000-000000000004',
    'A' || repeat('️', 512),
    'a' || repeat('️', 512),
    'UNCD22'
  ),
  'P1004',
  'invalid credential',
  'a nickname over 512 UTF-16 code units is rejected'
);
select throws_ok(
  $$select * from pg_temp.join_room_as(
    'c4000000-0000-4000-8000-000000000004', null, '️', '️', 'UNCD22'
  )$$,
  'P1004',
  'invalid credential',
  'a variation-selector-only nickname is rejected'
);
select throws_ok(
  $$select * from pg_temp.join_room_as(
    'c4000000-0000-4000-8000-000000000004', null, '‍', '‍', 'UNCD22'
  )$$,
  'P1004',
  'invalid credential',
  'a ZWJ-only nickname is rejected'
);
select throws_ok(
  $$select * from pg_temp.join_room_as(
    'c4000000-0000-4000-8000-000000000004', null, '​', '​', 'UNCD22'
  )$$,
  'P1004',
  'invalid credential',
  'a ZERO WIDTH SPACE-only nickname is rejected'
);
select throws_ok(
  $$select * from pg_temp.join_room_as(
    'c4000000-0000-4000-8000-000000000004', null, '⁠', '⁠', 'UNCD22'
  )$$,
  'P1004',
  'invalid credential',
  'a WORD JOINER-only nickname is rejected'
);
select throws_ok(
  $$select * from pg_temp.join_room_as(
    'c4000000-0000-4000-8000-000000000004', null, '⁦Amy', '⁦amy', 'UNCD22'
  )$$,
  'P1004',
  'invalid credential',
  'a leading bidi isolate is rejected beside visible text'
);
select throws_ok(
  $$select * from pg_temp.join_room_as(
    'c4000000-0000-4000-8000-000000000004', null, 'Am‮y', 'am‮y', 'UNCD22'
  )$$,
  'P1004',
  'invalid credential',
  'an embedded bidi override is rejected beside visible text'
);
select throws_ok(
  $$select * from pg_temp.join_room_as(
    'c4000000-0000-4000-8000-000000000004', null, 'Amy؜', 'amy؜', 'UNCD22'
  )$$,
  'P1004',
  'invalid credential',
  'a trailing bidi mark is rejected beside visible text'
);

select lives_ok(
  $$select * from pg_temp.join_room_as(
    'cc000000-0000-4000-8000-00000000000c', null, 'Ａｍｙ', 'amy', 'UNCD22'
  )$$,
  'a supplied key matching NFKC plus lowercase normalization is accepted'
);

select lives_ok(
  format(
    'select * from pg_temp.join_room_as(%L::uuid, null, %L, %L, %L)',
    'c8000000-0000-4000-8000-000000000008',
    repeat('A', 20),
    repeat('a', 20),
    'UNCD22'
  ),
  'twenty ASCII graphemes are accepted by the database boundary'
);
select throws_ok(
  format(
    'select * from pg_temp.join_room_as(%L::uuid, null, %L, %L, %L)',
    'c4000000-0000-4000-8000-000000000004',
    repeat('A', 21),
    repeat('a', 21),
    'UNCD22'
  ),
  'P1004',
  'invalid credential',
  'twenty-one ASCII graphemes are rejected by the database boundary'
);
select lives_ok(
  format(
    'select * from pg_temp.join_room_as(%L::uuid, null, %L, %L, %L)',
    'c9000000-0000-4000-8000-000000000009',
    repeat('✈️', 20),
    repeat('✈️', 20),
    'UNCD22'
  ),
  'twenty emoji variation-selector graphemes are accepted'
);
select throws_ok(
  format(
    'select * from pg_temp.join_room_as(%L::uuid, null, %L, %L, %L)',
    'c4000000-0000-4000-8000-000000000004',
    repeat('✈️', 21),
    repeat('✈️', 21),
    'UNCD22'
  ),
  'P1004',
  'invalid credential',
  'twenty-one emoji variation-selector graphemes are rejected'
);
select lives_ok(
  format(
    'select * from pg_temp.join_room_as(%L::uuid, null, %L, %L, %L)',
    'cf000000-0000-4000-8000-00000000000f',
    repeat('é', 20),
    repeat('é', 20),
    'UNCD22'
  ),
  'twenty combining-mark graphemes are accepted'
);
select throws_ok(
  format(
    'select * from pg_temp.join_room_as(%L::uuid, null, %L, %L, %L)',
    'c4000000-0000-4000-8000-000000000004',
    repeat('é', 21),
    repeat('é', 21),
    'UNCD22'
  ),
  'P1004',
  'invalid credential',
  'twenty-one combining-mark graphemes are rejected'
);
select lives_ok(
  format(
    'select * from pg_temp.join_room_as(%L::uuid, null, %L, %L, %L)',
    'c6000000-0000-4000-8000-000000000006',
    repeat('👨‍👩‍👧‍👦', 20),
    repeat('👨‍👩‍👧‍👦', 20),
    'UNCD22'
  ),
  'twenty emoji family ZWJ graphemes are accepted'
);
select throws_ok(
  format(
    'select * from pg_temp.join_room_as(%L::uuid, null, %L, %L, %L)',
    'c4000000-0000-4000-8000-000000000004',
    repeat('👨‍👩‍👧‍👦', 21),
    repeat('👨‍👩‍👧‍👦', 21),
    'UNCD22'
  ),
  'P1004',
  'invalid credential',
  'twenty-one emoji family ZWJ graphemes are rejected'
);
reset role;
select ok(
  (
    select nickname = 'Ａｍｙ' and nickname_key = 'amy'
    from public.participants
    where room_id = 'ce000000-0000-4000-8000-00000000000e'
      and user_id = 'cc000000-0000-4000-8000-00000000000c'
  ),
  'nickname display and NFKC/lower collision key stay consistent with C1'
);

set local role authenticated;
select lives_ok(
  format(
    'select * from pg_temp.join_room_as(%L::uuid, null, %L, %L, %L)',
    'cd000000-0000-4000-8000-00000000000d',
    'ﷺ' || repeat('️', 511),
    normalize('ﷺ', NFKC) || repeat('️', 511),
    'UNCD22'
  ),
  'NFKC key expansion still fits storage at the C1 transport boundary'
);
reset role;

delete from public.rooms
where id = 'ce000000-0000-4000-8000-00000000000e';

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  'c1000000-0000-4000-8000-000000000001',
  true
);
select set_config('test.join_room_id', public.create_room()::text, true);
reset role;

select ok(
  (
    select count(*) = 1
      and bool_and(role = 'host')
      and bool_and(user_id = 'c1000000-0000-4000-8000-000000000001')
    from public.participants
    where room_id = current_setting('test.join_room_id')::uuid
  ),
  'future create_room creates exactly one host participant atomically'
);

update public.rooms
set status = 'open',
    invite_token_hash = extensions.digest('join-token-secret', 'sha256')
where id = current_setting('test.join_room_id')::uuid;
select set_config(
  'test.join_room_code',
  (
    select code
    from public.rooms
    where id = current_setting('test.join_room_id')::uuid
  ),
  true
);

set local role authenticated;
select set_config(
  'test.guest_a_join_result',
  (
    select pg_catalog.to_jsonb(join_result)::text
    from pg_temp.join_room_as(
      'c2000000-0000-4000-8000-000000000002',
      'join-token-secret',
      ' Alice ',
      'alice',
      null
    ) as join_result
  ),
  true
);
select set_config(
  'test.guest_a_participant_id',
  current_setting('test.guest_a_join_result')::jsonb ->> 'participant_id',
  true
);
reset role;
select ok(
  (
    select room_id = current_setting('test.join_room_id')::uuid
      and id = current_setting('test.guest_a_participant_id')::uuid
      and nickname = 'Alice'
      and nickname_key = 'alice'
      and user_id = 'c2000000-0000-4000-8000-000000000002'
      and role = 'guest'
    from public.participants
    where id = current_setting('test.guest_a_participant_id')::uuid
  ),
  'join by raw invite token stores only the canonical participant'
);
select ok(
  (current_setting('test.guest_a_join_result')::jsonb ->> 'member_joined')::boolean
  and (current_setting('test.guest_a_join_result')::jsonb ->> 'room_version')::bigint = 2
  and (
    select version = 2
    from public.rooms
    where id = current_setting('test.join_room_id')::uuid
  ),
  'a first join atomically increments and returns the room version'
);

select ok(
  (
    select invite_token_hash = extensions.digest('join-token-secret', 'sha256')
      and to_jsonb(rooms)::text not like '%join-token-secret%'
    from public.rooms
    where id = current_setting('test.join_room_id')::uuid
  ),
  'the raw invite token is verified by digest and never persisted'
);

set local role authenticated;
select results_eq(
  $$
    select room_id, participant_id, member_joined, room_version
    from pg_temp.join_room_as(
      'c2000000-0000-4000-8000-000000000002',
      'join-token-secret',
      'Alice',
      'alice',
      null
    )
  $$,
  format(
    $$ values (%L::uuid, %L::uuid, false, 2::bigint) $$,
    current_setting('test.join_room_id'),
    current_setting('test.guest_a_participant_id')
  ),
  'same room and user restores the existing participant without a new slot'
);
reset role;
select is(
  (
    select version
    from public.rooms
    where id = current_setting('test.join_room_id')::uuid
  ),
  2::bigint,
  'restoring an existing participant does not increment room version'
);

update public.rooms
set status = 'locked'
where id = current_setting('test.join_room_id')::uuid;
set local role authenticated;
select throws_ok(
  $$
    select * from pg_temp.join_room_as(
      'c2000000-0000-4000-8000-000000000002',
      'join-token-secret',
      'Alice',
      'alice',
      null
    )
  $$,
  'P1003',
  'room unavailable',
  'an existing participant cannot restore a locked room'
);

reset role;
update public.rooms
set status = 'open',
    expires_at = now() - interval '1 second'
where id = current_setting('test.join_room_id')::uuid;
set local role authenticated;
select throws_ok(
  $$
    select * from pg_temp.join_room_as(
      'c2000000-0000-4000-8000-000000000002',
      'join-token-secret',
      'Alice',
      'alice',
      null
    )
  $$,
  'P1003',
  'room unavailable',
  'an existing participant cannot restore an expired room'
);

reset role;
update public.rooms
set expires_at = now() + interval '7 days'
where id = current_setting('test.join_room_id')::uuid;
set local role authenticated;

select set_config(
  'test.guest_b_participant_id',
  (
    select participant_id::text
    from pg_temp.join_room_as(
      'c3000000-0000-4000-8000-000000000003',
      null,
      'Bob',
      'bob',
      lower(current_setting('test.join_room_code'))
    )
  ),
  true
);
reset role;
select ok(
  (
    select room_id = current_setting('test.join_room_id')::uuid
      and nickname = 'Bob'
    from public.participants
    where id = current_setting('test.guest_b_participant_id')::uuid
  ),
  'join by normalized room code succeeds'
);

set local role authenticated;
select throws_ok(
  $$select * from pg_temp.join_room_as(
    'c4000000-0000-4000-8000-000000000004', null, 'Carol', 'carol', null
  )$$,
  'P1004',
  'invalid credential',
  'join requires one credential instead of none'
);
select throws_ok(
  format(
    $$
      select * from pg_temp.join_room_as(
        'c4000000-0000-4000-8000-000000000004',
        'join-token-secret', 'Carol', 'carol', %L
      )
    $$,
    current_setting('test.join_room_code')
  ),
  'P1004',
  'invalid credential',
  'join requires one credential instead of both'
);
select throws_ok(
  format(
    $$select * from pg_temp.join_room_as(
      'c4000000-0000-4000-8000-000000000004', null, 'Carol', 'not-carol', %L
    )$$,
    current_setting('test.join_room_code')
  ),
  'P1004',
  'invalid credential',
  'join independently rejects a mismatched nickname key'
);
select throws_ok(
  $$select * from pg_temp.join_room_as(
    'c4000000-0000-4000-8000-000000000004', null, 'Carol', 'carol', 'IIIIII'
  )$$,
  'P1004',
  'invalid credential',
  'join returns the fixed invalid-credential contract for an invalid code'
);
select throws_ok(
  format(
    $$select * from pg_temp.join_room_as(
      'c4000000-0000-4000-8000-000000000004', null, 'ALICE', 'alice', %L
    )$$,
    current_setting('test.join_room_code')
  ),
  'P1001',
  'nickname taken',
  'normalized nickname uniqueness rejects case collisions'
);
reset role;

insert into public.rooms (
  id, host_user_id, code, status, invite_token_hash
) values (
  'c7000000-0000-4000-8000-000000000007',
  'c1000000-0000-4000-8000-000000000001',
  'C7DRFT',
  'draft',
  extensions.digest('draft-token-secret', 'sha256')
);
insert into public.participants (
  room_id, user_id, nickname, nickname_key, role
) values (
  'c7000000-0000-4000-8000-000000000007',
  'c1000000-0000-4000-8000-000000000001',
  'Host',
  'host',
  'host'
);

set local role authenticated;
select throws_ok(
  $$select * from pg_temp.join_room_as(
    'c5000000-0000-4000-8000-000000000005',
    'draft-token-secret',
    'Dana',
    'dana',
    null
  )$$,
  'P1003',
  'room unavailable',
  'a non-open room returns the fixed unavailable contract for a new member'
);
reset role;

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  'f0000000-0000-4000-8000-000000000000',
  true
);
select set_config('test.capacity_room_id', public.create_room()::text, true);
reset role;
update public.rooms
set status = 'open'
where id = current_setting('test.capacity_room_id')::uuid;
select set_config(
  'test.capacity_room_code',
  (
    select code
    from public.rooms
    where id = current_setting('test.capacity_room_id')::uuid
  ),
  true
);

set local role authenticated;
do $fill_capacity$
declare
  user_number integer;
begin
  for user_number in 1..19 loop
    perform *
    from pg_temp.join_room_as(
      (
        'f1000000-0000-4000-8000-'
        || lpad(user_number::text, 12, '0')
      )::uuid,
      null,
      'Guest ' || user_number,
      'guest ' || user_number,
      current_setting('test.capacity_room_code')
    );
  end loop;
end;
$fill_capacity$;
reset role;

select is(
  (
    select count(*)
    from public.participants
    where room_id = current_setting('test.capacity_room_id')::uuid
  ),
  20::bigint,
  'the twentieth participant is accepted atomically'
);

set local role authenticated;
select throws_ok(
  format(
    $$select * from pg_temp.join_room_as(
      'f1000000-0000-4000-8000-000000000020', null, 'Guest 20', 'guest 20', %L
    )$$,
    current_setting('test.capacity_room_code')
  ),
  'P1002',
  'room full',
  'the twenty-first participant receives the fixed room-full contract'
);
reset role;

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  'c2000000-0000-4000-8000-000000000002',
  true
);
select is(
  (
    select count(id)
    from public.participants
    where room_id = current_setting('test.join_room_id')::uuid
  ),
  3::bigint,
  'a member can select safe participant columns for the room'
);
select throws_ok(
  format(
    'select user_id from public.participants where room_id = %L::uuid',
    current_setting('test.join_room_id')
  ),
  '42501',
  'permission denied for table participants',
  'a member cannot select participant auth ids'
);

select set_config(
  'request.jwt.claim.sub',
  'c6000000-0000-4000-8000-000000000006',
  true
);
select is(
  (
    select count(id)
    from public.participants
    where room_id = current_setting('test.join_room_id')::uuid
  ),
  0::bigint,
  'an authenticated outsider cannot select room participants'
);
select throws_ok(
  format(
    $$
      insert into public.participants (
        room_id, user_id, nickname, nickname_key, role
      ) values (
        %L::uuid,
        'c6000000-0000-4000-8000-000000000006',
        'Bypass',
        'bypass',
        'guest'
      )
    $$,
    current_setting('test.join_room_id')
  ),
  '42501',
  'permission denied for table participants',
  'browser users cannot directly insert participants'
);
select throws_ok(
  format(
    $$
      insert into public.order_lines (
        room_id,
        participant_id,
        item_id,
        option_signature,
        quantity,
        unit_price_twd
      ) values (
        %L::uuid,
        %L::uuid,
        'c8000000-0000-4000-8000-000000000008',
        repeat('0', 64),
        1,
        0
      )
    $$,
    current_setting('test.join_room_id'),
    current_setting('test.guest_a_participant_id')
  ),
  '42501',
  'permission denied for table order_lines',
  'browser users cannot directly insert order lines'
);
reset role;

insert into public.categories (id, room_id, name, position)
values
  (
    'd1000000-0000-4000-8000-000000000001',
    current_setting('test.join_room_id')::uuid,
    '主餐',
    0
  ),
  (
    'd2000000-0000-4000-8000-000000000002',
    'c7000000-0000-4000-8000-000000000007',
    '跨房菜單',
    0
  );

insert into public.menu_items (
  id, room_id, category_id, name, base_price_twd, position
)
values
  (
    'd3000000-0000-4000-8000-000000000003',
    current_setting('test.join_room_id')::uuid,
    'd1000000-0000-4000-8000-000000000001',
    '牛肉麵',
    100,
    0
  ),
  (
    'd4000000-0000-4000-8000-000000000004',
    current_setting('test.join_room_id')::uuid,
    'd1000000-0000-4000-8000-000000000001',
    '水餃',
    80,
    1
  ),
  (
    'd5000000-0000-4000-8000-000000000005',
    'c7000000-0000-4000-8000-000000000007',
    'd2000000-0000-4000-8000-000000000002',
    '跨房品項',
    50,
    0
  );

insert into public.option_groups (
  id, room_id, menu_item_id, name, min_select, max_select, position
)
values
  (
    'd6000000-0000-4000-8000-000000000006',
    current_setting('test.join_room_id')::uuid,
    'd3000000-0000-4000-8000-000000000003',
    '麵量',
    1,
    1,
    0
  ),
  (
    'd7000000-0000-4000-8000-000000000007',
    current_setting('test.join_room_id')::uuid,
    'd3000000-0000-4000-8000-000000000003',
    '加料',
    0,
    1,
    1
  ),
  (
    'd8000000-0000-4000-8000-000000000008',
    current_setting('test.join_room_id')::uuid,
    'd4000000-0000-4000-8000-000000000004',
    '水餃口味',
    0,
    1,
    0
  ),
  (
    'd9000000-0000-4000-8000-000000000009',
    'c7000000-0000-4000-8000-000000000007',
    'd5000000-0000-4000-8000-000000000005',
    '跨房選項群',
    0,
    1,
    0
  );

insert into public.menu_options (
  id, room_id, option_group_id, name, price_delta_twd, position
)
values
  (
    'da000000-0000-4000-8000-00000000000a',
    current_setting('test.join_room_id')::uuid,
    'd6000000-0000-4000-8000-000000000006',
    '正常',
    10,
    0
  ),
  (
    'db000000-0000-4000-8000-00000000000b',
    current_setting('test.join_room_id')::uuid,
    'd6000000-0000-4000-8000-000000000006',
    '加麵',
    20,
    1
  ),
  (
    'dc000000-0000-4000-8000-00000000000c',
    current_setting('test.join_room_id')::uuid,
    'd7000000-0000-4000-8000-000000000007',
    '加蛋',
    5,
    0
  ),
  (
    'dd000000-0000-4000-8000-00000000000d',
    current_setting('test.join_room_id')::uuid,
    'd7000000-0000-4000-8000-000000000007',
    '加肉',
    30,
    1
  ),
  (
    'de000000-0000-4000-8000-00000000000e',
    current_setting('test.join_room_id')::uuid,
    'd8000000-0000-4000-8000-000000000008',
    '韭菜',
    0,
    0
  ),
  (
    'df000000-0000-4000-8000-00000000000f',
    'c7000000-0000-4000-8000-000000000007',
    'd9000000-0000-4000-8000-000000000009',
    '跨房選項',
    1,
    0
  );

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  'c2000000-0000-4000-8000-000000000002',
  true
);
select set_config(
  'test.first_order_result',
  public.upsert_order_line(
    current_setting('test.join_room_id')::uuid,
    'd3000000-0000-4000-8000-000000000003',
    array[
      'da000000-0000-4000-8000-00000000000a'::uuid,
      'dc000000-0000-4000-8000-00000000000c'::uuid
    ],
    2,
    0,
    'e1000000-0000-4000-8000-000000000001'
  )::text,
  true
);
select ok(
  current_setting('test.first_order_result')::jsonb @> '{
    "outcome":"upserted",
    "line":{"quantity":2,"unitPriceTwd":115,"version":1}
  }'::jsonb,
  'a valid required plus optional selection uses the trusted DB price'
);
select is(
  current_setting('test.first_order_result')::jsonb
    #>> '{line,optionSignature}',
  (
    select pg_catalog.encode(extensions.digest(
      pg_catalog.string_agg(option_id::text, ',' order by option_id),
      'sha256'
    ), 'hex')
    from pg_catalog.unnest(array[
      'da000000-0000-4000-8000-00000000000a'::uuid,
      'dc000000-0000-4000-8000-00000000000c'::uuid
    ]) as selected(option_id)
  ),
  'the option signature is deterministic and computed by the database'
);
select is(
  pg_catalog.jsonb_array_length(
    current_setting('test.first_order_result')::jsonb #> '{line,options}'
  ),
  2,
  'the trusted result contains normalized canonical option rows'
);
reset role;

select ok(
  (
    select quantity = 2
      and unit_price_twd = 115
      and version = 1
      and option_signature = (
        current_setting('test.first_order_result')::jsonb
          #>> '{line,optionSignature}'
      )
    from public.order_lines
    where id = (
      current_setting('test.first_order_result')::jsonb
        #>> '{line,id}'
    )::uuid
  ),
  'the relational order line persists only canonical quantity, price, and signature'
);

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  'c2000000-0000-4000-8000-000000000002',
  true
);
select set_config(
  'test.second_order_result',
  public.upsert_order_line(
    current_setting('test.join_room_id')::uuid,
    'd3000000-0000-4000-8000-000000000003',
    array[
      'dc000000-0000-4000-8000-00000000000c'::uuid,
      'da000000-0000-4000-8000-00000000000a'::uuid
    ],
    3,
    1,
    'e2000000-0000-4000-8000-000000000002'
  )::text,
  true
);
select ok(
  current_setting('test.second_order_result')::jsonb #>> '{line,id}'
    = current_setting('test.first_order_result')::jsonb #>> '{line,id}'
  and current_setting('test.second_order_result')::jsonb
    #>> '{line,version}' = '2',
  'the same canonical option set targets and versions the existing line'
);
reset role;

select is(
  (
    select count(*)
    from public.order_lines
    where participant_id = current_setting('test.guest_a_participant_id')::uuid
      and item_id = 'd3000000-0000-4000-8000-000000000003'
      and option_signature = (
        current_setting('test.first_order_result')::jsonb
          #>> '{line,optionSignature}'
      )
  ),
  1::bigint,
  'reordered option input cannot create a duplicate target line'
);

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  'c2000000-0000-4000-8000-000000000002',
  true
);
select is(
  public.upsert_order_line(
    current_setting('test.join_room_id')::uuid,
    'd3000000-0000-4000-8000-000000000003',
    array[
      'dc000000-0000-4000-8000-00000000000c'::uuid,
      'da000000-0000-4000-8000-00000000000a'::uuid
    ],
    3,
    1,
    'e2000000-0000-4000-8000-000000000002'
  ),
  current_setting('test.second_order_result')::jsonb,
  'an exact mutation replay returns the original trusted result'
);
reset role;

select ok(
  (
    select version = 2 and quantity = 3
    from public.order_lines
    where id = (
      current_setting('test.second_order_result')::jsonb
        #>> '{line,id}'
    )::uuid
  ),
  'an exact replay performs no second write or version increment'
);
select ok(
  (
    select count(*) = 2
      and bool_and(status = 'applied')
      and bool_and(jsonb_typeof(result) = 'object')
    from public.order_mutations
    where participant_id = current_setting('test.guest_a_participant_id')::uuid
  )
  and (
    select result = current_setting('test.second_order_result')::jsonb
    from public.order_mutations
    where participant_id = current_setting('test.guest_a_participant_id')::uuid
      and mutation_id = 'e2000000-0000-4000-8000-000000000002'
  ),
  'durable mutation rows preserve one safe canonical replay result'
);

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  'c2000000-0000-4000-8000-000000000002',
  true
);
select set_config(
  'test.stale_upsert_result',
  public.upsert_order_line(
    current_setting('test.join_room_id')::uuid,
    'd3000000-0000-4000-8000-000000000003',
    array[
      'da000000-0000-4000-8000-00000000000a'::uuid,
      'dc000000-0000-4000-8000-00000000000c'::uuid
    ],
    4,
    1,
    'e3000000-0000-4000-8000-000000000003'
  )::text,
  true
);
select ok(
  current_setting('test.stale_upsert_result')::jsonb @> '{
    "outcome":"stale",
    "line":{
      "quantity":3,
      "unitPriceTwd":115,
      "version":2,
      "options":[
        {
          "optionGroupId":"d6000000-0000-4000-8000-000000000006",
          "optionId":"da000000-0000-4000-8000-00000000000a"
        },
        {
          "optionGroupId":"d7000000-0000-4000-8000-000000000007",
          "optionId":"dc000000-0000-4000-8000-00000000000c"
        }
      ]
    }
  }'::jsonb
  and current_setting('test.stale_upsert_result')::jsonb #>> '{line,id}'
    = current_setting('test.second_order_result')::jsonb #>> '{line,id}',
  'a stale upsert returns the fresh trusted line without overwriting it'
);
select throws_ok(
  format(
    $$
      select public.upsert_order_line(
        %L::uuid,
        'd3000000-0000-4000-8000-000000000003',
        array[
          'da000000-0000-4000-8000-00000000000a'::uuid,
          'da000000-0000-4000-8000-00000000000a'::uuid
        ],
        1,
        0,
        'e4000000-0000-4000-8000-000000000004'
      )
    $$,
    current_setting('test.join_room_id')
  ),
  'P2004',
  'invalid order selection',
  'duplicate selected option ids are rejected'
);
select throws_ok(
  format(
    $$
      select public.upsert_order_line(
        %L::uuid,
        'd3000000-0000-4000-8000-000000000003',
        array['ee000000-0000-4000-8000-00000000000e'::uuid],
        1,
        0,
        'e5000000-0000-4000-8000-000000000005'
      )
    $$,
    current_setting('test.join_room_id')
  ),
  'P2004',
  'invalid order selection',
  'unknown option ids are rejected'
);
select throws_ok(
  format(
    $$
      select public.upsert_order_line(
        %L::uuid,
        'd3000000-0000-4000-8000-000000000003',
        array['de000000-0000-4000-8000-00000000000e'::uuid],
        1,
        0,
        'e6000000-0000-4000-8000-000000000006'
      )
    $$,
    current_setting('test.join_room_id')
  ),
  'P2004',
  'invalid order selection',
  'an option from another item is rejected'
);
select throws_ok(
  format(
    $$
      select public.upsert_order_line(
        %L::uuid,
        'd3000000-0000-4000-8000-000000000003',
        array['df000000-0000-4000-8000-00000000000f'::uuid],
        1,
        0,
        'e7000000-0000-4000-8000-000000000007'
      )
    $$,
    current_setting('test.join_room_id')
  ),
  'P2004',
  'invalid order selection',
  'an option from another room is rejected'
);
select throws_ok(
  format(
    $$
      select public.upsert_order_line(
        %L::uuid,
        'd3000000-0000-4000-8000-000000000003',
        '{}'::uuid[],
        1,
        0,
        'e8000000-0000-4000-8000-000000000008'
      )
    $$,
    current_setting('test.join_room_id')
  ),
  'P2004',
  'invalid order selection',
  'a required option group cannot be omitted'
);
select throws_ok(
  format(
    $$
      select public.upsert_order_line(
        %L::uuid,
        'd3000000-0000-4000-8000-000000000003',
        array[
          'da000000-0000-4000-8000-00000000000a'::uuid,
          'dc000000-0000-4000-8000-00000000000c'::uuid,
          'dd000000-0000-4000-8000-00000000000d'::uuid
        ],
        1,
        0,
        'e9000000-0000-4000-8000-000000000009'
      )
    $$,
    current_setting('test.join_room_id')
  ),
  'P2004',
  'invalid order selection',
  'an option group maximum cannot be exceeded'
);
select throws_ok(
  format(
    $$
      select public.upsert_order_line(
        %L::uuid,
        'd3000000-0000-4000-8000-000000000003',
        array['da000000-0000-4000-8000-00000000000a'::uuid],
        0,
        0,
        'ea000000-0000-4000-8000-00000000000a'
      )
    $$,
    current_setting('test.join_room_id')
  ),
  'P2005',
  'invalid quantity',
  'quantity zero is rejected by the RPC boundary'
);
select throws_ok(
  format(
    $$
      select public.upsert_order_line(
        %L::uuid,
        'd3000000-0000-4000-8000-000000000003',
        array['da000000-0000-4000-8000-00000000000a'::uuid],
        100,
        0,
        'eb000000-0000-4000-8000-00000000000b'
      )
    $$,
    current_setting('test.join_room_id')
  ),
  'P2005',
  'invalid quantity',
  'quantity one hundred is rejected by the RPC boundary'
);
select set_config(
  'test.required_only_result',
  public.upsert_order_line(
    current_setting('test.join_room_id')::uuid,
    'd3000000-0000-4000-8000-000000000003',
    array['db000000-0000-4000-8000-00000000000b'::uuid],
    1,
    0,
    'ec000000-0000-4000-8000-00000000000c'
  )::text,
  true
);
select ok(
  current_setting('test.required_only_result')::jsonb @> '{
    "line":{"quantity":1,"unitPriceTwd":120,"version":1}
  }'::jsonb
  and pg_catalog.jsonb_array_length(
    current_setting('test.required_only_result')::jsonb #> '{line,options}'
  ) = 1,
  'an optional group may be omitted while required bounds still hold'
);

select set_config(
  'test.stale_delete_result',
  public.delete_order_line(
    current_setting('test.join_room_id')::uuid,
    (current_setting('test.first_order_result')::jsonb #>> '{line,id}')::uuid,
    1,
    'ed000000-0000-4000-8000-00000000000d'
  )::text,
  true
);
select ok(
  current_setting('test.stale_delete_result')::jsonb @> '{
    "outcome":"stale",
    "line":{
      "quantity":3,
      "unitPriceTwd":115,
      "version":2,
      "options":[
        {
          "optionGroupId":"d6000000-0000-4000-8000-000000000006",
          "optionId":"da000000-0000-4000-8000-00000000000a"
        },
        {
          "optionGroupId":"d7000000-0000-4000-8000-000000000007",
          "optionId":"dc000000-0000-4000-8000-00000000000c"
        }
      ]
    }
  }'::jsonb
  and current_setting('test.stale_delete_result')::jsonb #>> '{line,id}'
    = current_setting('test.second_order_result')::jsonb #>> '{line,id}',
  'a stale delete returns the fresh trusted line without deleting it'
);

select set_config(
  'request.jwt.claim.sub',
  'c3000000-0000-4000-8000-000000000003',
  true
);
select is(
  (
    select count(id)
    from public.order_lines
    where room_id = current_setting('test.join_room_id')::uuid
  ),
  2::bigint,
  'another room member can read trusted order lines'
);
select throws_ok(
  format(
    $$
      select public.delete_order_line(
        %L::uuid,
        %L::uuid,
        2,
        'ed000000-0000-4000-8000-00000000000d'
      )
    $$,
    current_setting('test.join_room_id'),
    current_setting('test.first_order_result')::jsonb #>> '{line,id}'
  ),
  'P2007',
  'order ownership required',
  'another member cannot mutate an order line they do not own'
);
reset role;

insert into public.published_menu_snapshots (
  room_id, menu_version, snapshot
) values (
  current_setting('test.join_room_id')::uuid,
  1,
  pg_catalog.jsonb_build_object(
    'schemaVersion', 1,
    'roomId', current_setting('test.join_room_id'),
    'version', 1,
    'status', 'open',
    'categories', pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'id', 'd1000000-0000-4000-8000-000000000001',
        'name', '主餐',
        'position', 0,
        'items', '[]'::jsonb
      )
    )
  )
);

insert into public.room_notices (
  id, room_id, notice_type, affected_participant_id, payload
)
values
  (
    'a1000000-0000-4000-8000-000000000001',
    current_setting('test.join_room_id')::uuid,
    'order_cancelled',
    null,
    '{"reason":"restaurant_closed"}'::jsonb
  ),
  (
    'a2000000-0000-4000-8000-000000000002',
    current_setting('test.join_room_id')::uuid,
    'price_changed',
    current_setting('test.guest_a_participant_id')::uuid,
    '{"unitPriceTwd":115}'::jsonb
  ),
  (
    'a3000000-0000-4000-8000-000000000003',
    current_setting('test.join_room_id')::uuid,
    'price_changed',
    current_setting('test.guest_b_participant_id')::uuid,
    '{"unitPriceTwd":80}'::jsonb
  );

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  'c2000000-0000-4000-8000-000000000002',
  true
);
select set_config(
  'test.room_snapshot',
  public.room_snapshot(current_setting('test.join_room_id')::uuid)::text,
  true
);
select ok(
  current_setting('test.room_snapshot')::jsonb @> pg_catalog.jsonb_build_object(
    'schemaVersion', 1,
    'room', pg_catalog.jsonb_build_object(
      'id', current_setting('test.join_room_id')::uuid,
      'status', 'open',
      'version', 6,
      'menuVersion', 1
    ),
    'currentParticipantId',
      current_setting('test.guest_a_participant_id')::uuid
  )
  and pg_catalog.jsonb_array_length(
    current_setting('test.room_snapshot')::jsonb->'participants'
  ) = 3
  and pg_catalog.jsonb_array_length(
    current_setting('test.room_snapshot')::jsonb->'orderLines'
  ) = 2
  and current_setting('test.room_snapshot')::jsonb
    #>> '{menu,categories,0,name}' = '主餐',
  'a member snapshot combines safe room, immutable menu, members, and orders'
);
select ok(
  current_setting('test.room_snapshot') not like '%join-token-secret%'
  and current_setting('test.room_snapshot')
    not like '%c1000000-0000-4000-8000-000000000001%'
  and current_setting('test.room_snapshot')
    not like '%c2000000-0000-4000-8000-000000000002%'
  and current_setting('test.room_snapshot')
    not like '%c3000000-0000-4000-8000-000000000003%'
  and lower(current_setting('test.room_snapshot')) not like '%invite%'
  and lower(current_setting('test.room_snapshot')) not like '%user_id%'
  and lower(current_setting('test.room_snapshot')) not like '%nickname_key%'
  and lower(current_setting('test.room_snapshot')) not like '%recognition%'
  and lower(current_setting('test.room_snapshot')) not like '%job%'
  and lower(current_setting('test.room_snapshot')) not like '%image%'
  and lower(current_setting('test.room_snapshot')) not like '%storage%'
  and lower(current_setting('test.room_snapshot')) not like '%hash%'
  and lower(current_setting('test.room_snapshot')) not like '%token%'
  ,
  'snapshot JSON contains no tokens, hashes, auth ids, jobs, images, or storage data'
);
select is(
  (
    select pg_catalog.array_agg(value->>'id' order by value->>'id')
    from pg_catalog.jsonb_array_elements(
      current_setting('test.room_snapshot')::jsonb->'notices'
    ) as notice(value)
  ),
  array[
    'a1000000-0000-4000-8000-000000000001',
    'a2000000-0000-4000-8000-000000000002'
  ]::text[],
  'snapshot includes global and current-participant notices only'
);

select set_config(
  'request.jwt.claim.sub',
  'c3000000-0000-4000-8000-000000000003',
  true
);
select is(
  (
    select count(id)
    from public.room_notices
    where room_id = current_setting('test.join_room_id')::uuid
  ),
  2::bigint,
  'notice RLS exposes global and addressed notices to the affected member'
);

select set_config(
  'request.jwt.claim.sub',
  'c6000000-0000-4000-8000-000000000006',
  true
);
select throws_ok(
  format(
    'select public.room_snapshot(%L::uuid)',
    current_setting('test.join_room_id')
  ),
  'P2001',
  'room membership required',
  'an outsider cannot call the room snapshot boundary'
);
select is(
  (
    select count(id)
    from public.room_notices
    where room_id = current_setting('test.join_room_id')::uuid
  ),
  0::bigint,
  'an outsider cannot select any room notices'
);

select set_config(
  'request.jwt.claim.sub',
  'c3000000-0000-4000-8000-000000000003',
  true
);
select throws_ok(
  format(
    'select public.lock_room(%L::uuid, 1)',
    current_setting('test.join_room_id')
  ),
  'P2008',
  'room host required',
  'a guest cannot lock the room'
);

select set_config(
  'request.jwt.claim.sub',
  'c1000000-0000-4000-8000-000000000001',
  true
);
select throws_ok(
  format(
    'select public.lock_room(%L::uuid, 5)',
    current_setting('test.join_room_id')
  ),
  'P2003',
  'stale room version',
  'the host cannot lock with a stale room version'
);
select set_config(
  'test.lock_room_result',
  public.lock_room(
    current_setting('test.join_room_id')::uuid,
    6
  )::text,
  true
);
select ok(
  current_setting('test.lock_room_result')::jsonb
    @> pg_catalog.jsonb_build_object(
      'schemaVersion', 1,
      'room', pg_catalog.jsonb_build_object(
        'id', current_setting('test.join_room_id')::uuid,
        'status', 'locked',
        'version', 7
      ),
      'currentParticipantId',
        (
          select id
          from public.participants
          where room_id = current_setting('test.join_room_id')::uuid
            and role = 'host'
        )
    )
  and pg_catalog.jsonb_array_length(
    current_setting('test.lock_room_result')::jsonb->'orderLines'
  ) = 2
  and (
    current_setting('test.lock_room_result')::jsonb
      #>> '{room,expiresAt}'
  )::timestamptz = (
    current_setting('test.lock_room_result')::jsonb
      #>> '{room,lockedAt}'
  )::timestamptz + interval '24 hours'
  and (
    select status = 'locked'
      and version = 7
      and locked_at is not null
      and expires_at = locked_at + interval '24 hours'
    from public.rooms
    where id = current_setting('test.join_room_id')::uuid
  ),
  'the host atomically locks and returns the final pre-lock orders with a 24-hour expiry'
);

select set_config(
  'request.jwt.claim.sub',
  'c2000000-0000-4000-8000-000000000002',
  true
);
select throws_ok(
  format(
    $$
      select public.upsert_order_line(
        %L::uuid,
        'd3000000-0000-4000-8000-000000000003',
        array['da000000-0000-4000-8000-00000000000a'::uuid],
        4,
        0,
        'a4000000-0000-4000-8000-000000000004'
      )
    $$,
    current_setting('test.join_room_id')
  ),
  'P2002',
  'room is not open',
  'order writes are rejected after the room is locked'
);
reset role;

insert into public.rooms (
  id, host_user_id, code, status
) values (
  'ad000000-0000-4000-8000-00000000000d',
  'c5000000-0000-4000-8000-000000000005',
  'LCKD22',
  'recognizing'
);
insert into public.participants (
  room_id, user_id, nickname, nickname_key, role
) values (
  'ad000000-0000-4000-8000-00000000000d',
  'c5000000-0000-4000-8000-000000000005',
  'Host',
  'host',
  'host'
);
insert into public.categories (
  id, room_id, name, position
) values (
  'ad100000-0000-4000-8000-000000000001',
  'ad000000-0000-4000-8000-00000000000d',
  'Locked Draft',
  0
);
insert into public.menu_items (
  id, room_id, category_id, name, base_price_twd, position
) values (
  'ad200000-0000-4000-8000-000000000002',
  'ad000000-0000-4000-8000-00000000000d',
  'ad100000-0000-4000-8000-000000000001',
  'Locked Draft Item',
  75,
  0
);
insert into public.menu_images (
  id,
  room_id,
  storage_path,
  mime_type,
  byte_size,
  width,
  height,
  position,
  recognition_status
) values (
  'ad300000-0000-4000-8000-000000000003',
  'ad000000-0000-4000-8000-00000000000d',
  'ad000000-0000-4000-8000-00000000000d/ad300000-0000-4000-8000-000000000003',
  'image/webp',
  750000,
  1500,
  1000,
  0,
  'processing'
);
insert into public.recognition_jobs (
  id,
  room_id,
  image_id,
  status,
  processing_token,
  lease_expires_at
) values (
  'ad400000-0000-4000-8000-000000000004',
  'ad000000-0000-4000-8000-00000000000d',
  'ad300000-0000-4000-8000-000000000003',
  'processing',
  'ad500000-0000-4000-8000-000000000005',
  now() + interval '5 minutes'
);

set local role service_role;
select lives_ok(
  $$
    select public.prepare_menu_image_upload(
      'ad000000-0000-4000-8000-00000000000d',
      'c5000000-0000-4000-8000-000000000005',
      'ad600000-0000-4000-8000-000000000006'
    )
  $$,
  'upload preparation remains allowed while a room is recognizing'
);
reset role;
insert into storage.objects (bucket_id, name)
values (
  'menu-images',
  'ad000000-0000-4000-8000-00000000000d/ad600000-0000-4000-8000-000000000006'
) on conflict do nothing;

update public.rooms
set status = 'open'
where id = 'ad000000-0000-4000-8000-00000000000d';
set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  'c5000000-0000-4000-8000-000000000005',
  true
);
select lives_ok(
  $$
    select public.lock_room(
      'ad000000-0000-4000-8000-00000000000d',
      1
    )
  $$,
  'the locked-menu-write fixture is locked through the public RPC'
);
reset role;

select set_config(
  'test.locked_menu_queue_count',
  (select count(*)::text from pgmq."q_menu-recognition"),
  true
);
select set_config(
  'test.locked_menu_draft',
  public.menu_draft_document(
    'ad000000-0000-4000-8000-00000000000d'
  )::text,
  true
);

set local role service_role;
select throws_ok(
  $$
    select public.prepare_menu_image_upload(
      'ad000000-0000-4000-8000-00000000000d',
      'c5000000-0000-4000-8000-000000000005',
      'ad700000-0000-4000-8000-000000000007'
    )
  $$,
  '22023',
  'room does not accept menu writes',
  'upload preparation is rejected after lock_room'
);
select throws_ok(
  $$
    select public.complete_recognition_job(
      'ad400000-0000-4000-8000-000000000004',
      'ad500000-0000-4000-8000-000000000005',
      '{"schemaVersion":1,"categories":[],"warnings":[]}'::jsonb,
      '{"schemaVersion":1,"categories":[],"warnings":[]}'::jsonb
    )
  $$,
  '22023',
  'room does not accept menu writes',
  'recognition completion is rejected after lock_room'
);
select throws_ok(
  $$
    select public.abort_menu_image_upload(
      'ad000000-0000-4000-8000-00000000000d',
      'c5000000-0000-4000-8000-000000000005',
      'ad600000-0000-4000-8000-000000000006'
    )
  $$,
  '22023',
  'room does not accept menu writes',
  'upload abort is rejected after lock_room'
);
select throws_ok(
  $$select * from public.claim_recognition_job(
    'ad400000-0000-4000-8000-000000000004'
  )$$,
  '22023',
  'room does not accept menu writes',
  'recognition claim is rejected after lock_room'
);
select throws_ok(
  $$
    select public.fail_recognition_job(
      'ad400000-0000-4000-8000-000000000004',
      'ad500000-0000-4000-8000-000000000005',
      true,
      'provider_error',
      '{"schemaVersion":1,"categories":[],"warnings":[]}'::jsonb
    )
  $$,
  '22023',
  'room does not accept menu writes',
  'recognition failure is rejected after lock_room'
);
select throws_ok(
  $$
    select *
    from public.create_menu_image_upload(
      'ad000000-0000-4000-8000-00000000000d',
      'c5000000-0000-4000-8000-000000000005',
      'ad600000-0000-4000-8000-000000000006',
      'image/webp',
      750000,
      1500,
      1000
    )
  $$,
  '22023',
  'room does not accept menu writes',
  'an upload reservation prepared before lock cannot be confirmed after lock'
);
reset role;

select ok(
  (
    select count(*) = 1
      and bool_and(image_id = 'ad600000-0000-4000-8000-000000000006')
      and bool_and(state = 'prepared')
    from public.menu_image_upload_reservations
    where room_id = 'ad000000-0000-4000-8000-00000000000d'
  ),
  'locked upload attempts leave reservation counts and state unchanged'
);
select ok(
  (
    select count(*) = 1
      and bool_and(id = 'ad300000-0000-4000-8000-000000000003')
      and bool_and(recognition_status = 'processing')
      and bool_and(failure_reason is null)
    from public.menu_images
    where room_id = 'ad000000-0000-4000-8000-00000000000d'
  ),
  'locked upload and completion attempts leave image counts and values unchanged'
);
select ok(
  (
    select count(*) = 1
      and bool_and(id = 'ad400000-0000-4000-8000-000000000004')
      and bool_and(status = 'processing')
      and bool_and(
        processing_token = 'ad500000-0000-4000-8000-000000000005'
      )
      and bool_and(raw_result is null)
      and bool_and(warnings = '[]'::jsonb)
      and bool_and(lease_expires_at is not null)
    from public.recognition_jobs
    where room_id = 'ad000000-0000-4000-8000-00000000000d'
  ),
  'locked completion leaves recognition job counts and values unchanged'
);
select is(
  (select count(*) from pgmq."q_menu-recognition"),
  current_setting('test.locked_menu_queue_count')::bigint,
  'locked upload confirmation leaves recognition queue count unchanged'
);
select is(
  public.menu_draft_document(
    'ad000000-0000-4000-8000-00000000000d'
  ),
  current_setting('test.locked_menu_draft')::jsonb,
  'locked recognition completion leaves the menu draft unchanged'
);
select ok(
  (
    select status = 'locked'
      and version = 2
      and locked_at is not null
    from public.rooms
    where id = 'ad000000-0000-4000-8000-00000000000d'
  ),
  'rejected locked menu writes leave room status and version unchanged'
);

create function pg_temp.visible_realtime_test_messages(p_topic text)
returns bigint
language plpgsql
as $$
declare
  visible_count bigint;
begin
  perform set_config('realtime.topic', p_topic, true);
  select count(event)
  into visible_count
  from realtime.messages
  where topic = p_topic
    and event in (
      'c2-broadcast', 'c2-participant-broadcast', 'c2-presence'
    );
  return visible_count;
end;
$$;

insert into realtime.messages (
  topic, extension, payload, event, private
) values (
  'room:' || current_setting('test.join_room_id'),
  'broadcast',
  '{}'::jsonb,
  'c2-broadcast',
  true
);

insert into realtime.messages (
  topic, extension, payload, event, private
) values (
  'room:' || current_setting('test.join_room_id')
    || ':participant:' || current_setting('test.guest_a_participant_id'),
  'broadcast',
  '{}'::jsonb,
  'c2-participant-broadcast',
  true
);

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  'c2000000-0000-4000-8000-000000000002',
  true
);
select set_config(
  'realtime.topic',
  'room:' || current_setting('test.join_room_id'),
  true
);
select throws_ok(
  format(
    $$
      insert into realtime.messages (
        topic, extension, payload, event, private
      ) values (
        %L, 'broadcast', '{}'::jsonb, 'c2-broadcast', true
      )
    $$,
    'room:' || current_setting('test.join_room_id')
  ),
  '42501',
  'new row violates row-level security policy for table "messages"',
  'a member cannot send broadcast on the private room topic'
);
select set_config(
  'realtime.topic',
  'room:' || current_setting('test.join_room_id')
    || ':participant:' || current_setting('test.guest_a_participant_id'),
  true
);
select lives_ok(
  format(
    $$
      insert into realtime.messages (
        topic, extension, payload, event, private
      ) values (
        %L, 'presence', '{"participantId":"forged"}'::jsonb, 'c2-presence', true
      )
    $$,
    'room:' || current_setting('test.join_room_id')
      || ':participant:' || current_setting('test.guest_a_participant_id')
  ),
  'a member may track Presence only on their participant topic'
);
select set_config(
  'realtime.topic',
  'room:' || current_setting('test.join_room_id')
    || ':participant:' || current_setting('test.guest_b_participant_id'),
  true
);
select throws_ok(
  format(
    $$
      insert into realtime.messages (
        topic, extension, payload, event, private
      ) values (
        %L, 'presence', '{}'::jsonb, 'forged-presence', true
      )
    $$,
    'room:' || current_setting('test.join_room_id')
      || ':participant:' || current_setting('test.guest_b_participant_id')
  ),
  '42501',
  'new row violates row-level security policy for table "messages"',
  'a member cannot track Presence on another participant topic'
);
select is(
  pg_temp.visible_realtime_test_messages(
    'room:' || current_setting('test.join_room_id')
  ) + pg_temp.visible_realtime_test_messages(
    'room:' || current_setting('test.join_room_id')
      || ':participant:' || current_setting('test.guest_a_participant_id')
  ),
  3::bigint,
  'a member may read Broadcast and Presence authorization rows on participant topics'
);

select set_config(
  'request.jwt.claim.sub',
  'c6000000-0000-4000-8000-000000000006',
  true
);
select set_config(
  'realtime.topic',
  'room:' || current_setting('test.join_room_id'),
  true
);
select throws_ok(
  format(
    $$
      insert into realtime.messages (
        topic, extension, payload, event, private
      ) values (
        %L, 'broadcast', '{}'::jsonb, 'outsider-broadcast', true
      )
    $$,
    'room:' || current_setting('test.join_room_id')
  ),
  '42501',
  'new row violates row-level security policy for table "messages"',
  'an outsider cannot send broadcast to a member room topic'
);
select set_config(
  'realtime.topic',
  'room:' || current_setting('test.join_room_id')
    || ':participant:' || current_setting('test.guest_a_participant_id'),
  true
);
select throws_ok(
  format(
    $$
      insert into realtime.messages (
        topic, extension, payload, event, private
      ) values (
        %L, 'presence', '{}'::jsonb, 'outsider-presence', true
      )
    $$,
    'room:' || current_setting('test.join_room_id')
      || ':participant:' || current_setting('test.guest_a_participant_id')
  ),
  '42501',
  'new row violates row-level security policy for table "messages"',
  'an outsider cannot track Presence in a participant topic'
);
select is(
  pg_temp.visible_realtime_test_messages(
    'room:' || current_setting('test.join_room_id')
  ) + pg_temp.visible_realtime_test_messages(
    'room:' || current_setting('test.join_room_id')
      || ':participant:' || current_setting('test.guest_a_participant_id')
  ),
  0::bigint,
  'an outsider cannot receive room broadcast or presence'
);

select set_config('realtime.topic', 'room:not-a-uuid', true);
select throws_ok(
  $$
    insert into realtime.messages (
      topic, extension, payload, event, private
    ) values (
      'room:not-a-uuid', 'broadcast', '{}'::jsonb, 'malformed', true
    )
  $$,
  '42501',
  'new row violates row-level security policy for table "messages"',
  'a malformed room topic is rejected without an unsafe UUID cast'
);

select set_config(
  'request.jwt.claim.sub',
  'c2000000-0000-4000-8000-000000000002',
  true
);
select set_config(
  'realtime.topic',
  'room:' || current_setting('test.capacity_room_id'),
  true
);
select throws_ok(
  format(
    $$
      insert into realtime.messages (
        topic, extension, payload, event, private
      ) values (
        %L, 'broadcast', '{}'::jsonb, 'cross-room', true
      )
    $$,
    'room:' || current_setting('test.capacity_room_id')
  ),
  '42501',
  'new row violates row-level security policy for table "messages"',
  'a member cannot send to another room private topic'
);
select ok(
  pg_temp.visible_realtime_test_messages('room:not-a-uuid') = 0
  and pg_temp.visible_realtime_test_messages(
    'room:' || current_setting('test.capacity_room_id')
  ) = 0,
  'malformed and cross-room topics cannot receive broadcast or presence'
);
reset role;

create extension if not exists dblink with schema extensions;

insert into auth.users (id)
values
  ('b1000000-0000-4000-8000-000000000001'),
  ('b2000000-0000-4000-8000-000000000002');

insert into public.rooms (id, host_user_id, code, status)
values
  (
    'b7000000-0000-4000-8000-000000000007',
    'f0000000-0000-4000-8000-000000000000',
    'RACE22',
    'open'
  ),
  (
    'b8000000-0000-4000-8000-000000000008',
    'f0000000-0000-4000-8000-000000000000',
    'RACE23',
    'open'
  ),
  (
    'b9000000-0000-4000-8000-000000000009',
    'f0000000-0000-4000-8000-000000000000',
    'RACE24',
    'open'
  );

insert into public.participants (
  id, room_id, user_id, nickname, nickname_key, role
)
values
  (
    'b7100000-0000-4000-8000-000000000071',
    'b7000000-0000-4000-8000-000000000007',
    'f0000000-0000-4000-8000-000000000000',
    'Host',
    'host',
    'host'
  ),
  (
    'b8100000-0000-4000-8000-000000000081',
    'b8000000-0000-4000-8000-000000000008',
    'f0000000-0000-4000-8000-000000000000',
    'Host',
    'host',
    'host'
  ),
  (
    'b8200000-0000-4000-8000-000000000082',
    'b8000000-0000-4000-8000-000000000008',
    'c2000000-0000-4000-8000-000000000002',
    'Race Alice',
    'race alice',
    'guest'
  ),
  (
    'b9100000-0000-4000-8000-000000000091',
    'b9000000-0000-4000-8000-000000000009',
    'f0000000-0000-4000-8000-000000000000',
    'Host',
    'host',
    'host'
  ),
  (
    'b9200000-0000-4000-8000-000000000092',
    'b9000000-0000-4000-8000-000000000009',
    'c2000000-0000-4000-8000-000000000002',
    'Lock Alice',
    'lock alice',
    'guest'
  );

do $nineteen_member_fixture$
declare
  user_number integer;
begin
  for user_number in 1..18 loop
    insert into public.participants (
      room_id, user_id, nickname, nickname_key, role
    ) values (
      'b7000000-0000-4000-8000-000000000007',
      (
        'f1000000-0000-4000-8000-'
        || lpad(user_number::text, 12, '0')
      )::uuid,
      'Race Member ' || user_number,
      'race member ' || user_number,
      'guest'
    );
  end loop;
end;
$nineteen_member_fixture$;

insert into public.categories (id, room_id, name, position)
values
  (
    'b8300000-0000-4000-8000-000000000083',
    'b8000000-0000-4000-8000-000000000008',
    'Race Menu',
    0
  ),
  (
    'b9300000-0000-4000-8000-000000000093',
    'b9000000-0000-4000-8000-000000000009',
    'Lock Menu',
    0
  );

insert into public.menu_items (
  id, room_id, category_id, name, base_price_twd, position
)
values
  (
    'b8400000-0000-4000-8000-000000000084',
    'b8000000-0000-4000-8000-000000000008',
    'b8300000-0000-4000-8000-000000000083',
    'Race Item',
    50,
    0
  ),
  (
    'b9400000-0000-4000-8000-000000000094',
    'b9000000-0000-4000-8000-000000000009',
    'b9300000-0000-4000-8000-000000000093',
    'Lock Item',
    60,
    0
  );

create function public.c2_join_probe(
  p_user_id uuid,
  p_code text,
  p_nickname text,
  p_nickname_key text
)
returns text
language plpgsql
set search_path = ''
as $$
declare
  joined_participant_id uuid;
begin
  perform pg_catalog.set_config(
    'request.jwt.claim.sub', p_user_id::text, true
  );
  select participant_id
  into joined_participant_id
  from public.join_room(
    null,
    p_nickname,
    p_nickname_key,
    p_code
  );
  return 'joined:' || joined_participant_id::text;
exception when others then
  return sqlstate || ':' || sqlerrm;
end;
$$;

create function public.c2_order_probe(
  p_room_id uuid,
  p_item_id uuid,
  p_mutation_id uuid
)
returns text
language plpgsql
set search_path = ''
as $$
begin
  return public.upsert_order_line(
    p_room_id,
    p_item_id,
    '{}'::uuid[],
    2,
    0,
    p_mutation_id
  )::text;
exception when others then
  return sqlstate || ':' || sqlerrm;
end;
$$;

create function public.c2_lock_probe(p_room_id uuid)
returns text
language plpgsql
set search_path = ''
as $$
begin
  return public.lock_room(p_room_id, 1)::text;
exception when others then
  return sqlstate || ':' || sqlerrm;
end;
$$;

commit;
begin;

create function pg_temp.c2_waiting_for_lock(p_pid integer)
returns boolean
language plpgsql
as $$
declare
  attempt integer;
  waiting boolean := false;
begin
  for attempt in 1..100000 loop
    perform pg_catalog.pg_stat_clear_snapshot();
    select wait_event_type = 'Lock'
    into waiting
    from pg_catalog.pg_stat_activity
    where pid = p_pid;
    exit when coalesce(waiting, false);
  end loop;
  return coalesce(waiting, false);
end;
$$;

create function pg_temp.c2_concurrent_join_result()
returns jsonb
language plpgsql
as $join_race$
declare
  connection_string text := format(
    'host=%s port=%s dbname=%I user=postgres password=postgres',
    inet_server_addr(), inet_server_port(), current_database()
  );
  first_pid integer;
  second_pid integer;
  first_result text;
  second_result text;
begin
  perform extensions.dblink_connect('c2_join_gate', connection_string);
  perform extensions.dblink_connect('c2_join_a', connection_string);
  perform extensions.dblink_connect('c2_join_b', connection_string);
  perform extensions.dblink_exec('c2_join_gate', 'begin');
  perform locked
  from extensions.dblink(
    'c2_join_gate',
    $$select 1 from public.rooms
      where id = 'b7000000-0000-4000-8000-000000000007'
      for update$$
  ) as gate(locked integer);

  perform extensions.dblink_exec('c2_join_a', 'set role authenticated');
  perform extensions.dblink_exec('c2_join_a', $$set statement_timeout = '8s'$$);
  perform extensions.dblink_exec('c2_join_a', $$set lock_timeout = '7s'$$);
  perform extensions.dblink_exec('c2_join_b', 'set role authenticated');
  perform extensions.dblink_exec('c2_join_b', $$set statement_timeout = '8s'$$);
  perform extensions.dblink_exec('c2_join_b', $$set lock_timeout = '7s'$$);
  select pid into first_pid
  from extensions.dblink('c2_join_a', 'select pg_backend_pid()') as p(pid integer);
  select pid into second_pid
  from extensions.dblink('c2_join_b', 'select pg_backend_pid()') as p(pid integer);

  perform extensions.dblink_send_query(
    'c2_join_a',
    $$select public.c2_join_probe(
      'b1000000-0000-4000-8000-000000000001',
      'RACE22',
      'Candidate A',
      'candidate a'
    )$$
  );
  if not pg_temp.c2_waiting_for_lock(first_pid) then
    raise exception 'first join did not wait for the room lock';
  end if;
  perform extensions.dblink_send_query(
    'c2_join_b',
    $$select public.c2_join_probe(
      'b2000000-0000-4000-8000-000000000002',
      'RACE22',
      'Candidate B',
      'candidate b'
    )$$
  );
  if not pg_temp.c2_waiting_for_lock(second_pid) then
    raise exception 'second join did not wait for the room lock';
  end if;

  perform extensions.dblink_exec('c2_join_gate', 'commit');
  select result into first_result
  from extensions.dblink_get_result('c2_join_a') as response(result text);
  select result into second_result
  from extensions.dblink_get_result('c2_join_b') as response(result text);

  perform extensions.dblink_disconnect('c2_join_gate');
  perform extensions.dblink_disconnect('c2_join_a');
  perform extensions.dblink_disconnect('c2_join_b');
  return pg_catalog.jsonb_build_object('first', first_result, 'second', second_result);
exception when others then
  begin perform extensions.dblink_disconnect('c2_join_gate'); exception when others then null; end;
  begin perform extensions.dblink_disconnect('c2_join_a'); exception when others then null; end;
  begin perform extensions.dblink_disconnect('c2_join_b'); exception when others then null; end;
  raise;
end;
$join_race$;

create function pg_temp.c2_concurrent_order_result()
returns jsonb
language plpgsql
as $order_race$
declare
  connection_string text := format(
    'host=%s port=%s dbname=%I user=postgres password=postgres',
    inet_server_addr(), inet_server_port(), current_database()
  );
  first_pid integer;
  second_pid integer;
  first_result text;
  second_result text;
  backend_diagnostic text;
begin
  perform extensions.dblink_connect('c2_order_gate', connection_string);
  perform extensions.dblink_connect('c2_order_a', connection_string);
  perform extensions.dblink_connect('c2_order_b', connection_string);
  perform extensions.dblink_exec('c2_order_gate', 'begin');
  perform locked
  from extensions.dblink(
    'c2_order_gate',
    $$select 1 from public.rooms
      where id = 'b8000000-0000-4000-8000-000000000008'
      for update$$
  ) as gate(locked integer);

  perform extensions.dblink_exec('c2_order_a', 'set role authenticated');
  perform extensions.dblink_exec(
    'c2_order_a',
    $$set request.jwt.claim.sub = 'c2000000-0000-4000-8000-000000000002'$$
  );
  perform extensions.dblink_exec('c2_order_a', $$set statement_timeout = '8s'$$);
  perform extensions.dblink_exec('c2_order_a', $$set lock_timeout = '7s'$$);
  perform extensions.dblink_exec('c2_order_b', 'set role authenticated');
  perform extensions.dblink_exec(
    'c2_order_b',
    $$set request.jwt.claim.sub = 'c2000000-0000-4000-8000-000000000002'$$
  );
  perform extensions.dblink_exec('c2_order_b', $$set statement_timeout = '8s'$$);
  perform extensions.dblink_exec('c2_order_b', $$set lock_timeout = '7s'$$);
  select pid into first_pid
  from extensions.dblink('c2_order_a', 'select pg_backend_pid()') as p(pid integer);
  select pid into second_pid
  from extensions.dblink('c2_order_b', 'select pg_backend_pid()') as p(pid integer);

  perform extensions.dblink_send_query(
    'c2_order_a',
    $$select public.c2_order_probe(
      'b8000000-0000-4000-8000-000000000008',
      'b8400000-0000-4000-8000-000000000084',
      'b8500000-0000-4000-8000-000000000085'
    )$$
  );
  if not pg_temp.c2_waiting_for_lock(first_pid) then
    if extensions.dblink_is_busy('c2_order_a') = 0 then
      select result into first_result
      from extensions.dblink_get_result('c2_order_a') as response(result text);
      raise exception 'first order completed before room lock wait: %', first_result;
    end if;
    select pg_catalog.concat_ws(':', state, wait_event_type, wait_event)
    into backend_diagnostic
    from pg_catalog.pg_stat_activity
    where pid = first_pid;
    raise exception 'first order remained busy without Lock wait: %', backend_diagnostic;
  end if;
  perform extensions.dblink_send_query(
    'c2_order_b',
    $$select public.c2_order_probe(
      'b8000000-0000-4000-8000-000000000008',
      'b8400000-0000-4000-8000-000000000084',
      'b8500000-0000-4000-8000-000000000085'
    )$$
  );
  if not pg_temp.c2_waiting_for_lock(second_pid) then
    if extensions.dblink_is_busy('c2_order_b') = 0 then
      select result into second_result
      from extensions.dblink_get_result('c2_order_b') as response(result text);
      raise exception 'second order completed before room lock wait: %', second_result;
    end if;
    select pg_catalog.concat_ws(':', state, wait_event_type, wait_event)
    into backend_diagnostic
    from pg_catalog.pg_stat_activity
    where pid = second_pid;
    raise exception 'second order remained busy without Lock wait: %', backend_diagnostic;
  end if;

  perform extensions.dblink_exec('c2_order_gate', 'commit');
  select result into first_result
  from extensions.dblink_get_result('c2_order_a') as response(result text);
  select result into second_result
  from extensions.dblink_get_result('c2_order_b') as response(result text);

  perform extensions.dblink_disconnect('c2_order_gate');
  perform extensions.dblink_disconnect('c2_order_a');
  perform extensions.dblink_disconnect('c2_order_b');
  return pg_catalog.jsonb_build_object('first', first_result, 'second', second_result);
exception when others then
  begin perform extensions.dblink_disconnect('c2_order_gate'); exception when others then null; end;
  begin perform extensions.dblink_disconnect('c2_order_a'); exception when others then null; end;
  begin perform extensions.dblink_disconnect('c2_order_b'); exception when others then null; end;
  raise;
end;
$order_race$;

create function pg_temp.c2_concurrent_lock_order_result()
returns jsonb
language plpgsql
as $lock_order_race$
declare
  connection_string text := format(
    'host=%s port=%s dbname=%I user=postgres password=postgres',
    inet_server_addr(), inet_server_port(), current_database()
  );
  lock_pid integer;
  order_pid integer;
  lock_result text;
  order_result text;
begin
  perform extensions.dblink_connect('c2_lock_gate', connection_string);
  perform extensions.dblink_connect('c2_lock_host', connection_string);
  perform extensions.dblink_connect('c2_lock_order', connection_string);
  perform extensions.dblink_exec('c2_lock_gate', 'begin');
  perform locked
  from extensions.dblink(
    'c2_lock_gate',
    $$select 1 from public.rooms
      where id = 'b9000000-0000-4000-8000-000000000009'
      for update$$
  ) as gate(locked integer);

  perform extensions.dblink_exec('c2_lock_host', 'set role authenticated');
  perform extensions.dblink_exec(
    'c2_lock_host',
    $$set request.jwt.claim.sub = 'f0000000-0000-4000-8000-000000000000'$$
  );
  perform extensions.dblink_exec('c2_lock_host', $$set statement_timeout = '8s'$$);
  perform extensions.dblink_exec('c2_lock_host', $$set lock_timeout = '7s'$$);
  perform extensions.dblink_exec('c2_lock_order', 'set role authenticated');
  perform extensions.dblink_exec(
    'c2_lock_order',
    $$set request.jwt.claim.sub = 'c2000000-0000-4000-8000-000000000002'$$
  );
  perform extensions.dblink_exec('c2_lock_order', $$set statement_timeout = '8s'$$);
  perform extensions.dblink_exec('c2_lock_order', $$set lock_timeout = '7s'$$);
  select pid into lock_pid
  from extensions.dblink('c2_lock_host', 'select pg_backend_pid()') as p(pid integer);
  select pid into order_pid
  from extensions.dblink('c2_lock_order', 'select pg_backend_pid()') as p(pid integer);

  perform extensions.dblink_send_query(
    'c2_lock_host',
    $$select public.c2_lock_probe('b9000000-0000-4000-8000-000000000009')$$
  );
  if not pg_temp.c2_waiting_for_lock(lock_pid) then
    raise exception 'host lock did not wait for the room lock';
  end if;
  perform extensions.dblink_send_query(
    'c2_lock_order',
    $$select public.c2_order_probe(
      'b9000000-0000-4000-8000-000000000009',
      'b9400000-0000-4000-8000-000000000094',
      'b9500000-0000-4000-8000-000000000095'
    )$$
  );
  if not pg_temp.c2_waiting_for_lock(order_pid) then
    raise exception 'guest order did not wait for the room lock';
  end if;

  perform extensions.dblink_exec('c2_lock_gate', 'commit');
  select result into lock_result
  from extensions.dblink_get_result('c2_lock_host') as response(result text);
  select result into order_result
  from extensions.dblink_get_result('c2_lock_order') as response(result text);

  perform extensions.dblink_disconnect('c2_lock_gate');
  perform extensions.dblink_disconnect('c2_lock_host');
  perform extensions.dblink_disconnect('c2_lock_order');
  return pg_catalog.jsonb_build_object('lock', lock_result, 'order', order_result);
exception when others then
  begin perform extensions.dblink_disconnect('c2_lock_gate'); exception when others then null; end;
  begin perform extensions.dblink_disconnect('c2_lock_host'); exception when others then null; end;
  begin perform extensions.dblink_disconnect('c2_lock_order'); exception when others then null; end;
  raise;
end;
$lock_order_race$;

select set_config(
  'test.concurrent_join_result',
  pg_temp.c2_concurrent_join_result()::text,
  true
);
select ok(
  (
    current_setting('test.concurrent_join_result')::jsonb->>'first'
      like 'joined:%'
    and current_setting('test.concurrent_join_result')::jsonb->>'second'
      = 'P1002:room full'
  ) or (
    current_setting('test.concurrent_join_result')::jsonb->>'second'
      like 'joined:%'
    and current_setting('test.concurrent_join_result')::jsonb->>'first'
      = 'P1002:room full'
  ),
  'two concurrent joins from nineteen members admit one and reject one as full'
);
select is(
  (
    select count(*)
    from public.participants
    where room_id = 'b7000000-0000-4000-8000-000000000007'
  ),
  20::bigint,
  'the concurrent join boundary leaves exactly twenty participants'
);

select set_config(
  'test.concurrent_order_result',
  pg_temp.c2_concurrent_order_result()::text,
  true
);
select ok(
  current_setting('test.concurrent_order_result')::jsonb->>'first'
    = current_setting('test.concurrent_order_result')::jsonb->>'second'
  and (
    current_setting('test.concurrent_order_result')::jsonb->>'first'
  )::jsonb @> '{"outcome":"upserted","roomVersion":2,"line":{"quantity":2,"version":1}}'::jsonb,
  'concurrent duplicate mutation ids return one identical canonical result'
);
select ok(
  (
    select count(*) = 1 and min(version) = 1 and min(quantity) = 2
    from public.order_lines
    where room_id = 'b8000000-0000-4000-8000-000000000008'
  )
  and (
    select version = 2
    from public.rooms
    where id = 'b8000000-0000-4000-8000-000000000008'
  )
  and (
    select count(*) = 1
    from public.order_mutations
    where room_id = 'b8000000-0000-4000-8000-000000000008'
      and mutation_id = 'b8500000-0000-4000-8000-000000000085'
  ),
  'a concurrent duplicate mutation has one durable effect and one version increment'
);

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  'c2000000-0000-4000-8000-000000000002',
  true
);
select set_config(
  'test.concurrent_delete_result',
  public.delete_order_line(
    'b8000000-0000-4000-8000-000000000008',
    (
      select id
      from public.order_lines
      where room_id = 'b8000000-0000-4000-8000-000000000008'
    ),
    1,
    'b8600000-0000-4000-8000-000000000086'
  )::text,
  true
);
reset role;
select ok(
  current_setting('test.concurrent_delete_result')::jsonb
    @> '{"outcome":"deleted","roomVersion":3}'::jsonb
  and (
    select version = 3
    from public.rooms
    where id = 'b8000000-0000-4000-8000-000000000008'
  )
  and not exists (
    select 1
    from public.order_lines
    where room_id = 'b8000000-0000-4000-8000-000000000008'
  ),
  'a successful delete atomically advances the room snapshot version'
);

select set_config(
  'test.concurrent_lock_order_result',
  pg_temp.c2_concurrent_lock_order_result()::text,
  true
);
select ok(
  (current_setting('test.concurrent_lock_order_result')::jsonb->>'lock')::jsonb
    @> '{"status":"locked","version":2}'::jsonb
  and current_setting('test.concurrent_lock_order_result')::jsonb->>'order'
    = 'P2002:room is not open',
  'a queued host lock commits before a later queued order and rejects that write'
);
select ok(
  (
    select status = 'locked' and version = 2
    from public.rooms
    where id = 'b9000000-0000-4000-8000-000000000009'
  )
  and not exists (
    select 1
    from public.order_lines
    where room_id = 'b9000000-0000-4000-8000-000000000009'
  )
  and not exists (
    select 1
    from public.order_mutations
    where room_id = 'b9000000-0000-4000-8000-000000000009'
  ),
  'lock-order serialization leaves the room locked with no post-lock order effect'
);

create function pg_temp.c2_room_cascade_has_no_orphans()
returns boolean
language plpgsql
as $$
declare
  target_room_id uuid;
begin
  select room_id
  into target_room_id
  from public.categories
  where id = 'd1000000-0000-4000-8000-000000000001';

  begin
    delete from auth.users
    where id = 'c1000000-0000-4000-8000-000000000001';
  exception when foreign_key_violation then
    return false;
  end;

  return not exists (
    select 1 from public.rooms
    where id = target_room_id
  )
  and not exists (
    select 1 from public.participants
    where room_id = target_room_id
  )
  and not exists (
    select 1 from public.order_lines
    where room_id = target_room_id
  )
  and not exists (
    select 1 from public.order_line_options
    where room_id = target_room_id
  )
  and not exists (
    select 1 from public.order_mutations
    where room_id = target_room_id
  )
  and not exists (
    select 1 from public.room_notices
    where room_id = target_room_id
  );
end;
$$;

create function pg_temp.c2_referenced_menu_deletes_are_rejected()
returns boolean
language plpgsql
as $$
declare
  option_rejected boolean := false;
  group_rejected boolean := false;
  item_rejected boolean := false;
begin
  begin
    delete from public.menu_options
    where id = 'da000000-0000-4000-8000-00000000000a';
    set constraints order_line_options_room_group_option_fkey immediate;
  exception when foreign_key_violation then
    option_rejected := true;
  end;

  begin
    delete from public.option_groups
    where id = 'd6000000-0000-4000-8000-000000000006';
    set constraints order_line_options_room_group_fkey immediate;
  exception when foreign_key_violation then
    group_rejected := true;
  end;

  begin
    delete from public.menu_items
    where id = 'd3000000-0000-4000-8000-000000000003';
    set constraints order_lines_room_item_fkey immediate;
  exception when foreign_key_violation then
    item_rejected := true;
  end;

  return option_rejected
    and group_rejected
    and item_rejected
    and exists (
      select 1 from public.menu_options
      where id = 'da000000-0000-4000-8000-00000000000a'
    )
    and exists (
      select 1 from public.option_groups
      where id = 'd6000000-0000-4000-8000-000000000006'
    )
    and exists (
      select 1 from public.menu_items
      where id = 'd3000000-0000-4000-8000-000000000003'
    );
end;
$$;

select ok(
  pg_temp.c2_referenced_menu_deletes_are_rejected(),
  'referenced menu options, groups, and items cannot be deleted independently'
);

insert into auth.users (id)
values
  ('71000000-0000-4000-8000-000000000071'),
  ('72000000-0000-4000-8000-000000000072'),
  ('73000000-0000-4000-8000-000000000073');

insert into public.rooms (
  id, host_user_id, code, status
) values (
  '74000000-0000-4000-8000-000000000074',
  '71000000-0000-4000-8000-000000000071',
  'C7MENU',
  'open'
);
insert into public.participants (
  id, room_id, user_id, nickname, nickname_key, role
) values
  (
    '75000000-0000-4000-8000-000000000075',
    '74000000-0000-4000-8000-000000000074',
    '71000000-0000-4000-8000-000000000071',
    'Host', 'host', 'host'
  ),
  (
    '76000000-0000-4000-8000-000000000076',
    '74000000-0000-4000-8000-000000000074',
    '72000000-0000-4000-8000-000000000072',
    'Guest A', 'guest a', 'guest'
  ),
  (
    '77000000-0000-4000-8000-000000000077',
    '74000000-0000-4000-8000-000000000074',
    '73000000-0000-4000-8000-000000000073',
    'Guest B', 'guest b', 'guest'
  );
insert into public.categories (id, room_id, name, position)
values (
  '78000000-0000-4000-8000-000000000078',
  '74000000-0000-4000-8000-000000000074',
  '主餐', 0
);
insert into public.menu_items (
  id, room_id, category_id, name, description, base_price_twd, position
) values
  (
    '79000000-0000-4000-8000-000000000079',
    '74000000-0000-4000-8000-000000000074',
    '78000000-0000-4000-8000-000000000078',
    '牛肉麵', null, 100, 0
  ),
  (
    '7a000000-0000-4000-8000-00000000007a',
    '74000000-0000-4000-8000-000000000074',
    '78000000-0000-4000-8000-000000000078',
    '紅茶', null, 40, 1
  );
insert into public.order_lines (
  id, room_id, participant_id, item_id, option_signature,
  quantity, unit_price_twd
) values
  (
    '7b000000-0000-4000-8000-00000000007b',
    '74000000-0000-4000-8000-000000000074',
    '76000000-0000-4000-8000-000000000076',
    '79000000-0000-4000-8000-000000000079',
    repeat('0', 64), 1, 100
  ),
  (
    '7c000000-0000-4000-8000-00000000007c',
    '74000000-0000-4000-8000-000000000074',
    '77000000-0000-4000-8000-000000000077',
    '79000000-0000-4000-8000-000000000079',
    repeat('1', 64), 2, 100
  );

select set_config(
  'test.c7_label_menu',
  '[{"id":"78000000-0000-4000-8000-000000000078","name":"餐點","items":[{"id":"79000000-0000-4000-8000-000000000079","name":"紅燒牛肉麵","description":null,"basePriceTwd":100,"optionGroups":[]},{"id":"7a000000-0000-4000-8000-00000000007a","name":"紅茶","description":null,"basePriceTwd":40,"optionGroups":[]}]}]',
  true
);
select throws_ok(
  $$select public.correct_open_menu(
    '74000000-0000-4000-8000-000000000074',
    '72000000-0000-4000-8000-000000000072',
    1,
    current_setting('test.c7_label_menu')::jsonb,
    '{}'::uuid[]
  )$$,
  '42501',
  'room not found or not owned by host',
  'a non-host cannot correct an open menu'
);
select set_config(
  'test.c7_label_result',
  public.correct_open_menu(
    '74000000-0000-4000-8000-000000000074',
    '71000000-0000-4000-8000-000000000071',
    1,
    current_setting('test.c7_label_menu')::jsonb,
    '{}'::uuid[]
  )::text,
  true
);
select is(
  current_setting('test.c7_label_result')::jsonb->>'outcome',
  'corrected',
  'label and category corrections commit without confirmation'
);
select ok(
  (select count(*) = 2 from public.order_lines
    where room_id = '74000000-0000-4000-8000-000000000074')
  and (select count(*) = 0 from public.room_notices
    where room_id = '74000000-0000-4000-8000-000000000074'),
  'label and category corrections do not alter orders or create notices'
);

select set_config(
  'test.c7_price_menu',
  pg_catalog.replace(current_setting('test.c7_label_menu'),
    '"basePriceTwd":100', '"basePriceTwd":120'),
  true
);
select set_config(
  'test.c7_price_result',
  public.correct_open_menu(
    '74000000-0000-4000-8000-000000000074',
    '71000000-0000-4000-8000-000000000071',
    2,
    current_setting('test.c7_price_menu')::jsonb,
    '{}'::uuid[]
  )::text,
  true
);
select is(
  pg_catalog.jsonb_array_length(
    current_setting('test.c7_price_result')::jsonb #> '{impact,affectedLines}'
  ),
  2,
  'price correction reports every affected line'
);
select ok(
  (select count(*) = 2 and min(unit_price_twd) = 120
      and max(unit_price_twd) = 120 and min(version) = 2
    from public.order_lines
    where room_id = '74000000-0000-4000-8000-000000000074'),
  'price correction recalculates every affected line'
);
select ok(
  (select count(*) = 2
      and count(distinct affected_participant_id) = 2
    from public.room_notices
    where room_id = '74000000-0000-4000-8000-000000000074'
      and notice_type = 'price_changed')
  and not exists (
    select 1 from public.room_notices
    where room_id = '74000000-0000-4000-8000-000000000074'
      and not payload ?& array[
        'itemId', 'itemName', 'orderLineId',
        'previousUnitPriceTwd', 'unitPriceTwd'
      ]
  ),
  'price changes create participant-specific notices with structured impact'
);
select is(
  (select version from public.rooms
    where id = '74000000-0000-4000-8000-000000000074'),
  3::bigint,
  'each successful correction increments the room version'
);

select set_config(
  'test.c7_delete_menu',
  '[{"id":"78000000-0000-4000-8000-000000000078","name":"餐點","items":[{"id":"7a000000-0000-4000-8000-00000000007a","name":"紅茶","description":null,"basePriceTwd":40,"optionGroups":[]}]}]',
  true
);
select set_config(
  'test.c7_delete_preview',
  public.correct_open_menu(
    '74000000-0000-4000-8000-000000000074',
    '71000000-0000-4000-8000-000000000071',
    3,
    current_setting('test.c7_delete_menu')::jsonb,
    array['7b000000-0000-4000-8000-00000000007b'::uuid]
  )::text,
  true
);
select ok(
  current_setting('test.c7_delete_preview')::jsonb->>'outcome'
    = 'confirmation_required'
  and pg_catalog.jsonb_array_length(
    current_setting('test.c7_delete_preview')::jsonb
      #> '{impact,affectedLines}'
  ) = 2,
  'mismatched destructive confirmation returns a fresh complete preview'
);
select ok(
  (select count(*) = 2 from public.order_lines
    where room_id = '74000000-0000-4000-8000-000000000074')
  and exists (
    select 1 from public.menu_items
    where id = '79000000-0000-4000-8000-000000000079'
  ),
  'mismatched destructive confirmation leaves menu and orders unchanged'
);

select set_config(
  'test.c7_delete_result',
  public.correct_open_menu(
    '74000000-0000-4000-8000-000000000074',
    '71000000-0000-4000-8000-000000000071',
    3,
    current_setting('test.c7_delete_menu')::jsonb,
    array[
      '7c000000-0000-4000-8000-00000000007c'::uuid,
      '7b000000-0000-4000-8000-00000000007b'::uuid,
      '7b000000-0000-4000-8000-00000000007b'::uuid
    ]
  )::text,
  true
);
select is(
  current_setting('test.c7_delete_result')::jsonb->>'outcome',
  'corrected',
  'an exact distinct destructive confirmation set commits the deletion'
);
select ok(
  not exists (
    select 1 from public.order_lines
    where room_id = '74000000-0000-4000-8000-000000000074'
  )
  and (select count(*) = 2 from public.room_notices
    where room_id = '74000000-0000-4000-8000-000000000074'
      and notice_type = 'order_cancelled'),
  'confirmed deletion cancels affected lines and persists cancellation notices'
);

update public.rooms set status = 'locked'
where id = '74000000-0000-4000-8000-000000000074';
select throws_ok(
  $$select public.correct_open_menu(
    '74000000-0000-4000-8000-000000000074',
    '71000000-0000-4000-8000-000000000071',
    4,
    current_setting('test.c7_delete_menu')::jsonb,
    '{}'::uuid[]
  )$$,
  'P2010',
  'room must be open for correction',
  'every correction is rejected after the locked room row is read'
);

insert into public.room_notices (
  id, room_id, notice_type, affected_participant_id, payload
) values (
  '7d000000-0000-4000-8000-00000000007d',
  '74000000-0000-4000-8000-000000000074',
  'order_cancelled',
  null,
  '{"itemName":"全體通知"}'::jsonb
);

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  '72000000-0000-4000-8000-000000000072',
  true
);
select lives_ok(
  $$select public.mark_room_notice_read(
    '74000000-0000-4000-8000-000000000074',
    (select id from public.room_notices
      where room_id = '74000000-0000-4000-8000-000000000074'
        and affected_participant_id =
          '76000000-0000-4000-8000-000000000076'
        and notice_type = 'order_cancelled'
      limit 1)
  )$$,
  'the affected participant can mark a notice read'
);
select ok(
  (select count(*) = 3 from public.room_notices
    where room_id = '74000000-0000-4000-8000-000000000074')
  and (select count(*) = 1 from public.room_notices
    where room_id = '74000000-0000-4000-8000-000000000074'
      and affected_participant_id =
        '76000000-0000-4000-8000-000000000076'
      and notice_type = 'order_cancelled'
      and read_at is not null)
  and (select read_at is null from public.room_notices
    where id = '7d000000-0000-4000-8000-00000000007d'),
  'marking read persists per participant without deleting or reading global notices'
);
select throws_ok(
  $$select public.mark_room_notice_read(
    '74000000-0000-4000-8000-000000000074',
    '7d000000-0000-4000-8000-00000000007d'
  )$$,
  'P2013',
  'notice not found for participant',
  'a participant cannot mark a global notice through the participant read boundary'
);
select ok(
  (select count(*) = 3 from public.room_notices
    where room_id = '74000000-0000-4000-8000-000000000074')
  and (select read_at is null from public.room_notices
    where id = '7d000000-0000-4000-8000-00000000007d'),
  'a rejected global mark-read leaves every notice persisted and the global notice unread'
);
select set_config(
  'request.jwt.claim.sub',
  '73000000-0000-4000-8000-000000000073',
  true
);
select throws_ok(
  $$select public.mark_room_notice_read(
    '74000000-0000-4000-8000-000000000074',
    (select id from public.room_notices
      where room_id = '74000000-0000-4000-8000-000000000074'
        and affected_participant_id =
          '76000000-0000-4000-8000-000000000076'
      limit 1)
  )$$,
  'P2013',
  'notice not found for participant',
  'a participant cannot mark another participant notice read'
);
reset role;

select ok(
  pg_temp.c2_room_cascade_has_no_orphans(),
  'deleting a host user cascades its room and all collaborative rows without orphans'
);

drop function public.c2_join_probe(uuid, text, text, text);
drop function public.c2_order_probe(uuid, uuid, uuid);
drop function public.c2_lock_probe(uuid);
delete from realtime.messages
where event in (
  'c2-broadcast', 'c2-participant-broadcast', 'c2-presence', 'forged-presence'
);
delete from auth.users
where id in (
  '71000000-0000-4000-8000-000000000071',
  '72000000-0000-4000-8000-000000000072',
  '73000000-0000-4000-8000-000000000073',
  'b1000000-0000-4000-8000-000000000001',
  'b2000000-0000-4000-8000-000000000002',
  'c1000000-0000-4000-8000-000000000001',
  'c2000000-0000-4000-8000-000000000002',
  'c3000000-0000-4000-8000-000000000003',
  'c4000000-0000-4000-8000-000000000004',
  'c5000000-0000-4000-8000-000000000005',
  'c6000000-0000-4000-8000-000000000006',
  'c8000000-0000-4000-8000-000000000008',
  'c9000000-0000-4000-8000-000000000009',
  'ca000000-0000-4000-8000-00000000000a',
  'cb000000-0000-4000-8000-00000000000b',
  'cc000000-0000-4000-8000-00000000000c',
  'cd000000-0000-4000-8000-00000000000d',
  'cf000000-0000-4000-8000-00000000000f',
  'f0000000-0000-4000-8000-000000000000'
);
delete from auth.users
where id::text like 'f1000000-0000-4000-8000-%';

select * from finish();
commit;
