import { NextResponse } from "next/server";
import { protectedResourceMetadata } from "@/lib/mcp/oauth";

export function GET() {
  return NextResponse.json(protectedResourceMetadata(), { headers: { "Access-Control-Allow-Origin": "*" } });
}
