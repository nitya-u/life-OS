import { NextResponse } from "next/server";
import { authServerMetadata } from "@/lib/mcp/oauth";

export function GET() {
  return NextResponse.json(authServerMetadata(), { headers: { "Access-Control-Allow-Origin": "*" } });
}
