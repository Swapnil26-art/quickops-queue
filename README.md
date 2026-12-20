# QuickOps

QuickOps is a small request queue and assignment app built with Next.js, TypeScript, and SQLite (`node:sqlite`). It lets a coordinator view incoming requests, add new ones, and assign them to agents based on simple fixed rules.

## How to run the app

You need Node.js 24 or newer (this project uses the built-in `node:sqlite` module and built-in test runner, so there is no extra database setup).

```bash
npm install
npm run dev
```

After starting, open http://localhost:3000 in your browser.

On the first run, the app creates `data/quickops.db` on its own and loads the agents and requests from `seed.json`. If you stop and restart the server, your new requests and assignments will still be there.

If you want to start fresh with the original seed data, stop the server, delete the `data/` folder, and run `npm run dev` again.

## Production build

```bash
npm run build
npm start
```

Note: please do not run `npm run build` while `npm run dev` is already running in another terminal, because both use the `.next/` folder and it can cause chunk errors.

## How to run tests

```bash
npm test
```

The tests check these cases:
- `no_matching_skill` when no agent has the needed skill
- `no_capacity` when agents with the skill do not have enough remaining capacity
- tie-breaking by lowest agent ID
- sorting by priority, then `createdAt`, then request ID
- full run on the given `seed.json` and running it a second time with no changes
- request validation for valid and invalid inputs
- SQLite saving data properly after closing and reopening the database

## API routes

- `GET /api/agents`
  Returns all agents with `usedCapacity`, `remainingCapacity`, and `assignedCount`.

- `GET /api/requests`
  Returns all requests sorted by priority, `createdAt`, and ID. You can also filter using query params:
  - `?priority=1|2|3|all`
  - `?assignment=all|assigned|unassigned|no_matching_skill|no_capacity`

- `POST /api/requests`
  Adds a new request. The server creates `id` and `createdAt` automatically. Returns `201` if saved, or `400` if the JSON or any field is invalid.
  Example body:
  ```json
  {
    "title": "Fix login timeout",
    "priority": 1,
    "skill": "api",
    "effortPoints": 2
  }
  ```
  Rules: `title` must be 3 to 120 characters, `priority` must be 1, 2, or 3, `skill` must be `api`, `ui`, `data`, or `security`, and `effortPoints` must be a whole number from 1 to 5.

- `POST /api/assign`
  Runs the assignment logic on unassigned requests only. Returns `assignedCount`, `assigned`, `unassignedIds`, and `unassigned`.

## Design Notes

### Data model
There are two tables inside `data/quickops.db`:
- `agents`: `id`, `name`, `skills` (saved as JSON array text), `capacity`
- `requests`: `id`, `title`, `priority`, `created_at`, `skill`, `effort_points`, `assigned_agent_id`, `unassigned_reason`

In `seed.json`, agents use the key `capacityPoints`. While seeding, the app saves that into the `capacity` column.

I do not store remaining capacity in the agents table. Instead, it is calculated from the assigned requests whenever we read agents. That way the numbers always match the actual assignments.

### Assignment logic
1. Start with each agent's total capacity and subtract the effort of requests already assigned to them.
2. Take only the unassigned requests (`assignedAgentId === null`).
3. Sort them by `priority` ascending, then `createdAt` ascending, then request `id` ascending.
4. Go through each request one by one:
   - If no agent has that skill, mark it `no_matching_skill`.
   - Else check which skilled agents have remaining capacity equal to or more than `effortPoints`.
   - If none can fit it, mark it `no_capacity`.
   - Else pick the agent who will have the most capacity left after taking the request. If two agents tie, pick the one with the lower ID.
5. Save all updates inside a SQLite transaction with `WHERE assigned_agent_id IS NULL`. Because of this, already assigned requests are never changed when you run assignment again.

### Assumptions
- Before the first assignment run, requests have `unassignedReason: null`, which shows as "Unassigned (not run yet)" on the screen.
- New request IDs are generated as `R110`, `R111`, and so on by looking at the highest existing `R<number>` ID.
- The seed file has requests that cannot be assigned (`R105` with `no_matching_skill`, `R106` with `no_capacity`, and `R108` with `no_capacity`). They stay visible with their reason.
- Filtering on the UI happens on the loaded list so it feels fast. The API also supports filter query params if someone calls it directly.
- I kept the CSS plain and simple. Below `760px` screen width, the table switches to stacked cards so it is easy to read on a phone.
- I did not add a file upload button for `seed.json` since the brief only asked to load it automatically on first run.

### One improvement I would make with more time
I would add proper API route integration tests using a temporary database and also make request ID generation safer (for example using UUID or a counter table) in case two people add requests at the exact same moment.

## Screenshots

### 1. Queue after running assignment
Shows updated agent capacity, assigned requests, and unassigned reasons (`no_matching_skill` and `no_capacity`).

![Queue after running assignment](screenshots/01-queue-assigned.png)

### 2. Adding a new request
Shows the success message after creating `R110`.

![Adding a new request](screenshots/02-add-request.png)

### 3. Filter: P2 (Medium) and Assigned
![Filtered assigned requests](screenshots/03-filter-assigned.jpg)

### 4. Filter: P2 (Medium) and no_capacity
Shows `R106`, `R108`, and the newly added `R110` left unassigned due to `no_capacity`.

![Filtered no_capacity requests](screenshots/04-filter-no-capacity.jpg)

## Time spent and pending items
- Time spent: around 4.5 hours.
- Not included: authentication, manual assignment, and live deployment (not required).
