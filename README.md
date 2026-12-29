# LendLoop

A neighborhood tool-lending board. Neighbors list tools, ask to borrow them for a range of dates, and get emails and overdue reminders without anyone sending them by hand.

Built with **Next.js** (App Router), **Clerk**, **Convex**, **n8n** and **TypeScript**.

| | |
|---|---|
| **Visitors** | See the names and categories of available tools, nothing more |
| **Neighbors** | List tools, ask to borrow, approve or decline, mark as returned. Pages update live |
| **Admins** | Remove any listing, see all loans, mark Trusted Lenders, see and fix automation problems |
| **n8n** | Emails people when a request changes, and reminds borrowers once a day when a tool is overdue |

![Dashboard: a request waiting for an answer, and an overdue loan with "Reminder sent today"](docs/screenshots/dashboard.png)

| What a visitor sees | Finding a tool, in the dark theme |
|---|---|
| ![Public home page listing tool names and categories](docs/screenshots/home.png) | ![Tool cards showing who lends each tool and which of the next 14 days are free](docs/screenshots/tools.png) |

More detail: [architecture](docs/ARCHITECTURE.md) · [decisions and trade-offs](docs/DECISIONS.md) · [how the live demo is hosted](docs/DEPLOYMENT.md)

## How it fits together

```mermaid
flowchart LR
  B[Browser: Next.js] <-->|live queries, mutations| C[(Convex)]
  B -->|sign in| K[Clerk]
  K -.->|token, verified by Convex| C
  C -->|signed: event ID and type| N[n8n]
  N -->|signed: claim, report| C
  N -->|email| M[Mailpit test inbox]
```

- **Clerk** knows who you are. **Convex** decides what you may do, and holds all data and rules.
- **n8n** only delivers. If it is off, lending still works and messages wait.

## Run it locally

You need **Node 22**, **Docker**, `openssl`, and a free [Clerk](https://clerk.com) account. You do not need a Convex account or an email provider.

**1. Install**

```bash
npm ci
cp .env.example .env.local
```

**2. Set up Clerk** (about 3 minutes)

1. Create an application with email sign-in. From **API keys**, copy the two keys into `.env.local`.
2. Activate Clerk's [Convex integration](https://dashboard.clerk.com/apps/setup/convex), and copy the Frontend API URL into `CLERK_FRONTEND_API_URL`.
3. Under **Sessions > Customize session token**, add the claims below. Without them Convex sees no email address and sign-in stops with a message saying so.

```json
{ "email": "{{user.primary_email_address}}", "name": "{{user.full_name}}" }
```

**3. Start Convex, n8n and the test inbox**

```bash
docker compose up -d
npx convex dev        # choose "Start without an account", and keep it running
```

The first time, Convex says `CLERK_JWT_ISSUER_DOMAIN` is missing. The next step sets it.

**4. Connect everything** (in a second terminal)

```bash
bash scripts/setup-integration.sh    # creates the signing secrets, loads the n8n workflows
node scripts/check-connection.mjs    # 12 checks, valid and tampered messages both ways
```

**5. Start the website**

```bash
npm run dev
```

| Address | What it is |
|---|---|
| http://localhost:3000 | LendLoop (use `localhost`, not `127.0.0.1`, or Clerk refuses it) |
| http://127.0.0.1:8025 | Test inbox: every email lands here, none leave your computer |
| http://127.0.0.1:5678 | n8n. It asks you to create a local owner account |

**6. Add sample data.** Sign in once, then:

```bash
npx convex run seed:run '{"email":"you@example.com"}'          # neighbors, tools, one overdue loan
npx convex run users:makeAdmin '{"email":"you@example.com"}'   # opens the Admin page
```

### Things to try

- **Overdue reminder:** in n8n, open *LendLoop: daily overdue reminders* and execute it. An email arrives. Execute it again: no second email.
- **n8n outage:** `docker compose stop n8n`, ask to borrow a tool, then `docker compose start n8n`. The email arrives by itself within a few minutes, once.
- **Live updates:** open two browsers as two people, and approve a request in one.

## Environment variables

| Name | Where | Purpose |
|---|---|---|
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | `.env.local` | Clerk |
| `CLERK_FRONTEND_API_URL` | `.env.local` | Read by the setup script |
| `CONVEX_DEPLOYMENT`, `NEXT_PUBLIC_CONVEX_URL` | `.env.local` | Written by `npx convex dev` |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex | The Clerk app whose tokens Convex trusts |
| `CONVEX_TO_N8N_SECRET`, `N8N_TO_CONVEX_SECRET` | Convex and n8n credentials | Signing, one secret per direction |
| `N8N_WEBHOOK_BASE_URL` | Convex | Where n8n is |
| `APP_URL` | Convex, optional | Links in emails |
| `NEIGHBORHOOD_TIMEZONE` | Convex and Docker, optional | Decides when a day starts. Default `America/New_York`. Set the same value in both |

The setup script sets everything Convex needs. No secret is in the repository or in the exported workflows, and a test fails if one ever is.

## The n8n workflows

The exported files are in [`n8n/workflows`](n8n/workflows).

| Workflow | Starts when | Does |
|---|---|---|
| Request notification | Convex calls its webhook | Checks the signature, claims the message, writes the email |
| Daily overdue reminders | 9:00, and 13:00 as a second chance | Asks Convex who is overdue, writes one reminder per loan per day |
| Send email and report | Called by the two above | Sends, then tells Convex how it went |
| Error handler | Another workflow breaks | Tells Convex which step failed, for the Admin page |
| Signed request to Convex | Called by the others | Signs and sends one request, with retries |
| Connection check | `check-connection.mjs` | Proves both directions work |

### Reliability

- **Nothing is lost silently.** A notification is saved in the same transaction as the loan change. Convex hands it to n8n up to 5 times over about an hour. After that it shows as failed on the Admin page, with a "Send again" button.
- **Nothing is sent twice by a retry.** n8n must claim a notification before sending, and only one run can win.
- **Silence is noticed too.** If n8n claims a message and never reports back, it is marked unconfirmed. If n8n is off all day, Convex notices that nobody asked for the overdue list.

Exactly-once email is not possible, because a crash can happen between sending and reporting. LendLoop prefers a missed email, made visible, over a duplicate.

## Security and data minimization

- **Every permission is checked in Convex**, not only in the UI. The caller always comes from the verified token, never from an argument. Shared wrappers do the check, and lint blocks Convex's unprotected builders.
- **Requests between Convex and n8n are signed** with HMAC-SHA256 over the time, method, path and exact body. Anything changed, or older than 5 minutes, is refused.
- **Each place gets only what it needs:**

| Goes to | Fields |
|---|---|
| Public page | Tool name and category |
| n8n webhook | Event ID and type |
| n8n, after a signed claim | Message type, first name and email of the one recipient, tool name, dates, dashboard link |
| Convex, when a workflow breaks | Workflow and step names, never the error text |

- n8n does not store successful runs. It keeps failed runs so they can be investigated, and those can contain one recipient's name and email.

## Tests

```bash
npm test             # permissions, loan rules, signatures, retries, claims, workflow secrets
npm run typecheck
npm run lint
npm run test:e2e     # two real users in two browsers; needs everything above running
```

CI runs the first three. The browser test creates two test users in your Clerk development app. It uses Playwright's Chromium (`npx playwright install chromium`), or your own if you set `CHROMIUM_PATH`.

## What I would change for production

1. **Watch n8n from outside.** Today an outage is noticed when a message fails or reminders are missed. An uptime monitor and alerts (Sentry, Datadog or similar) would notice in minutes.
2. **A real email provider**, with bounce and complaint handling, and a verified sending domain.
3. **Run n8n on Postgres**, with queue mode if volume grows, behind HTTPS, with its editor closed to the public.
4. **Keep secrets in a manager and rotate them.** Accept the old and new signing secret during a change. Use a separate Clerk, Convex and n8n for each environment.
5. **Rate limits** on requests and listings, and an **audit log** of admin actions.
6. **Data retention and account deletion.** Delete old notifications and failed n8n runs on a schedule, and remove a person's data when they ask.
7. **More than 100 overdue loans at once** would need paging. Today a run handles the first 100 and logs a warning.

## Use of AI

I built this with Claude Code, which wrote much of the code, tests and documentation while I directed and reviewed the work. The reasoning behind the main choices is in [docs/DECISIONS.md](docs/DECISIONS.md).
