import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  getAgentsWithLoad,
  runAssignmentLogic,
  validateNewRequest,
} from "../src/lib/assign.ts";
import {
  closeDb,
  createRequest,
  listAgents,
  listRequests,
  runAndSaveAssignment,
} from "../src/lib/db.ts";
import type { Agent, RequestItem } from "../src/lib/types.ts";

const seedAgents: Agent[] = [
  { id: "A1", name: "Anika", skills: ["api", "ui"], capacity: 4 },
  { id: "A2", name: "Dev", skills: ["api", "data"], capacity: 5 },
  { id: "A3", name: "Mira", skills: ["ui", "data"], capacity: 3 },
];

describe("QuickOps assignment logic", () => {
  it("records no_matching_skill when no agent has the required skill", () => {
    const requests: RequestItem[] = [
      {
        id: "R1",
        title: "Security audit",
        priority: 1,
        createdAt: "2026-11-10T09:00:00Z",
        skill: "security",
        effortPoints: 1,
        assignedAgentId: null,
        unassignedReason: null,
      },
    ];

    const result = runAssignmentLogic(seedAgents, requests);
    assert.equal(result.assigned.length, 0);
    assert.deepEqual(result.unassigned, [
      { requestId: "R1", reason: "no_matching_skill" },
    ]);
  });

  it("records no_capacity when skilled agents do not have enough remaining capacity", () => {
    const agents: Agent[] = [
      { id: "A1", name: "Anika", skills: ["api"], capacity: 2 },
    ];
    const requests: RequestItem[] = [
      {
        id: "R1",
        title: "Big API refactor",
        priority: 1,
        createdAt: "2026-11-10T09:00:00Z",
        skill: "api",
        effortPoints: 3,
        assignedAgentId: null,
        unassignedReason: null,
      },
    ];

    const result = runAssignmentLogic(agents, requests);
    assert.equal(result.assigned.length, 0);
    assert.deepEqual(result.unassigned, [
      { requestId: "R1", reason: "no_capacity" },
    ]);
  });

  it("breaks ties by lowest agent ID when remaining capacity after assignment is equal", () => {
    const agents: Agent[] = [
      { id: "A3", name: "Mira", skills: ["data"], capacity: 4 },
      { id: "A1", name: "Anika", skills: ["data"], capacity: 4 },
      { id: "A2", name: "Dev", skills: ["data"], capacity: 4 },
    ];
    const requests: RequestItem[] = [
      {
        id: "R1",
        title: "Data migration",
        priority: 1,
        createdAt: "2026-11-10T09:00:00Z",
        skill: "data",
        effortPoints: 2,
        assignedAgentId: null,
        unassignedReason: null,
      },
    ];

    const result = runAssignmentLogic(agents, requests);
    assert.deepEqual(result.assigned, [{ requestId: "R1", agentId: "A1" }]);
  });

  it("sorts unassigned requests by priority, then createdAt, then request ID", () => {
    const agents: Agent[] = [
      { id: "A1", name: "Anika", skills: ["api"], capacity: 2 },
    ];
    const requests: RequestItem[] = [
      {
        id: "R20",
        title: "Same time later ID",
        priority: 1,
        createdAt: "2026-11-10T09:00:00Z",
        skill: "api",
        effortPoints: 2,
        assignedAgentId: null,
        unassignedReason: null,
      },
      {
        id: "R10",
        title: "Same time earlier ID",
        priority: 1,
        createdAt: "2026-11-10T09:00:00Z",
        skill: "api",
        effortPoints: 2,
        assignedAgentId: null,
        unassignedReason: null,
      },
      {
        id: "R01",
        title: "Lower priority earlier time",
        priority: 2,
        createdAt: "2026-11-10T08:00:00Z",
        skill: "api",
        effortPoints: 1,
        assignedAgentId: null,
        unassignedReason: null,
      },
    ];

    const result = runAssignmentLogic(agents, requests);
    assert.deepEqual(result.assigned, [{ requestId: "R10", agentId: "A1" }]);
    assert.deepEqual(result.unassigned, [
      { requestId: "R20", reason: "no_capacity" },
      { requestId: "R01", reason: "no_capacity" },
    ]);
  });

  it("handles the supplied seed data and stays idempotent on a second run", () => {
    const raw = fs.readFileSync(path.join(process.cwd(), "seed.json"), "utf-8");
    const seed = JSON.parse(raw);

    const agents: Agent[] = seed.agents.map(
      (a: { id: string; name: string; skills: Agent["skills"]; capacityPoints: number }) => ({
        id: a.id,
        name: a.name,
        skills: a.skills,
        capacity: a.capacityPoints,
      })
    );

    const requests: RequestItem[] = seed.requests.map(
      (r: Omit<RequestItem, "assignedAgentId" | "unassignedReason">) => ({
        ...r,
        assignedAgentId: null,
        unassignedReason: null,
      })
    );

    const firstRun = runAssignmentLogic(agents, requests);
    assert.deepEqual(firstRun.assigned, [
      { requestId: "R101", agentId: "A2" },
      { requestId: "R103", agentId: "A3" },
      { requestId: "R102", agentId: "A1" },
      { requestId: "R107", agentId: "A1" },
      { requestId: "R104", agentId: "A2" },
      { requestId: "R109", agentId: "A2" },
    ]);
    assert.deepEqual(firstRun.unassigned, [
      { requestId: "R105", reason: "no_matching_skill" },
      { requestId: "R106", reason: "no_capacity" },
      { requestId: "R108", reason: "no_capacity" },
    ]);

    // Apply first run updates to requests
    const updatedRequests = requests.map((req) => {
      const update = firstRun.updates.find((u) => u.requestId === req.id);
      if (!update) return req;
      return {
        ...req,
        assignedAgentId: update.assignedAgentId,
        unassignedReason: update.unassignedReason,
      };
    });

    const loadAfterFirst = getAgentsWithLoad(agents, updatedRequests);
    assert.equal(loadAfterFirst[0].remainingCapacity, 0); // A1
    assert.equal(loadAfterFirst[1].remainingCapacity, 0); // A2
    assert.equal(loadAfterFirst[2].remainingCapacity, 1); // A3

    // Second run with no new requests should change nothing
    const secondRun = runAssignmentLogic(agents, updatedRequests);
    assert.equal(secondRun.assigned.length, 0);
    assert.deepEqual(secondRun.unassigned, [
      { requestId: "R105", reason: "no_matching_skill" },
      { requestId: "R106", reason: "no_capacity" },
      { requestId: "R108", reason: "no_capacity" },
    ]);
  });
});

describe("Request validation", () => {
  it("accepts a valid request payload and trims title", () => {
    const res = validateNewRequest({
      title: "  Fix queue bug  ",
      priority: 1,
      skill: "api",
      effortPoints: 3,
    });

    assert.equal(res.error, undefined);
    assert.deepEqual(res.data, {
      title: "Fix queue bug",
      priority: 1,
      skill: "api",
      effortPoints: 3,
    });
  });

  it("rejects invalid inputs with readable errors", () => {
    assert.ok(validateNewRequest(null).error);
    assert.ok(validateNewRequest([]).error);
    assert.ok(
      validateNewRequest({
        title: "hi",
        priority: 1,
        skill: "api",
        effortPoints: 1,
      }).error
    );
    assert.ok(
      validateNewRequest({
        title: "Valid title",
        priority: 4,
        skill: "api",
        effortPoints: 1,
      }).error
    );
    assert.ok(
      validateNewRequest({
        title: "Valid title",
        priority: 2,
        skill: "devops",
        effortPoints: 1,
      }).error
    );
    assert.ok(
      validateNewRequest({
        title: "Valid title",
        priority: 2,
        skill: "ui",
        effortPoints: 6,
      }).error
    );
  });
});

describe("SQLite persistence", () => {
  it("seeds on first run and keeps new requests and assignments after reopen", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "quickops-test-"));
    const dbFile = path.join(tmpDir, "test.db");

    try {
      // First open seeds agents and requests
      assert.equal(listAgents(dbFile).length, 3);
      assert.equal(listRequests(dbFile).length, 9);

      const created = createRequest(
        {
          title: "Small UI tweak",
          priority: 3,
          skill: "ui",
          effortPoints: 1,
        },
        dbFile
      );
      assert.equal(created.id, "R110");

      const firstRun = runAndSaveAssignment(dbFile);
      assert.equal(firstRun.assignedCount, 7);

      // Simulate server restart by closing and reopening the DB file
      closeDb();

      const afterRestart = listRequests(dbFile);
      assert.equal(afterRestart.length, 10);
      const r110 = afterRestart.find((r) => r.id === "R110");
      assert.equal(r110?.assignedAgentId, "A3");

      // Second run should assign 0 new requests
      const secondRun = runAndSaveAssignment(dbFile);
      assert.equal(secondRun.assignedCount, 0);
      assert.deepEqual(secondRun.unassignedIds, ["R105", "R106", "R108"]);
    } finally {
      closeDb();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
