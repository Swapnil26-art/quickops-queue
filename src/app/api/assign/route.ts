import { NextResponse } from "next/server";
import { runAndSaveAssignment } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const summary = runAndSaveAssignment();
    return NextResponse.json(summary);
  } catch (err) {
    console.error("Failed to run assignment:", err);
    return NextResponse.json(
      { error: "Could not run assignment." },
      { status: 500 }
    );
  }
}
