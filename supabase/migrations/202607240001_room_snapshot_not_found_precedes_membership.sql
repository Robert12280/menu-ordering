create or replace function public.room_snapshot(p_room_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  caller_participant_id uuid;
  target_room public.rooms%rowtype;
  published_menu jsonb;
begin
  if auth.uid() is null then
    raise exception using errcode = '42501', message = 'authentication required';
  end if;

  select rooms.*
  into target_room
  from public.rooms
  where rooms.id = p_room_id;

  if not found then
    raise exception using errcode = 'P2006', message = 'room not found';
  end if;

  select participants.id
  into caller_participant_id
  from public.participants
  where participants.room_id = p_room_id
    and participants.user_id = auth.uid();

  if not found then
    raise exception using errcode = 'P2001', message = 'room membership required';
  end if;

  select published_menu_snapshots.snapshot
  into published_menu
  from public.published_menu_snapshots
  where published_menu_snapshots.room_id = p_room_id
  order by published_menu_snapshots.menu_version desc
  limit 1;

  return pg_catalog.jsonb_build_object(
    'schemaVersion', 1,
    'room', pg_catalog.jsonb_build_object(
      'id', target_room.id,
      'status', target_room.status,
      'currency', target_room.currency,
      'version', target_room.version,
      'menuVersion', target_room.menu_version,
      'lockedAt', target_room.locked_at,
      'expiresAt', target_room.expires_at
    ),
    'menu', published_menu,
    'currentParticipantId', caller_participant_id,
    'participants', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', participants.id,
          'nickname', participants.nickname,
          'role', participants.role,
          'createdAt', participants.created_at
        )
        order by participants.created_at, participants.id
      )
      from public.participants
      where participants.room_id = p_room_id
    ), '[]'::jsonb),
    'orderLines', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', order_lines.id,
          'participantId', order_lines.participant_id,
          'itemId', order_lines.item_id,
          'optionSignature', order_lines.option_signature,
          'quantity', order_lines.quantity,
          'unitPriceTwd', order_lines.unit_price_twd,
          'version', order_lines.version,
          'updatedAt', order_lines.updated_at,
          'options', coalesce((
            select pg_catalog.jsonb_agg(
              pg_catalog.jsonb_build_object(
                'optionGroupId', order_line_options.option_group_id,
                'optionId', order_line_options.option_id
              )
              order by order_line_options.option_group_id, order_line_options.option_id
            )
            from public.order_line_options
            where order_line_options.order_line_id = order_lines.id
          ), '[]'::jsonb)
        )
        order by order_lines.created_at, order_lines.id
      )
      from public.order_lines
      where order_lines.room_id = p_room_id
    ), '[]'::jsonb),
    'notices', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', room_notices.id,
          'type', room_notices.notice_type,
          'affectedParticipantId', room_notices.affected_participant_id,
          'payload', room_notices.payload,
          'createdAt', room_notices.created_at,
          'readAt', room_notices.read_at
        )
        order by room_notices.created_at, room_notices.id
      )
      from public.room_notices
      where room_notices.room_id = p_room_id
        and (
          room_notices.affected_participant_id is null
          or room_notices.affected_participant_id = caller_participant_id
        )
    ), '[]'::jsonb)
  );
end;
$$;
