import { NextResponse } from "next/server";
import { currentOwner } from "@/lib/supabase/server";
import { handleChat } from "@/lib/brain/chat-handler";

export const maxDuration = 300;

export async function POST(req: Request) {
  if (!(await currentOwner())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return handleChat(req);
}
