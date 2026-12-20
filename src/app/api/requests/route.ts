import { NextRequest, NextResponse } from "next/server";
import { validateNewRequest } from "@/lib/assign";
import { createRequest, listRequests } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const priorityParam = searchParams.get("priority");
    const assignmentParam = searchParams.get("assignment");

    let items = listRequests();

    if (priorityParam && priorityParam !== "all") {
      const priorityNum = Number(priorityParam);
      if (![1, 2, 3].includes(priorityNum)) {
        return NextResponse.json(
          { error: "Priority filter must be 1, 2, 3, or all." },
          { status: 400 }
        );
      }
      items = items.filter((req) => req.priority === priorityNum);
    }

    if (assignmentParam && assignmentParam !== "all") {
      if (assignmentParam === "assigned") {
        items = items.filter((req) => req.assignedAgentId !== null);
      } else if (assignmentParam === "unassigned") {
        items = items.filter((req) => req.assignedAgentId === null);
      } else if (
        assignmentParam === "no_matching_skill" ||
        assignmentParam === "no_capacity"
      ) {
        items = items.filter(
          (req) => req.unassignedReason === assignmentParam
        );
      } else {
        return NextResponse.json(
          {
            error:
              "Assignment filter must be all, assigned, unassigned, no_matching_skill, or no_capacity.",
          },
          { status: 400 }
        );
      }
    }

    return NextResponse.json({ requests: items });
  } catch (err) {
    console.error("Failed to list requests:", err);
    return NextResponse.json(
      { error: "Could not load requests." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400 }
    );
  }

  const validation = validateNewRequest(body);
  if (validation.error || !validation.data) {
    return NextResponse.json(
      { error: validation.error || "Invalid request input." },
      { status: 400 }
    );
  }

  try {
    const created = createRequest(validation.data);
    return NextResponse.json({ request: created }, { status: 201 });
  } catch (err) {
    console.error("Failed to create request:", err);
    return NextResponse.json(
      { error: "Could not save request." },
      { status: 500 }
    );
  }
}
