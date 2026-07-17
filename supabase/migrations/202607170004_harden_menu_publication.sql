alter table public.rooms
add column menu_version bigint;

update public.rooms set menu_version = version;

alter table public.rooms
alter column menu_version set default 1,
alter column menu_version set not null;

alter table public.rooms
add constraint rooms_menu_version_check check (menu_version > 0);

create table public.published_menu_snapshots (
  room_id uuid not null references public.rooms(id) on delete cascade,
  menu_version bigint not null,
  snapshot jsonb not null,
  published_at timestamptz not null default now(),
  primary key (room_id, menu_version),
  constraint published_menu_snapshots_version_check check (menu_version > 0),
  constraint published_menu_snapshots_shape_check check (
    snapshot->>'schemaVersion' = '1'
    and snapshot->>'roomId' = room_id::text
    and (snapshot->>'version')::bigint = menu_version
    and snapshot->>'status' = 'open'
    and jsonb_typeof(snapshot->'categories') = 'array'
  )
);

alter table public.published_menu_snapshots enable row level security;
revoke all on public.published_menu_snapshots from public, anon, authenticated;

create or replace function public.menu_draft_document(p_room_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'version', room.menu_version,
    'categories', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', category.id,
          'name', category.name,
          'items', coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'id', item.id,
                'name', item.name,
                'description', item.description,
                'basePriceTwd', item.base_price_twd,
                'optionGroups', coalesce((
                  select jsonb_agg(
                    jsonb_build_object(
                      'id', option_group.id,
                      'name', option_group.name,
                      'minSelect', option_group.min_select,
                      'maxSelect', option_group.max_select,
                      'options', coalesce((
                        select jsonb_agg(
                          jsonb_build_object(
                            'id', menu_option.id,
                            'name', menu_option.name,
                            'priceDeltaTwd', menu_option.price_delta_twd
                          ) order by menu_option.position
                        )
                        from public.menu_options as menu_option
                        where menu_option.option_group_id = option_group.id
                          and menu_option.room_id = p_room_id
                      ), '[]'::jsonb)
                    ) order by option_group.position
                  )
                  from public.option_groups as option_group
                  where option_group.menu_item_id = item.id
                    and option_group.room_id = p_room_id
                ), '[]'::jsonb)
              ) order by item.position
            )
            from public.menu_items as item
            where item.category_id = category.id
              and item.room_id = p_room_id
          ), '[]'::jsonb)
        ) order by category.position
      )
      from public.categories as category
      where category.room_id = p_room_id
    ), '[]'::jsonb),
    'warnings', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'jobId', recognition_job.id,
          'index', warning.ordinality - 1,
          'code', warning.value->>'code',
          'message', warning.value->>'message',
          'resolved',
            recognition_job.warnings_resolved_at is not null
            or (warning.ordinality - 1) = any(
              recognition_job.resolved_warning_indexes
            )
        ) order by recognition_job.created_at, recognition_job.id, warning.ordinality
      )
      from public.recognition_jobs as recognition_job
      cross join lateral jsonb_array_elements(recognition_job.warnings)
        with ordinality as warning(value, ordinality)
      where recognition_job.room_id = p_room_id
    ), '[]'::jsonb)
  )
  from public.rooms as room
  where room.id = p_room_id;
$$;

create or replace function public.menu_snapshot_document(p_room_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'schemaVersion', 1,
    'roomId', room.id,
    'version', room.menu_version,
    'status', room.status,
    'categories', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', category.id,
          'name', category.name,
          'position', category.position,
          'items', coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'id', item.id,
                'name', item.name,
                'description', item.description,
                'basePriceTwd', item.base_price_twd,
                'position', item.position,
                'optionGroups', coalesce((
                  select jsonb_agg(
                    jsonb_build_object(
                      'id', option_group.id,
                      'name', option_group.name,
                      'minSelect', option_group.min_select,
                      'maxSelect', option_group.max_select,
                      'position', option_group.position,
                      'options', coalesce((
                        select jsonb_agg(
                          jsonb_build_object(
                            'id', menu_option.id,
                            'name', menu_option.name,
                            'priceDeltaTwd', menu_option.price_delta_twd,
                            'position', menu_option.position
                          ) order by menu_option.position
                        )
                        from public.menu_options as menu_option
                        where menu_option.option_group_id = option_group.id
                          and menu_option.room_id = p_room_id
                      ), '[]'::jsonb)
                    ) order by option_group.position
                  )
                  from public.option_groups as option_group
                  where option_group.menu_item_id = item.id
                    and option_group.room_id = p_room_id
                ), '[]'::jsonb)
              ) order by item.position
            )
            from public.menu_items as item
            where item.category_id = category.id
              and item.room_id = p_room_id
          ), '[]'::jsonb)
        ) order by category.position
      )
      from public.categories as category
      where category.room_id = p_room_id
    ), '[]'::jsonb)
  )
  from public.rooms as room
  where room.id = p_room_id;
$$;

create function public.assert_menu_draft_payload(
  p_room_id uuid,
  p_categories jsonb,
  p_resolved_warnings jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  category_record record;
  item_record record;
  group_record record;
  option_record record;
  parsed_id uuid;
begin
  if jsonb_typeof(p_categories) <> 'array'
    or jsonb_typeof(p_resolved_warnings) <> 'array' then
    raise exception using errcode = '22023', message = 'invalid menu draft';
  end if;

  for category_record in
    select value from jsonb_array_elements(p_categories) as category(value)
  loop
    if jsonb_typeof(category_record.value) <> 'object'
      or not category_record.value ?& array['id', 'name', 'items']
      or (select count(*) from jsonb_object_keys(category_record.value)) <> 3
      or coalesce(category_record.value->>'id', '') !~*
        '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      or jsonb_typeof(category_record.value->'name') <> 'string'
      or btrim(category_record.value->>'name') = ''
      or jsonb_typeof(category_record.value->'items') <> 'array' then
      raise exception using errcode = '22023', message = 'invalid menu draft';
    end if;
    parsed_id := (category_record.value->>'id')::uuid;
    if exists (
      select 1 from public.categories where id = parsed_id and room_id <> p_room_id
    ) then
      raise exception using
        errcode = '22023', message = 'menu entity id ownership conflict';
    end if;

    for item_record in
      select value
      from jsonb_array_elements(category_record.value->'items') as item(value)
    loop
      if jsonb_typeof(item_record.value) <> 'object'
        or not item_record.value ?& array[
          'id', 'name', 'description', 'basePriceTwd', 'optionGroups'
        ]
        or (select count(*) from jsonb_object_keys(item_record.value)) <> 5
        or coalesce(item_record.value->>'id', '') !~*
          '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
        or jsonb_typeof(item_record.value->'name') <> 'string'
        or btrim(item_record.value->>'name') = ''
        or not (
          item_record.value->'description' = 'null'::jsonb
          or jsonb_typeof(item_record.value->'description') = 'string'
        )
        or coalesce(item_record.value->>'basePriceTwd', '') !~ '^[0-9]+$'
        or (item_record.value->>'basePriceTwd')::numeric > 2147483647
        or jsonb_typeof(item_record.value->'optionGroups') <> 'array' then
        raise exception using errcode = '22023', message = 'invalid menu draft';
      end if;
      parsed_id := (item_record.value->>'id')::uuid;
      if exists (
        select 1 from public.menu_items where id = parsed_id and room_id <> p_room_id
      ) then
        raise exception using
          errcode = '22023', message = 'menu entity id ownership conflict';
      end if;

      for group_record in
        select value
        from jsonb_array_elements(item_record.value->'optionGroups')
          as option_group(value)
      loop
        if jsonb_typeof(group_record.value) <> 'object'
          or not group_record.value ?& array[
            'id', 'name', 'minSelect', 'maxSelect', 'options'
          ]
          or (select count(*) from jsonb_object_keys(group_record.value)) <> 5
          or coalesce(group_record.value->>'id', '') !~*
            '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          or jsonb_typeof(group_record.value->'name') <> 'string'
          or btrim(group_record.value->>'name') = ''
          or coalesce(group_record.value->>'minSelect', '') !~ '^[0-9]+$'
          or coalesce(group_record.value->>'maxSelect', '') !~ '^[0-9]+$'
          or jsonb_typeof(group_record.value->'options') <> 'array'
          or jsonb_array_length(group_record.value->'options') = 0
          or (group_record.value->>'maxSelect')::numeric < 1
          or (group_record.value->>'minSelect')::numeric
            > (group_record.value->>'maxSelect')::numeric
          or (group_record.value->>'maxSelect')::numeric
            > jsonb_array_length(group_record.value->'options') then
          raise exception using errcode = '22023', message = 'invalid menu draft';
        end if;
        parsed_id := (group_record.value->>'id')::uuid;
        if exists (
          select 1 from public.option_groups
          where id = parsed_id and room_id <> p_room_id
        ) then
          raise exception using
            errcode = '22023', message = 'menu entity id ownership conflict';
        end if;

        for option_record in
          select value
          from jsonb_array_elements(group_record.value->'options')
            as menu_option(value)
        loop
          if jsonb_typeof(option_record.value) <> 'object'
            or not option_record.value ?& array['id', 'name', 'priceDeltaTwd']
            or (select count(*) from jsonb_object_keys(option_record.value)) <> 3
            or coalesce(option_record.value->>'id', '') !~*
              '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
            or jsonb_typeof(option_record.value->'name') <> 'string'
            or btrim(option_record.value->>'name') = ''
            or coalesce(option_record.value->>'priceDeltaTwd', '') !~ '^[0-9]+$'
            or (option_record.value->>'priceDeltaTwd')::numeric > 2147483647 then
            raise exception using errcode = '22023', message = 'invalid menu draft';
          end if;
          parsed_id := (option_record.value->>'id')::uuid;
          if exists (
            select 1 from public.menu_options
            where id = parsed_id and room_id <> p_room_id
          ) then
            raise exception using
              errcode = '22023', message = 'menu entity id ownership conflict';
          end if;
        end loop;
      end loop;
    end loop;

    if (
      select count(*) <> count(distinct lower(
        btrim(regexp_replace(item.value->>'name', '[[:space:]]+', ' ', 'g'))
      ))
      from jsonb_array_elements(category_record.value->'items') as item(value)
    ) then
      raise exception using errcode = '22023', message = 'possible duplicate menu item';
    end if;
  end loop;

  if (
    select count(*) <> count(distinct category.value->>'id')
    from jsonb_array_elements(p_categories) as category(value)
  ) or (
    select count(*) <> count(distinct item.value->>'id')
    from jsonb_array_elements(jsonb_path_query_array(
      p_categories, '$[*].items[*]'
    )) as item(value)
  ) or (
    select count(*) <> count(distinct option_group.value->>'id')
    from jsonb_array_elements(jsonb_path_query_array(
      p_categories, '$[*].items[*].optionGroups[*]'
    )) as option_group(value)
  ) or (
    select count(*) <> count(distinct menu_option.value->>'id')
    from jsonb_array_elements(jsonb_path_query_array(
      p_categories, '$[*].items[*].optionGroups[*].options[*]'
    )) as menu_option(value)
  ) then
    raise exception using
      errcode = '22023', message = 'duplicate menu entity ids';
  end if;

  for item_record in
    select value from jsonb_array_elements(p_resolved_warnings) as resolution(value)
  loop
    if jsonb_typeof(item_record.value) <> 'object'
      or not item_record.value ?& array['jobId', 'index']
      or (select count(*) from jsonb_object_keys(item_record.value)) <> 2
      or coalesce(item_record.value->>'jobId', '') !~*
        '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      or coalesce(item_record.value->>'index', '') !~ '^[0-9]+$'
      or not exists (
        select 1 from public.recognition_jobs
        where id = (item_record.value->>'jobId')::uuid
          and room_id = p_room_id
          and (item_record.value->>'index')::integer < jsonb_array_length(warnings)
      ) then
      raise exception using errcode = '22023', message = 'invalid warning resolution';
    end if;
  end loop;
end;
$$;

create or replace function public.save_menu_draft(
  p_room_id uuid,
  p_host_user_id uuid,
  p_expected_version bigint,
  p_categories jsonb,
  p_resolved_warnings jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_room public.rooms%rowtype;
  category_record record;
  item_record record;
  group_record record;
  option_record record;
  category_id uuid;
  item_id uuid;
  group_id uuid;
  staging_offset integer;
  affected_rows bigint;
begin
  select * into target_room
  from public.rooms
  where id = p_room_id
  for update;

  if not found or target_room.host_user_id is distinct from p_host_user_id then
    raise exception using
      errcode = '42501', message = 'room not found or not owned by caller';
  end if;
  if target_room.status <> 'reviewing' then
    raise exception using
      errcode = '22023', message = 'room must be reviewing before menu save';
  end if;
  if target_room.menu_version <> p_expected_version then
    return jsonb_build_object(
      'outcome', 'stale',
      'draft', public.menu_draft_document(p_room_id)
    );
  end if;

  perform public.assert_menu_draft_payload(
    p_room_id, p_categories, p_resolved_warnings
  );

  staging_offset := 1
    + jsonb_array_length(p_categories)
    + coalesce(jsonb_array_length(jsonb_path_query_array(
        p_categories, '$[*].items[*]'
      )), 0)
    + coalesce(jsonb_array_length(jsonb_path_query_array(
        p_categories, '$[*].items[*].optionGroups[*]'
      )), 0)
    + coalesce(jsonb_array_length(jsonb_path_query_array(
        p_categories, '$[*].items[*].optionGroups[*].options[*]'
      )), 0);

  if exists (
    select 1 from public.categories
    where room_id = p_room_id and position > 2147483647 - staging_offset
    union all
    select 1 from public.menu_items
    where room_id = p_room_id and position > 2147483647 - staging_offset
    union all
    select 1 from public.option_groups
    where room_id = p_room_id and position > 2147483647 - staging_offset
    union all
    select 1 from public.menu_options
    where room_id = p_room_id and position > 2147483647 - staging_offset
  ) then
    raise exception using errcode = '22023', message = 'invalid menu positions';
  end if;

  update public.categories
  set position = position + staging_offset
  where room_id = p_room_id;
  update public.menu_items
  set position = position + staging_offset
  where room_id = p_room_id;
  update public.option_groups
  set position = position + staging_offset
  where room_id = p_room_id;
  update public.menu_options
  set position = position + staging_offset
  where room_id = p_room_id;

  for category_record in
    select value, ordinality
    from jsonb_array_elements(p_categories)
      with ordinality as category(value, ordinality)
    order by ordinality
  loop
    category_id := (category_record.value->>'id')::uuid;
    insert into public.categories as target_category (
      id, room_id, name, position
    )
    values (
      category_id, p_room_id, category_record.value->>'name',
      category_record.ordinality - 1
    )
    on conflict (id) do update
    set name = excluded.name,
        position = excluded.position
    where target_category.room_id = p_room_id;
    get diagnostics affected_rows = row_count;
    if affected_rows <> 1 then
      raise exception using
        errcode = '22023', message = 'menu entity id ownership conflict';
    end if;

    for item_record in
      select value, ordinality
      from jsonb_array_elements(category_record.value->'items')
        with ordinality as item(value, ordinality)
      order by ordinality
    loop
      item_id := (item_record.value->>'id')::uuid;
      insert into public.menu_items as target_item (
        id, room_id, category_id, name, description, base_price_twd, position
      )
      values (
        item_id,
        p_room_id,
        category_id,
        item_record.value->>'name',
        case
          when item_record.value->'description' = 'null'::jsonb then null
          else item_record.value->>'description'
        end,
        (item_record.value->>'basePriceTwd')::integer,
        item_record.ordinality - 1
      )
      on conflict (id) do update
      set category_id = excluded.category_id,
          name = excluded.name,
          description = excluded.description,
          base_price_twd = excluded.base_price_twd,
          position = excluded.position
      where target_item.room_id = p_room_id;
      get diagnostics affected_rows = row_count;
      if affected_rows <> 1 then
        raise exception using
          errcode = '22023', message = 'menu entity id ownership conflict';
      end if;

      for group_record in
        select value, ordinality
        from jsonb_array_elements(item_record.value->'optionGroups')
          with ordinality as option_group(value, ordinality)
        order by ordinality
      loop
        group_id := (group_record.value->>'id')::uuid;
        insert into public.option_groups as target_group (
          id, room_id, menu_item_id, name, min_select, max_select, position
        )
        values (
          group_id,
          p_room_id,
          item_id,
          group_record.value->>'name',
          (group_record.value->>'minSelect')::integer,
          (group_record.value->>'maxSelect')::integer,
          group_record.ordinality - 1
        )
        on conflict (id) do update
        set menu_item_id = excluded.menu_item_id,
            name = excluded.name,
            min_select = excluded.min_select,
            max_select = excluded.max_select,
            position = excluded.position
        where target_group.room_id = p_room_id;
        get diagnostics affected_rows = row_count;
        if affected_rows <> 1 then
          raise exception using
            errcode = '22023', message = 'menu entity id ownership conflict';
        end if;

        for option_record in
          select value, ordinality
          from jsonb_array_elements(group_record.value->'options')
            with ordinality as menu_option(value, ordinality)
          order by ordinality
        loop
          insert into public.menu_options as target_option (
            id, room_id, option_group_id, name, price_delta_twd, position
          )
          values (
            (option_record.value->>'id')::uuid,
            p_room_id,
            group_id,
            option_record.value->>'name',
            (option_record.value->>'priceDeltaTwd')::integer,
            option_record.ordinality - 1
          )
          on conflict (id) do update
          set option_group_id = excluded.option_group_id,
              name = excluded.name,
              price_delta_twd = excluded.price_delta_twd,
              position = excluded.position
          where target_option.room_id = p_room_id;
          get diagnostics affected_rows = row_count;
          if affected_rows <> 1 then
            raise exception using
              errcode = '22023', message = 'menu entity id ownership conflict';
          end if;
        end loop;
      end loop;
    end loop;
  end loop;

  delete from public.menu_options as menu_option
  where menu_option.room_id = p_room_id
    and not exists (
      select 1
      from jsonb_array_elements_text(jsonb_path_query_array(
        p_categories, '$[*].items[*].optionGroups[*].options[*].id'
      )) as payload(id)
      where payload.id = menu_option.id::text
    );
  delete from public.option_groups as option_group
  where option_group.room_id = p_room_id
    and not exists (
      select 1
      from jsonb_array_elements_text(jsonb_path_query_array(
        p_categories, '$[*].items[*].optionGroups[*].id'
      )) as payload(id)
      where payload.id = option_group.id::text
    );
  delete from public.menu_items as menu_item
  where menu_item.room_id = p_room_id
    and not exists (
      select 1
      from jsonb_array_elements_text(jsonb_path_query_array(
        p_categories, '$[*].items[*].id'
      )) as payload(id)
      where payload.id = menu_item.id::text
    );
  delete from public.categories as category
  where category.room_id = p_room_id
    and not exists (
      select 1
      from jsonb_array_elements_text(jsonb_path_query_array(
        p_categories, '$[*].id'
      )) as payload(id)
      where payload.id = category.id::text
    );

  update public.recognition_jobs as recognition_job
  set resolved_warning_indexes = coalesce((
        select array_agg(
          distinct (resolution.value->>'index')::integer
          order by (resolution.value->>'index')::integer
        )
        from jsonb_array_elements(p_resolved_warnings) as resolution(value)
        where resolution.value->>'jobId' = recognition_job.id::text
      ), '{}'::integer[]),
      warnings_resolved_at = case
        when jsonb_array_length(recognition_job.warnings) > 0
          and not exists (
            select 1
            from generate_series(
              0, jsonb_array_length(recognition_job.warnings) - 1
            ) as warning_index
            where not exists (
              select 1
              from jsonb_array_elements(p_resolved_warnings) as resolution(value)
              where resolution.value->>'jobId' = recognition_job.id::text
                and (resolution.value->>'index')::integer = warning_index
            )
          ) then now()
        else null
      end
  where recognition_job.room_id = p_room_id;

  update public.rooms
  set menu_version = menu_version + 1,
      last_activity_at = now()
  where id = p_room_id;

  return jsonb_build_object(
    'outcome', 'saved',
    'draft', public.menu_draft_document(p_room_id)
  );
end;
$$;

create or replace function public.publish_menu_snapshot(
  p_room_id uuid,
  p_host_user_id uuid,
  p_expected_version bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_room public.rooms%rowtype;
  raw_token text;
  snapshot jsonb;
begin
  select * into target_room
  from public.rooms
  where id = p_room_id
  for update;

  if not found or target_room.host_user_id is distinct from p_host_user_id then
    raise exception using
      errcode = '42501', message = 'room not found or not owned by caller';
  end if;
  if target_room.status <> 'reviewing' then
    raise exception using
      errcode = '22023', message = 'room must be reviewing before publication';
  end if;
  if target_room.menu_version <> p_expected_version then
    raise exception using errcode = '40001', message = 'stale menu version';
  end if;
  if not exists (
    select 1 from public.menu_items where room_id = p_room_id
  ) then
    raise exception using
      errcode = '22023', message = 'menu must contain at least one item';
  end if;
  if exists (
    select 1 from public.categories where room_id = p_room_id and btrim(name) = ''
    union all
    select 1 from public.menu_items where room_id = p_room_id and btrim(name) = ''
    union all
    select 1 from public.option_groups where room_id = p_room_id and btrim(name) = ''
    union all
    select 1 from public.menu_options where room_id = p_room_id and btrim(name) = ''
  ) then
    raise exception using errcode = '22023', message = 'menu names cannot be empty';
  end if;
  if exists (
    select 1
    from public.menu_items
    where room_id = p_room_id
    group by category_id, lower(
      btrim(regexp_replace(name, '[[:space:]]+', ' ', 'g'))
    )
    having count(*) > 1
  ) then
    raise exception using errcode = '22023', message = 'possible duplicate menu item';
  end if;
  if exists (
    select 1
    from public.option_groups as option_group
    left join public.menu_options as menu_option
      on menu_option.option_group_id = option_group.id
    where option_group.room_id = p_room_id
    group by option_group.id
    having option_group.min_select < 0
      or option_group.max_select < 1
      or option_group.min_select > option_group.max_select
      or option_group.max_select > count(menu_option.id)
  ) then
    raise exception using errcode = '22023', message = 'menu option bounds are invalid';
  end if;
  if exists (
    select 1
    from public.recognition_jobs as recognition_job
    cross join lateral generate_series(
      0, jsonb_array_length(recognition_job.warnings) - 1
    ) as warning_index
    where recognition_job.room_id = p_room_id
      and recognition_job.warnings_resolved_at is null
      and not warning_index = any(recognition_job.resolved_warning_indexes)
  ) then
    raise exception using
      errcode = '22023', message = 'recognition warnings must be resolved';
  end if;

  raw_token := encode(extensions.gen_random_bytes(16), 'hex');
  update public.rooms
  set status = 'open',
      invite_token_hash = extensions.digest(raw_token, 'sha256'),
      last_activity_at = now()
  where id = p_room_id;

  snapshot := public.menu_snapshot_document(p_room_id);
  insert into public.published_menu_snapshots (
    room_id, menu_version, snapshot
  ) values (p_room_id, target_room.menu_version, snapshot);

  return jsonb_build_object('inviteToken', raw_token, 'snapshot', snapshot);
end;
$$;

create function public.get_published_menu_snapshot(p_room_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select published_snapshot.snapshot
  from public.published_menu_snapshots as published_snapshot
  where published_snapshot.room_id = p_room_id
  order by published_snapshot.menu_version desc
  limit 1;
$$;

create function public.rotate_room_invite_for_host(
  p_room_id uuid,
  p_host_user_id uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_room public.rooms%rowtype;
  raw_token text;
begin
  select * into target_room
  from public.rooms
  where id = p_room_id
  for update;

  if not found or target_room.host_user_id is distinct from p_host_user_id then
    raise exception using
      errcode = '42501', message = 'room not found or not owned by caller';
  end if;
  if target_room.status <> 'open' then
    raise exception using
      errcode = '22023', message = 'only open room invites can be rotated';
  end if;

  raw_token := encode(extensions.gen_random_bytes(16), 'hex');
  update public.rooms
  set invite_token_hash = extensions.digest(raw_token, 'sha256'),
      version = version + 1,
      last_activity_at = now()
  where id = p_room_id;
  return raw_token;
end;
$$;

revoke all on function public.assert_menu_draft_payload(uuid, jsonb, jsonb)
from public, anon, authenticated, service_role;
revoke all on function public.get_published_menu_snapshot(uuid)
from public, anon, authenticated;
revoke all on function public.rotate_room_invite_for_host(uuid, uuid)
from public, anon, authenticated;
grant execute on function public.get_published_menu_snapshot(uuid)
to service_role;
grant execute on function public.rotate_room_invite_for_host(uuid, uuid)
to service_role;

revoke execute on function public.rotate_room_invite(uuid)
from anon, authenticated;
