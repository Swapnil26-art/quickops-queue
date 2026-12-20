# QuickOps

QuickOps is a small request queue and assignment app. It is built with Next.js, TypeScript and SQLite (node:sqlite). A coordinator can see the incoming requests, add a new request, and assign requests to agents using some simple fixed rules.

## How to run the app

You need Node.js 24 or newer. This project uses the built-in node:sqlite and the built-in test runner, so there is no extra database setup.

```bash
npm install
npm run dev
```

Then open http://localhost:3000 in your browser.

On the first run the app creates `data/quickops.db` by itself and loads the agents and requests from `seed.json`. If you stop and start the server again, the new requests and assignments will still be there.

If you want the original seed data back, stop the server, delete the `data/` folder and run `npm run dev` again.

Production build:

```bash
npm run build
npm start
```

Please do not run `npm run build` while `npm run dev` is running in another terminal. Both use the `.next/` folder and it can cause chunk errors.

## How to run tests

```bash
npm test
```

The tests check no_matching_skill, no_capacity, tie-breaking by lowest agent ID, and the sorting order (priority, then createdAt, then request ID). There is also one test that runs the full seed.json and runs it again to see that nothing changes. Request validation is tested with valid and invalid inputs. One more test saves data, closes the SQLite database, opens it again and checks the data is still there.

## API routes

- `GET /api/agents` returns all agents with usedCapacity, remainingCapacity and assignedCount.
- `GET /api/requests` returns all requests sorted by priority, createdAt and ID. You can filter with `?priority=1|2|3|all` and `?assignment=all|assigned|unassigned|no_matching_skill|no_capacity`.
- `POST /api/requests` adds a new request. The server creates id and createdAt. It returns 201 if saved, or 400 if the JSON or any field is invalid.
- `POST /api/assign` runs assignment on unassigned requests only. It returns assignedCount, assigned, unassignedIds and unassigned.

Example body for POST /api/requests:

```json
{
  "title": "Fix login timeout",
  "priority": 1,
  "skill": "api",
  "effortPoints": 2
}
```

Title must be 3 to 120 characters. Priority must be 1, 2 or 3. Skill must be api, ui, data or security. effortPoints must be a whole number from 1 to 5.

## Design notes

### Data model

There are two tables in `data/quickops.db`:

- agents: id, name, skills (saved as JSON array text), capacity
- requests: id, title, priority, created_at, skill, effort_points, assigned_agent_id, unassigned_reason

In seed.json the agents use `capacityPoints`. While seeding, I save it into the `capacity` column.

I did not store remaining capacity in the agents table. It is calculated from the assigned requests whenever agents are read, so the numbers always match the real assignments.

### Assignment logic

First I take each agent's total capacity and subtract the effort of the requests already assigned to them. Then I take only the unassigned requests and sort them by priority, then createdAt, then request ID.

Then I go through them one by one. If no agent has the skill, the request is marked no_matching_skill. If some agents have the skill but none has enough remaining capacity, it is marked no_capacity. Otherwise I pick the agent who will have the most capacity left after taking the request, and if two agents are tied, the lower ID is picked.

All updates are saved in one SQLite transaction with `WHERE assigned_agent_id IS NULL`. Because of this, requests that are already assigned are not changed when assign is run again.

### Assumptions

Before the first assignment run, requests have `unassignedReason: null` and the screen shows "Unassigned (not run yet)".

New request IDs are R110, R111 and so on, taken from the highest existing R number.

In the seed file R105 is no_matching_skill, and R106 and R108 are no_capacity. They stay visible with their reason.

Filtering on the UI is done on the loaded list so it feels fast. The API also supports the filter params if someone calls it directly.

CSS is plain and simple. Below 760px the table changes to cards so it is easy to read on a phone.

I did not add a file upload button for seed.json, because the brief only asked to load it automatically on first run.

### What I would improve with more time

I would add API route integration tests with a temporary database. I would also make the request ID generation safer (UUID or a counter table), in case two people add a request at the same time.

## Screenshots

1. Queue after running assignment

![Queue after running assignment](screenshots/01-queue-assigned.png)

2. Adding a new request (success message after creating R110)

![Adding a new request](screenshots/02-add-request.png)

3. Filter: P2 (Medium) and Assigned

![Filtered assigned requests](screenshots/03-filter-assigned.jpg)

4. Filter: P2 (Medium) and no_capacity (R106, R108 and the new R110)

![Filtered no_capacity requests](screenshots/04-filter-no-capacity.jpg)

## Time spent and pending items

Time spent: around 4.5 hours.

Not included: authentication, manual assignment and live deployment (not required).
