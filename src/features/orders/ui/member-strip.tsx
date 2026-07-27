import type { RoomMember } from "@/features/rooms/domain/room-snapshot";

interface MemberStripProps {
  members: RoomMember[];
  currentParticipantId: string;
}

export function MemberStrip({
  members,
  currentParticipantId,
}: MemberStripProps) {
  return (
    <ul className="member-strip" aria-label="房間成員">
      {members.map((member) => {
        const current = member.id === currentParticipantId;
        return (
          <li key={member.id} aria-current={current ? "true" : undefined}>
            <span
              className={member.online ? "member-dot online" : "member-dot"}
              aria-hidden="true"
            />
            <span>{member.nickname}{current ? "（你）" : ""}</span>
            <span className="member-presence">
              {member.online ? "在線" : "離線"}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
