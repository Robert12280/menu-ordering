import { NextResponse } from "next/server";
import { createRoom } from "@/features/rooms/server/rooms";

export async function POST() {
  try {
    const room = await createRoom();
    return NextResponse.json({ roomId: room.id }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: { code: "room_creation_failed" } },
      { status: 500 },
    );
  }
}
