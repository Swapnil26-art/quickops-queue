"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  AgentWithLoad,
  RequestItem,
  Skill,
  UnassignedReason,
} from "@/lib/types";

const PRIORITY_LABELS: Record<number, string> = {
  1: "P1 (High)",
  2: "P2 (Medium)",
  3: "P3 (Low)",
};

const REASON_LABELS: Record<UnassignedReason, string> = {
  no_matching_skill: "No agent has this skill",
  no_capacity: "Not enough remaining capacity",
};

interface AssignSummaryResponse {
  assignedCount: number;
  assigned: Array<{ requestId: string; agentId: string }>;
  unassignedIds: string[];
  unassigned: Array<{ requestId: string; reason: UnassignedReason }>;
}

function formatUtcDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toISOString().replace("T", " ").slice(0, 16) + " UTC";
}

export default function HomePage() {
  const [agents, setAgents] = useState<AgentWithLoad[]>([]);
  const [requests, setRequests] = useState<RequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [assignmentFilter, setAssignmentFilter] = useState("all");

  // Add request form state
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState("2");
  const [skill, setSkill] = useState<Skill>("api");
  const [effortPoints, setEffortPoints] = useState("2");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Assignment feedback state
  const [assigning, setAssigning] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "info" | "error";
    text: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    setError(null);
    try {
      const [agentsRes, requestsRes] = await Promise.all([
        fetch("/api/agents", { cache: "no-store" }),
        fetch("/api/requests", { cache: "no-store" }),
      ]);

      if (!agentsRes.ok || !requestsRes.ok) {
        throw new Error("Failed to load queue data from the server.");
      }

      const agentsData = (await agentsRes.json()) as {
        agents: AgentWithLoad[];
      };
      const requestsData = (await requestsRes.json()) as {
        requests: RequestItem[];
      };

      setAgents(agentsData.agents);
      setRequests(requestsData.requests);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not load data."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Quick lookup from agent ID to agent name
  const agentNameById: Record<string, string> = {};
  for (const agent of agents) {
    agentNameById[agent.id] = agent.name;
  }

  async function handleAddRequest(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setFeedback(null);

    const trimmedTitle = title.trim();
    if (trimmedTitle.length < 3 || trimmedTitle.length > 120) {
      setFormError("Title must be between 3 and 120 characters.");
      return;
    }

    const parsedPriority = Number(priority);
    const parsedEffort = Number(effortPoints);

    if (![1, 2, 3].includes(parsedPriority)) {
      setFormError("Priority must be 1, 2, or 3.");
      return;
    }
    if (!Number.isInteger(parsedEffort) || parsedEffort < 1 || parsedEffort > 5) {
      setFormError("Effort points must be a whole number from 1 to 5.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: trimmedTitle,
          priority: parsedPriority,
          skill,
          effortPoints: parsedEffort,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || "Could not create request.");
        return;
      }

      setTitle("");
      setPriority("2");
      setSkill("api");
      setEffortPoints("2");
      setFeedback({
        type: "success",
        text: `Added request ${data.request.id}: "${data.request.title}".`,
      });
      await loadData();
    } catch {
      setFormError("Network error while creating request.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRunAssignment() {
    setAssigning(true);
    setFeedback(null);
    setError(null);

    try {
      const res = await fetch("/api/assign", { method: "POST" });
      const data = (await res.json()) as AssignSummaryResponse & {
        error?: string;
      };

      if (!res.ok) {
        setFeedback({
          type: "error",
          text: data.error || "Failed to run assignment.",
        });
        return;
      }

      const unassignedText =
        data.unassigned.length === 0
          ? "No requests left unassigned."
          : "Unassigned: " +
            data.unassigned
              .map((u) => `${u.requestId} (${u.reason})`)
              .join(", ") +
            ".";

      setFeedback({
        type: data.assignedCount > 0 ? "success" : "info",
        text: `Assigned ${data.assignedCount} request(s). ${unassignedText}`,
      });

      await loadData();
    } catch {
      setFeedback({
        type: "error",
        text: "Network error while running assignment.",
      });
    } finally {
      setAssigning(false);
    }
  }

  // Apply priority and assignment filters in the UI
  const filteredRequests = requests.filter((req) => {
    if (priorityFilter !== "all" && req.priority !== Number(priorityFilter)) {
      return false;
    }

    if (assignmentFilter === "assigned" && req.assignedAgentId === null) {
      return false;
    }
    if (assignmentFilter === "unassigned" && req.assignedAgentId !== null) {
      return false;
    }
    if (
      (assignmentFilter === "no_matching_skill" ||
        assignmentFilter === "no_capacity") &&
      req.unassignedReason !== assignmentFilter
    ) {
      return false;
    }

    return true;
  });

  function renderAssignmentCell(req: RequestItem) {
    if (req.assignedAgentId) {
      const name = agentNameById[req.assignedAgentId];
      return (
        <span className="status-assigned">
          {req.assignedAgentId}
          {name ? ` - ${name}` : ""}
        </span>
      );
    }

    if (req.unassignedReason) {
      return (
        <div className="status-unassigned">
          <div>Unassigned: {REASON_LABELS[req.unassignedReason]}</div>
          <span className="reason-code">{req.unassignedReason}</span>
        </div>
      );
    }

    return <span className="status-pending">Unassigned (not run yet)</span>;
  }

  return (
    <main className="page">
      <header className="header">
        <div>
          <h1>QuickOps Queue</h1>
          <p className="subtitle">
            Request triage and deterministic agent assignment
          </p>
        </div>
        <button
          type="button"
          className="btn"
          onClick={handleRunAssignment}
          disabled={loading || assigning}
        >
          {assigning ? "Running assignment..." : "Run assignment"}
        </button>
      </header>

      {error && <div className="message message-error">{error}</div>}

      {feedback && (
        <div className={`message message-${feedback.type}`}>
          {feedback.text}
        </div>
      )}

      <section className="panel">
        <h2>Agents Capacity</h2>
        {loading ? (
          <p className="subtitle">Loading agents...</p>
        ) : (
          <div className="agents-grid">
            {agents.map((agent) => (
              <div key={agent.id} className="agent-box">
                <div className="agent-name">
                  {agent.id} - {agent.name}
                </div>
                <div className="agent-meta">
                  Skills: {agent.skills.join(", ")}
                </div>
                <div className="agent-meta">
                  Used: {agent.usedCapacity} / {agent.capacity} pts
                </div>
                <div className="agent-meta">
                  <strong>Remaining: {agent.remainingCapacity} pts</strong> (
                  {agent.assignedCount} assigned)
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="panel">
        <h2>Add Request</h2>
        {formError && <div className="message message-error">{formError}</div>}
        <form onSubmit={handleAddRequest} className="form-grid" noValidate>
          <div className="field">
            <label htmlFor="req-title">Title (3-120 chars)</label>
            <input
              id="req-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Fix login timeout"
              disabled={submitting}
            />
          </div>

          <div className="field">
            <label htmlFor="req-priority">Priority</label>
            <select
              id="req-priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
              disabled={submitting}
            >
              <option value="1">1 - High</option>
              <option value="2">2 - Medium</option>
              <option value="3">3 - Low</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="req-skill">Skill</label>
            <select
              id="req-skill"
              value={skill}
              onChange={(e) => setSkill(e.target.value as Skill)}
              disabled={submitting}
            >
              <option value="api">api</option>
              <option value="ui">ui</option>
              <option value="data">data</option>
              <option value="security">security</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="req-effort">Effort (1-5)</label>
            <input
              id="req-effort"
              type="number"
              min={1}
              max={5}
              step={1}
              value={effortPoints}
              onChange={(e) => setEffortPoints(e.target.value)}
              disabled={submitting}
            />
          </div>

          <button type="submit" className="btn" disabled={submitting}>
            {submitting ? "Adding..." : "Add request"}
          </button>
        </form>
      </section>

      <section className="panel">
        <h2>Requests</h2>
        <div className="filters-row">
          <div className="field">
            <label htmlFor="filter-priority">Filter by priority</label>
            <select
              id="filter-priority"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
            >
              <option value="all">All priorities</option>
              <option value="1">P1 (High)</option>
              <option value="2">P2 (Medium)</option>
              <option value="3">P3 (Low)</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="filter-assignment">Filter by assignment</label>
            <select
              id="filter-assignment"
              value={assignmentFilter}
              onChange={(e) => setAssignmentFilter(e.target.value)}
            >
              <option value="all">All requests</option>
              <option value="assigned">Assigned</option>
              <option value="unassigned">Unassigned (all)</option>
              <option value="no_matching_skill">no_matching_skill</option>
              <option value="no_capacity">no_capacity</option>
            </select>
          </div>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              setPriorityFilter("all");
              setAssignmentFilter("all");
            }}
          >
            Reset filters
          </button>

          <span className="count-label">
            Showing {filteredRequests.length} of {requests.length} requests
          </span>
        </div>

        {loading ? (
          <div className="empty-state">Loading requests...</div>
        ) : filteredRequests.length === 0 ? (
          <div className="empty-state">
            No requests match the selected filters.
          </div>
        ) : (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Request</th>
                    <th>Priority</th>
                    <th>Skill</th>
                    <th>Effort</th>
                    <th>Created</th>
                    <th>Assignment / Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRequests.map((req) => (
                    <tr key={req.id}>
                      <td>{req.id}</td>
                      <td>{req.title}</td>
                      <td>
                        <span className={`badge priority-${req.priority}`}>
                          {PRIORITY_LABELS[req.priority]}
                        </span>
                      </td>
                      <td>{req.skill}</td>
                      <td>{req.effortPoints} pt</td>
                      <td>{formatUtcDate(req.createdAt)}</td>
                      <td>{renderAssignmentCell(req)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="cards-list">
              {filteredRequests.map((req) => (
                <div key={req.id} className="request-card">
                  <div className="request-card-top">
                    <strong>{req.id}</strong>
                    <span className={`badge priority-${req.priority}`}>
                      {PRIORITY_LABELS[req.priority]}
                    </span>
                  </div>
                  <div className="request-card-title">{req.title}</div>
                  <div className="request-card-row">
                    Skill: <strong>{req.skill}</strong> | Effort:{" "}
                    <strong>{req.effortPoints} pt</strong>
                  </div>
                  <div className="request-card-row">
                    Created: {formatUtcDate(req.createdAt)}
                  </div>
                  <div className="request-card-row">
                    {renderAssignmentCell(req)}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>
    </main>
  );
}
