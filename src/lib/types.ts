export const ALLOWED_SKILLS = ["api", "ui", "data", "security"] as const;

export type Skill = (typeof ALLOWED_SKILLS)[number];

export type Priority = 1 | 2 | 3;

export type UnassignedReason = "no_matching_skill" | "no_capacity";

export interface Agent {
  id: string;
  name: string;
  skills: Skill[];
  capacity: number;
}

export interface AgentWithLoad extends Agent {
  usedCapacity: number;
  remainingCapacity: number;
  assignedCount: number;
}

export interface RequestItem {
  id: string;
  title: string;
  priority: Priority;
  createdAt: string;
  skill: Skill;
  effortPoints: number;
  assignedAgentId: string | null;
  unassignedReason: UnassignedReason | null;
}

export interface NewRequestInput {
  title: string;
  priority: Priority;
  skill: Skill;
  effortPoints: number;
}

export interface AssignResult {
  updates: Array<{
    requestId: string;
    assignedAgentId: string | null;
    unassignedReason: UnassignedReason | null;
  }>;
  assigned: Array<{
    requestId: string;
    agentId: string;
  }>;
  unassigned: Array<{
    requestId: string;
    reason: UnassignedReason;
  }>;
}
