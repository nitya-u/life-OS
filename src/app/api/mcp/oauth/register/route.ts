import { NextResponse } from "next/server";
import { registerClient } from "@/lib/mcp/oauth";

/** RFC 7591 dynamic client registration (the Claude app registers itself here). */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    return NextResponse.json(await registerClient(body), { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: "invalid_client_metadata", error_description: String((e as Error).message) }, { status: 400 });
  }
}
