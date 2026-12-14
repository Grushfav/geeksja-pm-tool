# GeeksJA Project Hub

The hub GeeksJA members and clients use to follow software projects. Accounts, projects, files, and the installable PWA shell come from Phase 1. Features, progress updates, comments, and roadmaps come from Phase 2. The Kanban board comes from Phase 3. Tickets and their conversations come from Phase 4. In-app notifications and optional Web Push come from Phase 5. Releases and release notes come from Phase 6. The command menu, keyboard shortcuts, and dark-mode checks come from Phase 7. The signed-out homepage and the apex redirect come from Phase 8.

The product plan is in [docs/PLAN.md](docs/PLAN.md).

## Decisions

**Monorepo.** pnpm workspaces split the UI, the API, and the schema:

| Path | Role |
| --- | --- |
| `apps/web` | Next.js App Router UI, PWA, same-origin `/api` proxy |
| `apps/api` | Hono API on a Cloudflare Worker |
| `packages/db` | Drizzle schema and SQL migrations |

The browser talks only to the web origin. Session cookies stay first-party.

**Next.js on Cloudflare uses vinext.** Cloudflare's current Next.js guide deploys with [vinext](https://github.com/cloudflare/vinext), which runs the App Router on Vite and ships a Worker. The web Worker is `apps/web/cloudflare.config.ts` and deploys with the `cf` CLI (`pnpm --filter @geeksja/web deploy:vinext`). `next dev` stays the local UI server.

**The API stays on Wrangler.** Hyperdrive and R2 are bindings on the Hono Worker, configured in `apps/api/wrangler.jsonc`. That file is the place to put the Hyperdrive id and the R2 bucket name. The web Worker calls this Worker through a service binding named `API`. Locally, Next proxies `/api/*` to `http://127.0.0.1:8787`.

**Drizzle ORM and `pg`.** Drizzle owns the schema and the SQL migrations. The Worker queries Postgres with `pg` (node-postgres 8.16+) through Hyperdrive's `connectionString`, which is the driver Cloudflare documents for Hyperdrive. Migrations use a direct Neon connection string, not the pooled `-pooler` host. Hyperdrive already pools, so its origin string should be the direct host as well.

**Better Auth is self-managed on the API.** The plan asks for Better Auth on the Hono Worker, with member and client roles on the hub's own `users` table. Neon Managed Auth keeps users in a separate `neon_auth` schema and does not take an arbitrary role column, so this app runs Better Auth itself with the Drizzle adapter.

**Hono 4.** The API uses Hono 4.13. That is the Workers fetch and CORS surface this service is written against.

**shadcn/ui as source.** Form and layout primitives live in `apps/web/components/ui` (Radix, `class-variance-authority`, Tailwind). `apps/web/components.json` is the shadcn config if you add more components later. The palette is paper, ink, and pine rather than the default zinc theme.

## Roles

| Role | What they can do |
| --- | --- |
| `member` | Create, edit, and delete projects, features, progress updates, and releases. Reorder the board. Open and work tickets, including internal notes. Upload and download files. Comment. |
| `client` | Read projects marked **Shared with clients**, including their features, updates, files, roadmap, board, and published releases. The board is read only. Open tickets on those projects, reply, close their own, and reopen a resolved one. They see only their own tickets. Comment there. Cannot change features, move cards, post updates, edit releases, or read internal notes. Draft and scheduled releases stay hidden. |
| `admin` | Same as a member, plus invites, client project access, and deleting any comment or progress update. Granted when the email is listed in `ADMIN_EMAILS`. |

Accounts are invite-only. Open email/password sign-up is disabled. The only exception is the first admin: if no admin exists yet, an email in `ADMIN_EMAILS` can still sign up, and a requested role is ignored. Accepting an invite creates the account with the invite's role (`client` or `member`) and marks the email verified. A client sees a shared project only when they are in `project_members`. Staff still see every project. The profile update endpoint cannot change `role`. Existing passwords can still sign in at 8 characters. New passwords, from an invite or a reset, need 12 characters, a number, and must not be the email or a common password.

Internal projects are hidden from clients as "not found", including their files, features, board, tickets, and releases.

## Local development

Requirements: Node.js 22+, pnpm 10.

```sh
pnpm install
pnpm dev
```

- Web: http://localhost:3000
- API: http://127.0.0.1:8787

With no `DATABASE_URL`, the API stores data in `.data/pglite` (gitignored) and applies the committed migrations on startup. Uploaded files go to `.data/r2`. Nothing in `.data` is a credential.

To use Neon or any Postgres instead, set `DATABASE_URL` in `.env` (see `.env.example`). The node API applies migrations on startup. Prefer the direct connection string. A `-pooler` host logs a warning.

`BETTER_AUTH_SECRET` is optional for `pnpm dev`. If it is unset, the node server uses a development-only fallback and prints a warning. Do not deploy that fallback.

### Useful scripts

| Command | What it does |
| --- | --- |
| `pnpm dev` | Next.js on port 3000 and the node API on port 8787 |
| `pnpm test` | API tests (in-memory Postgres via PGlite) |
| `pnpm typecheck` | Typecheck every package. The API regenerates Wrangler types first. |
| `pnpm lint` | ESLint |
| `pnpm build` | Typecheck the schema, bundle the API with `wrangler deploy --dry-run`, and build the web Worker with vinext |
| `pnpm db:migrate` | Apply SQL migrations with `DATABASE_URL_UNPOOLED` |
| `pnpm vapid:generate` | Print a new VAPID key pair. Does not write a file. |
| `pnpm --filter @geeksja/api dev:worker` | Run the API inside `workerd` (`wrangler dev`) |
| `pnpm --filter @geeksja/web dev:vinext` | Run the UI inside the Cloudflare Vite plugin (port 3001) |
| `pnpm --filter @geeksja/web deploy:vinext` | Deploy the web Worker |

## Environment variables

Copy `.env.example` to `.env` for the node processes. Never commit `.env`, `.dev.vars`, or real connection strings.

| Name | Where | Purpose |
| --- | --- | --- |
| `APP_URL` | API | Public web origin. Better Auth sets cookies and checks `Origin` against it. Local default `http://localhost:3000`. Production must be the deployed web origin. |
| `API_URL` | Web dev server | Where Next proxies `/api`. Default `http://127.0.0.1:8787`. |
| `DATABASE_URL` | Node API and optional local Hyperdrive | Postgres connection for `pnpm dev`. Unset means local PGlite. |
| `DATABASE_URL_UNPOOLED` | Migrations and Hyperdrive create | Direct Neon host, **without** `-pooler`. `pnpm db:migrate` refuses a pooler host. |
| `BETTER_AUTH_SECRET` | API Worker secret | 32+ random characters. `wrangler secret put BETTER_AUTH_SECRET` for the deployed API. Local Wrangler reads it from `apps/api/.dev.vars`. |
| `VAPID_PUBLIC_KEY` | API Worker secret | Optional. Uncompressed P-256 public key, base64url. With the other two VAPID values, turns on Web Push. |
| `VAPID_PRIVATE_KEY` | API Worker secret | Optional. 32-byte P-256 private key, base64url. Never commit it. |
| `VAPID_SUBJECT` | API Worker secret | Optional. `mailto:` address or `https:` URL sent with each push. Example: `mailto:grushfav@gmail.com`. |
| `ADMIN_EMAILS` | API var | Comma-separated emails that become `admin`. Not a secret. The first of these can sign up only while no admin exists. |
| `EMAIL_API_URL` | API var | Email gateway origin. Production: `https://email-api-gateway.grushfav.workers.dev`. |
| `EMAIL_FROM` | API var | From address. Production: `gavin@geeksja.com`. |
| `EMAIL_FROM_NAME` | API var | From name. Production: `GeeksJA Hub`. |
| `EMAIL_API_KEY` | API Worker secret | Bearer token for `POST ${EMAIL_API_URL}/v1/email`. `wrangler secret put EMAIL_API_KEY`. Never commit a value. If it is unset, the API logs the message instead of sending it. |
| `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` | Shell, for `wrangler dev` | Direct Postgres URL the local Worker uses instead of Hyperdrive. Overrides any `localConnectionString`. |
| `CLOUDFLARE_ACCOUNT_ID` | Web deploy | Account for `cf` / vinext deploy. Or set `accountId` in `cloudflare.config.ts`. |
| `CLOUDFLARE_API_TOKEN` | CI deploy | Token with the Edit Cloudflare Workers permission. Locally, `cf auth login`. |

`apps/api/wrangler.jsonc` records the live Worker config (no secrets):

- `APP_URL` = `https://www.geeksja.com`
- `ADMIN_EMAILS` = `grushfav@gmail.com`
- Hyperdrive id `475fa68a6a0e49259ee4cda6e464fc15`

The R2 binding name is `ATTACHMENTS` and the bucket name is `geeksja-hub-attachments`. `BETTER_AUTH_SECRET` stays a Wrangler secret. The three `VAPID_*` values are secrets too. Leave them unset and push stays off.

## Migrations

SQL lives in `packages/db/drizzle`. Generate a new migration after a schema change with `pnpm db:generate` (no database required). Apply to Neon with the direct string:

```sh
export DATABASE_URL_UNPOOLED='postgres://USER:PASSWORD@ep-example.region.aws.neon.tech/neondb?sslmode=require'
pnpm db:migrate
```

`0000_orange_silvermane` through `0004_notifications_push` are already applied in production. Do not edit them.

`0001_dazzling_night_nurse` is the Phase 2 migration. It is already applied in production. Do not edit it. It adds feature priority, target date, and assignee; `updated_at` on updates and comments; a `feature_update_id` on comments; and a check that each comment points at exactly one target (project, feature, update, or ticket).

`0002_feature_board_position` is the Phase 3 migration. It is already applied in production. Do not edit it. It adds `features.position` (integer, not null, default 0) and an index on project, status, and position.

`0003_ticket_workflow` is the Phase 4 migration. It is already applied in production. Do not edit it. It adds ticket type (`bug`, `feature_request`, `question`), ticket priority, a link from a ticket to a feature, an `internal` flag on ticket messages, and an optional ticket on an attachment. Existing tickets, if any, become questions of medium priority. Existing messages stay visible to clients (`internal` defaults to false).

`0004_notifications_push` is the Phase 5 migration. It is already applied in production. Do not edit it. It adds `notification_preferences`, `push_subscriptions`, and two indexes on `notifications` (by user and created time, and a partial index for unread rows). The `notifications` table itself already existed. Existing rows, if any, stay. Preferences default to on for every category when a person has no row yet.

`0005_high_namorita` is the release migration. It is already applied in production. Do not edit it. It adds `releases`, `release_features`, and `release_tickets`, plus `releases_in_app` and `releases_push` on `notification_preferences` (both default to true, including for people who already have a preferences row). A version is unique per project. Deleting a release does not move its features back out of Released.

`0006_common_sister_grimm` is the access migration. Apply it to Neon **before** deploying this API. It is additive. It adds `invites` (email, role `client` or `member`, a hash of the single-use token, who invited them, an optional note, a 7-day expiry, and accepted/revoked times), `project_members` (project, user, who added them, unique pair), and `invite_projects`. It backfills every existing client into every project that is currently `shared`, so access does not change on deploy. Staff are not backfilled; they already see every project. It also sets `email_verified` to true for every existing user so nobody is locked out.

Tables:

- Better Auth: `users` (includes `role`), `sessions`, `accounts`, `verifications`
- Projects and files: `projects`, `attachments`
- Phase 2: `features`, `feature_updates`, `comments`
- Phase 4: `tickets`, `ticket_messages` (attachments can point at a ticket)
- Phase 5: `notifications`, `notification_preferences`, `push_subscriptions`
- Phase 6: `releases`, `release_features`, `release_tickets`

Feature status follows the plan's roadmap (backlog, planned, development, testing, ready, released). Priority is low, medium, high, or urgent. Ticket status follows the plan's workflow: open, assigned, investigating, in progress, waiting on user, resolved, closed.

## PWA

`apps/web/public/manifest.webmanifest`, icons under `apps/web/public/icons`, and `apps/web/public/sw.js`. The service worker precaches the offline page, manifest, and icons, then uses a network-first cache for same-origin page loads. API calls are not cached. `/offline.html` is the offline shell. The same worker shows a Web Push message and opens its link when the notification is clicked. Push is off until the VAPID secrets below are set.

Regenerate the placeholder icons with `node scripts/generate-icons.mjs`.

## Deployed

Phase 1 is live:

- Web: https://www.geeksja.com
- API: https://geeksja-hub-api.grushfav.workers.dev

Attach both `www.geeksja.com` and the apex `geeksja.com` to the web Worker. A request whose host is `geeksja.com` answers `301` to the same path on `https://www.geeksja.com`. `/releases` redirects to sign-in before the page renders, the same way projects and tickets do.

`apps/web/cloudflare.config.ts` sets the production `API_URL` to that API origin. The web Worker still prefers the `API` service binding when it is present.

## What you still need to create

The steps below are how this deployment was created. Connection strings and `BETTER_AUTH_SECRET` are not in the repo.

1. **Neon database.** Create a project and a database. Copy the **direct** connection string (the host must not contain `-pooler`). Keep the pooled string for other app hosts if you want it, but not for this Worker.

2. **Migrations.** `DATABASE_URL_UNPOOLED='…' pnpm db:migrate`

3. **Hyperdrive.** From `apps/api`, with Wrangler logged in:

   ```sh
   npx wrangler hyperdrive create geeksja-hub --connection-string="$DATABASE_URL_UNPOOLED"
   ```

   The live id is already in `apps/api/wrangler.jsonc`. Hyperdrive should use the direct string because it pools on its own.

4. **R2 bucket.**

   ```sh
   npx wrangler r2 bucket create geeksja-hub-attachments
   ```

   Local `wrangler dev` simulates this bucket on disk and does not require the remote bucket. A real deploy does.

5. **API secret.**

   ```sh
   cd apps/api
   npx wrangler secret put BETTER_AUTH_SECRET
   ```

   Use a different value than any local fallback, at least 32 characters. For `wrangler dev`, copy `apps/api/.dev.vars.example` to `apps/api/.dev.vars` and set the same name there. `.dev.vars` is gitignored.

6. **Production `APP_URL`.** The committed value is `https://www.geeksja.com`, and `ADMIN_EMAILS` is `grushfav@gmail.com`. Better Auth rejects sign-in from an origin that does not match `APP_URL`, so change that var and redeploy the API if the web hostname changes.

7. **Local Worker against Neon** (optional; `pnpm dev` does not need this):

   ```sh
   export CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE="$DATABASE_URL_UNPOOLED"
   pnpm --filter @geeksja/api dev:worker
   ```

8. **Deploy the API.**

   ```sh
   pnpm --filter @geeksja/api exec wrangler deploy
   ```

9. **Deploy the web Worker.** Authenticate with `pnpm --filter @geeksja/web exec cf auth login`, or set `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Production `API_URL` is `https://geeksja-hub-api.grushfav.workers.dev`. Traffic from the web Worker uses the `API` service binding to `geeksja-hub-api`; the text value is the fallback when that binding is not there.

   ```sh
   pnpm --filter @geeksja/web deploy:vinext
   ```

   Deploy the API before the web app so the service binding target exists. Workers Builds should use deploy command `pnpm --filter @geeksja/web deploy:vinext` and an empty build command, because vinext deploys with `cf`, not `wrangler deploy`.

10. **Confirm `APP_URL`.** It is `https://www.geeksja.com` (scheme and host, no trailing slash). Redeploy the API after any change to that origin.

## Tests

`pnpm test` signs up members, clients, and an admin email against PGlite, then checks projects, the tracker, the board, tickets, notifications, and releases:

- anonymous project, feature, comment, and roadmap calls return 401
- a member can create, update, delete, upload, and download
- a member can create, edit, and delete features, post and edit their own updates, and comment
- a client sees only shared projects, including their features, updates, roadmap, and board, and cannot change them, move cards, or post updates
- a member can reorder cards inside a column and move them to another column; the order is stored on `features.position`
- changing a feature's status from the feature form places it at the end of the new column
- a client who tries to move a card on a shared project gets 403, and an internal board is 404
- a client can open a ticket on a shared project and sees only their own tickets; another client's ticket is 404, and an internal project is 404
- a staff internal note is absent from the client's ticket payload, and a client who posts `internal: true` gets 403
- assigning a ticket sets it to assigned; jumping from open to resolved is 400; a client can reopen a resolved ticket and close their own
- a feature request can be turned into a feature, and a second conversion is 409
- a ticket file is hidden from the project file list and from other clients
- a client can comment on a shared feature or update, edit and delete their own comment, and cannot edit someone else's
- a feature status change notifies members, admins, and, on a shared project, clients, and never the person who made the change
- an internal feature status change does not notify clients; a board move notifies only when the column changes
- a new update notifies the assignee, earlier update authors, and people who commented on that feature, not an uninvolved member, and not a client on an internal project
- a comment notifies the assignee, the update author when the comment is on that update, and people who already commented on that same feature or update
- a new ticket notifies members and admins, not the author and not other clients
- assigning a ticket notifies that person; a status change or public message notifies the creator and the assignee; an internal note never notifies a client
- turning a category off for in-app skips the row, and turning it off for push skips the push, independently
- with no VAPID keys, `GET /api/push` is `{ enabled: false }`; a 404 or 410 from the push service deletes that subscription
- a thrown push delivery still returns the original ticket response
- another member cannot delete that comment or update; an admin can delete either
- the cross-project roadmap is 403 for a client and includes internal projects for a member
- a client cannot see a draft or scheduled release, cannot see releases on an internal project, and gets 403 on the staff releases overview
- publishing a release sets its features to Released, records `released_at`, and shows it to clients on a shared project
- generated notes group features as New features, feature requests and questions as Improvements, and bugs as Fixes
- publishing notifies members and, on a shared project, clients, never the actor, and never a client for an internal project
- turning releases off for in-app skips the row, and a thrown push delivery still returns the release
- `ADMIN_EMAILS` wins over the requested role, and a later profile update cannot change it

## Phase 2

Features belong to a project. Each one has a title, description, roadmap status, priority, optional target date, and optional assignee (a member or an admin). Members and admins manage them. The project page lists recent features and the eight latest progress updates.

A progress update is a short note on a feature. The feature page shows them newest first. The project page shows the same feed across features. The author can edit or delete their own note. An admin can delete any note, and cannot rewrite someone else's words.

Comments are flat. One comment points at either a feature or one update, which is what the database check enforces. Anyone who can see the project can comment, including clients on shared projects. The author can edit and delete their own comment. An admin can delete any comment.

The project roadmap is six columns, Backlog through Released. Clients see it for shared projects. `/roadmap` is the cross-project overview for members and admins: a count per status, and the features currently planned, in development, in testing, or ready. Clients receive 403.

Internal projects stay hidden from clients, including their features, updates, comments, and roadmap. The API returns 404, the same as a missing project.

## Phase 3

Each project has a board at `/projects/:id/board`, linked beside the roadmap on the project page and in the project nav. The columns are the roadmap statuses, Backlog through Released. A card shows the title, priority, assignee, and target date, and opens the feature.

Members and admins drag a card by its handle. The drag uses pointer events, so a mouse and a finger both work. Each card also has a Move menu: up, down, or into another column. That menu is the keyboard path, and it is the reliable path when a drag would fight scrolling. On a phone the columns stack. On a wider screen they sit in a row and scroll sideways.

The board updates immediately. If the save fails, it returns to the order from before the move.

Order is `features.position` inside a status. A new feature, and a feature whose status changes on the feature form, lands at the end of that column. The roadmap and the feature list still sort by priority and target date. The board is the view that keeps a hand-set order.

Clients see the board for shared projects and cannot move cards. `POST /api/projects/:id/board/moves` returns 403 for them. An internal project is 404, including the move.

## Phase 4

A ticket belongs to a project. It has a title, a description, a type (bug, feature request, or question), and a priority. Anyone who can see the project can open one, including a client on a shared project. Members and admins can open one on an internal project. Clients never see those.

The workflow is Open, Assigned, Investigating, In progress, Waiting on user, Resolved, Closed. The API only allows a step forward, a step back, closing, reopening a resolved ticket, and resolving straight from In progress. Assigning a member while the ticket is open sets it to Assigned. Clearing that assignee sets it back to Open. A client can close their own ticket, and can reopen it only from Resolved. They cannot move it through the staff steps, and they cannot rename it.

Each ticket has a message thread. A member or admin can mark a message internal. The client payload omits those messages entirely, including when the client asks for the ticket again. A client who tries to post an internal note gets 403, and the note is not stored.

The project ticket list filters by status, priority, and assignee. `/tickets` is My tickets for a client and the cross-project queue for a member or admin. The queue includes internal projects. A client who asks for it gets 403.

A member or admin can turn a feature request into a feature. The new feature lands in Backlog, and the ticket keeps the link. Doing it again returns 409. A bug or a question cannot be converted.

Files use the same R2 attachments as project files, with the ticket id stored on the row. They do not show up in the project's file list. Another client on the same shared project gets 404 if they request the file. The author and the staff can download it.

## Phase 5

There is no per-project membership table. Members and admins can see every project, so a feature status change notifies every member and admin except the person who changed it. On a shared project it also notifies every client. An internal project never notifies a client. That same rule covers updates, comments, and tickets: a client is left out when the project is internal, and a client is left out of an internal ticket note even on a shared project.

A new progress update goes to people involved in that feature: the assignee, anyone who posted an earlier update, and anyone who commented on the feature or one of its updates. A comment goes to the assignee, to the author of the update when the comment is on that update, and to people who already commented on that same feature or that same update. The person who just wrote the update or comment is not notified.

A new ticket notifies members and admins. Other clients are not told, because they can only see their own tickets. Assigning a ticket notifies the new assignee. A status change, and a public message, notify the ticket's creator and the assignee. An internal note notifies those same people only when they are members or admins.

Each person can turn features, updates, comments, tickets, and releases off separately for the in-app list and for browser push. Missing preferences mean both are on. The bell in the header shows the unread count, refreshes on focus and about every 30 seconds, and opens the latest few. `/notifications` lists them, filters to unread, marks one or all as read, and holds the preference switches. Opening a notification marks it read and follows its link.

Web Push uses VAPID and the `aes128gcm` content encoding from RFC 8291, implemented with Web Crypto so it runs in a Worker. No Node-only push library is involved. The browser opts in from the preferences section. Subscriptions are stored on `push_subscriptions`. A 404 or 410 from the push service deletes that row. If `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, or `VAPID_SUBJECT` is missing or invalid, push is disabled, the opt-in stays hidden, and `pnpm dev` still runs.

Generate a key pair (this prints to the terminal and does not write a file):

```sh
pnpm vapid:generate
```

Set the three values as Worker secrets before expecting push in production. Replace the subject with a real `mailto:` or `https:` contact.

```sh
cd apps/api
npx wrangler secret put VAPID_PUBLIC_KEY
npx wrangler secret put VAPID_PRIVATE_KEY
npx wrangler secret put VAPID_SUBJECT
```

For `wrangler dev`, put the same names in `apps/api/.dev.vars`. For `pnpm dev`, put them in `.env`. Both files are gitignored. Do not commit the keys.

Email notifications are not part of this phase.

## Phase 6

A release belongs to a project. It has a version (for example `1.4.0`), an optional name, an optional release date, markdown notes, and a status: Draft, Scheduled, or Released. Members and admins create, edit, and delete them. A version cannot be reused on the same project.

Features from any roadmap status can be attached. Ready features are listed first in the editor. Tickets can be attached as work fixed in that release. **Generate notes** drafts markdown from what is attached: features under New features, feature requests and questions under Improvements, and bugs under Fixes. Staff can edit that draft before it is published. The pages render the markdown as text, headings, lists, emphasis, code, and `http`, `https`, or `mailto` links. Other URLs stay as text.

`/projects/:id/releases` is the changelog, published releases newest first. Drafts and scheduled releases appear there only for members and admins, under In progress. `/projects/:id/releases/:releaseId` is the release. `/releases` is the cross-project list for members and admins, including internal projects. A client who asks for that list gets 403. A draft, a scheduled release, or any release on an internal project is 404 for a client.

Marking a release Released sets `released_at` the first time, fills the release date with today when it was empty, and moves included features that are not already Released to the end of the Released column. Editing a release that is already published does not send another notification. Adding a feature to a published release still marks that feature Released. Deleting a release leaves those features Released.

Publishing notifies every member and admin except the person who published it. On a shared project it also notifies every client. An internal project does not notify clients. The category is `releases`, with separate in-app and browser switches. A failed notification does not fail the publish.

A feature that has shipped shows that version on the feature page, the roadmap, and the board. Clients only see a version from a published release.

## Phase 1 limits

No email verification, password reset mail, or invite flow. Sign-up is open and the person chooses member or client. File uploads accept PNG, JPEG, WebP, GIF, PDF, and plain text, up to 5 MB. The offline shell does not include project data. Browser push works only after the VAPID secrets are set.
