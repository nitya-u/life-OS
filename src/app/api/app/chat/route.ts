import { NextResponse } from "next/server";
import { verifyDevice } from "@/lib/widget/devices";
import { handleChat } from "@/lib/brain/chat-handler";

export const maxDuration = 300;

/** Martha's chat for the native app's Haven button. Same brain as the web panel; auth is the paired device token. */
export async function POST(req: Request) {
  if (!(await verifyDevice(req.headers.get("authorization")))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return handleChat(req);
}
