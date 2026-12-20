import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { getAgentsWithLoad, runAssignmentLogic } from "./assign.ts";
import type {
  Agent,
  AgentWithLoad,
  NewRequestInput,
  Priority,
  RequestItem,
  Skill,
  UnassignedReason,
} from "./types.ts";

interface SeedFile {
  agents: Array<{
    id: string;
    name: string;
    skills: Skill[];
    capacityPoints: number;
  }>;
  requests: Array<{
    id: string;
    title: string;
    priority: Priority;
    createdAt: string;
    skill: Skill;
    effortPoints: number;
  }>;
}

const DEFAULT_DB_PATH = path.join(process.cwd(), "data", "quickops.db");
const SEED_PATH = path.join(process.cwd(), "seed.json");

let cachedDb: DatabaseSync | null = null;
let cachedDbPath: string | null = null;

function createTables(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS agents (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      skills TEXT NOT NULL,
      capacity INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS requests (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      priority INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      skill TEXT NOT NULL,
      effort_points INTEGER NOT NULL,
      assigned_agent_id TEXT,
      unassigned_reason TEXT,
      FOREIGN KEY (assigned_agent_id) REFERENCES agents(id)
    );
  `);
}

function seedIfEmpty(db: DatabaseSync) {
  const agentCountRow = db
    .prepare("SELECT COUNT(*) as count FROM agents")
    .get() as { count: number };

  if (agentCountRow.count > 0) {
    return;
  }

  const raw = fs.readFileSync(SEED_PATH, "utf-8");
  const seed = JSON.parse(raw) as SeedFile;

  const insertAgent = db.prepare(
    "INSERT INTO agents (id, name, skills, capacity) VALUES (?, ?, ?, ?)"
  );
  const insertRequest = db.prepare(
    `INSERT INTO requests
      (id, title, priority, created_at, skill, effort_points, assigned_agent_id, unassigned_reason)
     VALUES (?, ?, ?, ?, ?, ?, NULL, NULL)`
  );

  db.exec("BEGIN");
  try {
    for (const agent of seed.agents) {
      insertAgent.run(
        agent.id,
        agent.name,
        JSON.stringify(agent.skills),
        agent.capacityPoints
      );
    }

    for (const req of seed.requests) {
      insertRequest.run(
        req.id,
        req.title,
        req.priority,
        req.createdAt,
        req.skill,
        req.effortPoints
      );
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function getDb(customPath?: string): DatabaseSync {
  const targetPath = customPath || process.env.QUICKOPS_DB_PATH || DEFAULT_DB_PATH;

  if (cachedDb && cachedDbPath === targetPath) {
    return cachedDb;
  }

  // Create the data folder automatically if it doesn't exist yet
  const dir = path.dirname(targetPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(targetPath);
  db.exec("PRAGMA busy_timeout = 5000;");
  createTables(db);
  seedIfEmpty(db);

  cachedDb = db;
  cachedDbPath = targetPath;
  return db;
}

// Helper for tests to close the cached connection cleanly
export function closeDb() {
  if (cachedDb) {
    cachedDb.close();
    cachedDb = null;
    cachedDbPath = null;
  }
}

function mapAgentRow(row: Record<string, unknown>): Agent {
  return {
    id: String(row.id),
    name: String(row.name),
    skills: JSON.parse(String(row.skills)) as Skill[],
    capacity: Number(row.capacity),
  };
}

function mapRequestRow(row: Record<string, unknown>): RequestItem {
  return {
    id: String(row.id),
    title: String(row.title),
    priority: Number(row.priority) as Priority,
    createdAt: String(row.created_at),
    skill: String(row.skill) as Skill,
    effortPoints: Number(row.effort_points),
    assignedAgentId:
      row.assigned_agent_id === null ? null : String(row.assigned_agent_id),
    unassignedReason:
      row.unassigned_reason === null
        ? null
        : (String(row.unassigned_reason) as UnassignedReason),
  };
}

export function listAgents(customPath?: string): Agent[] {
  const db = getDb(customPath);
  const rows = db
    .prepare("SELECT id, name, skills, capacity FROM agents ORDER BY id ASC")
    .all() as Array<Record<string, unknown>>;
  return rows.map(mapAgentRow);
}

export function listRequests(customPath?: string): RequestItem[] {
  const db = getDb(customPath);
  const rows = db
    .prepare(
      `SELECT id, title, priority, created_at, skill, effort_points, assigned_agent_id, unassigned_reason
       FROM requests
       ORDER BY priority ASC, created_at ASC, id ASC`
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map(mapRequestRow);
}

export function listAgentsWithLoad(customPath?: string): AgentWithLoad[] {
  const agents = listAgents(customPath);
  const requests = listRequests(customPath);
  return getAgentsWithLoad(agents, requests);
}

function generateNextRequestId(db: DatabaseSync): string {
  const rows = db
    .prepare("SELECT id FROM requests")
    .all() as Array<{ id: string }>;

  let maxNum = 100;
  for (const row of rows) {
    const match = /^R(\d+)$/.exec(row.id);
    if (match) {
      const num = Number(match[1]);
      if (num > maxNum) {
        maxNum = num;
      }
    }
  }

  return `R${maxNum + 1}`;
}

export function createRequest(
  input: NewRequestInput,
  customPath?: string
): RequestItem {
  const db = getDb(customPath);
  const id = generateNextRequestId(db);
  const createdAt = new Date().toISOString();

  db.prepare(
    `INSERT INTO requests
      (id, title, priority, created_at, skill, effort_points, assigned_agent_id, unassigned_reason)
     VALUES (?, ?, ?, ?, ?, ?, NULL, NULL)`
  ).run(id, input.title, input.priority, createdAt, input.skill, input.effortPoints);

  return {
    id,
    title: input.title,
    priority: input.priority,
    createdAt,
    skill: input.skill,
    effortPoints: input.effortPoints,
    assignedAgentId: null,
    unassignedReason: null,
  };
}

export function runAndSaveAssignment(customPath?: string) {
  const db = getDb(customPath);
  const agents = listAgents(customPath);
  const requests = listRequests(customPath);

  const result = runAssignmentLogic(agents, requests);

  const updateStmt = db.prepare(
    `UPDATE requests
     SET assigned_agent_id = ?, unassigned_reason = ?
     WHERE id = ? AND assigned_agent_id IS NULL`
  );

  db.exec("BEGIN");
  try {
    for (const item of result.updates) {
      updateStmt.run(item.assignedAgentId, item.unassignedReason, item.requestId);
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return {
    assignedCount: result.assigned.length,
    assigned: result.assigned,
    unassignedIds: result.unassigned.map((item) => item.requestId),
    unassigned: result.unassigned,
  };
}
