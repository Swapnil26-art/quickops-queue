import { ALLOWED_SKILLS } from "./types.ts";
import type {
  Agent,
  AgentWithLoad,
  AssignResult,
  NewRequestInput,
  Priority,
  RequestItem,
  Skill,
} from "./types.ts";

// Helper to compare string IDs in ascending order (e.g. A1 < A2, R101 < R102)
function compareIds(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

// Compute used and remaining capacity for each agent from all assigned requests
export function getAgentsWithLoad(
  agents: Agent[],
  requests: RequestItem[]
): AgentWithLoad[] {
  const usedByAgent: Record<string, number> = {};
  const countByAgent: Record<string, number> = {};

  for (const agent of agents) {
    usedByAgent[agent.id] = 0;
    countByAgent[agent.id] = 0;
  }

  for (const req of requests) {
    if (req.assignedAgentId && req.assignedAgentId in usedByAgent) {
      usedByAgent[req.assignedAgentId] += req.effortPoints;
      countByAgent[req.assignedAgentId] += 1;
    }
  }

  return agents
    .slice()
    .sort((a, b) => compareIds(a.id, b.id))
    .map((agent) => {
      const used = usedByAgent[agent.id] || 0;
      return {
        ...agent,
        usedCapacity: used,
        remainingCapacity: agent.capacity - used,
        assignedCount: countByAgent[agent.id] || 0,
      };
    });
}

// Deterministic assignment algorithm.
// Only processes unassigned requests and never changes existing assignments.
export function runAssignmentLogic(
  agents: Agent[],
  requests: RequestItem[]
): AssignResult {
  // Track remaining capacity for every agent, subtracting already-assigned work first
  const remaining: Record<string, number> = {};
  for (const agent of agents) {
    remaining[agent.id] = agent.capacity;
  }
  for (const req of requests) {
    if (req.assignedAgentId && req.assignedAgentId in remaining) {
      remaining[req.assignedAgentId] -= req.effortPoints;
    }
  }

  // Pick only unassigned requests and sort them by priority, createdAt, then id
  const queue = requests
    .filter((req) => req.assignedAgentId === null)
    .sort((a, b) => {
      if (a.priority !== b.priority) {
        return a.priority - b.priority;
      }
      const timeA = Date.parse(a.createdAt);
      const timeB = Date.parse(b.createdAt);
      if (timeA !== timeB) {
        return timeA - timeB;
      }
      return compareIds(a.id, b.id);
    });

  const updates: AssignResult["updates"] = [];
  const assigned: AssignResult["assigned"] = [];
  const unassigned: AssignResult["unassigned"] = [];

  for (const req of queue) {
    // 1. Check which agents have the skill needed for this request
    const skilledAgents = agents.filter((agent) =>
      agent.skills.includes(req.skill)
    );

    if (skilledAgents.length === 0) {
      updates.push({
        requestId: req.id,
        assignedAgentId: null,
        unassignedReason: "no_matching_skill",
      });
      unassigned.push({ requestId: req.id, reason: "no_matching_skill" });
      continue;
    }

    // 2. Keep only skilled agents with enough remaining capacity
    const eligibleAgents = skilledAgents.filter(
      (agent) => remaining[agent.id] >= req.effortPoints
    );

    if (eligibleAgents.length === 0) {
      updates.push({
        requestId: req.id,
        assignedAgentId: null,
        unassignedReason: "no_capacity",
      });
      unassigned.push({ requestId: req.id, reason: "no_capacity" });
      continue;
    }

    // 3. Pick agent with the most capacity left after assignment; tie-break by lowest ID
    let bestAgent = eligibleAgents[0];
    let bestRemainingAfter = remaining[bestAgent.id] - req.effortPoints;

    for (let i = 1; i < eligibleAgents.length; i++) {
      const candidate = eligibleAgents[i];
      const candidateRemainingAfter = remaining[candidate.id] - req.effortPoints;

      if (candidateRemainingAfter > bestRemainingAfter) {
        bestAgent = candidate;
        bestRemainingAfter = candidateRemainingAfter;
      } else if (
        candidateRemainingAfter === bestRemainingAfter &&
        compareIds(candidate.id, bestAgent.id) < 0
      ) {
        bestAgent = candidate;
        bestRemainingAfter = candidateRemainingAfter;
      }
    }

    // 4. Commit the choice in our working remaining capacity map
    remaining[bestAgent.id] -= req.effortPoints;

    updates.push({
      requestId: req.id,
      assignedAgentId: bestAgent.id,
      unassignedReason: null,
    });
    assigned.push({ requestId: req.id, agentId: bestAgent.id });
  }

  return { updates, assigned, unassigned };
}

// Validate body for creating a new request
export function validateNewRequest(
  body: unknown
): { data?: NewRequestInput; error?: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Request body must be a JSON object." };
  }

  const input = body as Record<string, unknown>;

  if (typeof input.title !== "string") {
    return { error: "Title is required and must be a string." };
  }
  const title = input.title.trim();
  if (title.length < 3 || title.length > 120) {
    return { error: "Title must be between 3 and 120 characters." };
  }

  if (
    typeof input.priority !== "number" ||
    !Number.isInteger(input.priority) ||
    input.priority < 1 ||
    input.priority > 3
  ) {
    return { error: "Priority must be 1, 2, or 3." };
  }

  if (
    typeof input.skill !== "string" ||
    !ALLOWED_SKILLS.includes(input.skill as Skill)
  ) {
    return { error: "Skill must be one of: api, ui, data, security." };
  }

  if (
    typeof input.effortPoints !== "number" ||
    !Number.isInteger(input.effortPoints) ||
    input.effortPoints < 1 ||
    input.effortPoints > 5
  ) {
    return { error: "Effort points must be a whole number from 1 to 5." };
  }

  return {
    data: {
      title,
      priority: input.priority as Priority,
      skill: input.skill as Skill,
      effortPoints: input.effortPoints,
    },
  };
}
