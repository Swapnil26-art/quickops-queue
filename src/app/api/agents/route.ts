import { NextResponse } from "next/server";
import { listAgentsWithLoad } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const agents = listAgentsWithLoad();
    return NextResponse.json({ agents });
  } catch (err) {
    console.error("Failed to list agents:", err);
    return NextResponse.json(
      { error: "Could not load agents." },
      { status: 500 }
    );
  }
}
