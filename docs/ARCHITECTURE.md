# LendLoop architecture

Status: **draft for discussion**. Nothing is built yet.

LendLoop is a neighborhood tool-lending board. Neighbors list tools, request them for a date range, and get notifications and overdue reminders through n8n.

## 1. What we optimize for

The brief grades five things. Each one gets a deliberate answer.

| They evaluate | Our answer |
|---|---|
| Code structure and clarity | Thin UI, all rules in Convex, one loan state machine |
| Security-minded thinking | Every function authorizes on the server; signed calls both ways; minimal personal data sent to n8n |
| UX and practicality | One clear next action per loan; works on a phone; useful with no training |
| Integration reliability | Outbox, retries, claim-before-send, visible failures |
| Documentation and reasoning | This doc, a short README, and a production note |

**Out of scope:** payments, chat, photos, maps, ratings. A small app that is finished beats a large one that is not.

## 2. System overview

```mermaid
flowchart LR
  B[Browser: Next.js] -->|queries and mutations| C[(Convex)]
  B -->|sign in| K[Clerk]
  K -.->|JWT, verified by Convex| C
  C -->|signed webhook: event ID only| N[n8n]
  N -->|signed: claim, report result| C
  N -->|email| M[Mailpit locally, SMTP in production]
```

| Part | Owns | Does not own |
|---|---|---|
| Next.js | Screens, forms, loading and error states | Permissions |
| Clerk | Identity and sessions | Roles |
| Convex | Data, roles, business rules, delivery state | Message wording and sending |
| n8n | Scheduling, message wording, sending | Any source of truth |

If n8n is down, lending still works. Notifications wait, and the admin can see that they are waiting.

## 3. Data model

**users**: `clerkId`, `name`, `email`, `role` (`user` or `admin`), `isTrustedLender`

**tools**: `ownerId`, `name`, `category`, `condition`, `description`, `removedAt?`, `removedBy?`

**loans**: `toolId`, `lenderId`, `borrowerId`, `startDate`, `endDate`, `status`, `decidedAt?`, `returnedAt?`

**notifications**: `dedupeKey`, `kind`, `loanId`, `recipientId`, `status`, `attempts`, `nextAttemptAt?`, `claimedBy?`, `sentAt?`, `errorCode?`

**workflowFailures**: `key`, `workflow`, `step?`

Choices worth explaining:

- **A request and a loan are one record** at different stages, so there is nothing to keep in sync.
- **Overdue is calculated, never stored**: approved, and `endDate` is before today. A stored flag could go stale.
- **Dates are `YYYY-MM-DD` strings** in one configured neighborhood timezone. This avoids off-by-one-day bugs.
- **Listings are soft-deleted**, so loan history survives.

### Loan states

```mermaid
stateDiagram-v2
  [*] --> pending: borrower requests
  pending --> approved: lender approves
  pending --> declined: lender declines
  pending --> cancelled: borrower cancels or listing removed
  approved --> returned: lender confirms return
```

Rules, all enforced in Convex mutations:

- You cannot borrow your own tool, request past dates, or end before you start.
- Approval re-checks for overlapping approved loans in the same transaction, so two approvals cannot double-book a tool.
- Approving one request automatically declines overlapping pending ones and notifies those borrowers.
- A tool that is overdue cannot be approved for anyone else until it is returned.
- A listing with an approved loan cannot be deleted by its owner. An admin can remove it; the loan stays open until the tool is returned.

## 4. Authorization

Roles live in the Convex `users` table. The client can never set a role. The first admin is created with an internal function run from the CLI.

| Action | Visitor | User | Admin |
|---|---|---|---|
| See available tool names and categories | Yes | Yes | Yes |
| See full listings | No | Yes | Yes |
| Create a listing | No | Yes | Yes |
| Edit a listing | No | Own | Own |
| Remove a listing | No | Own | Any |
| Request a tool | No | Not own | Not own |
| Approve, decline, mark returned | No | Own tools | Own tools |
| View loans | No | Own | All |
| Mark a Trusted Lender | No | No | Yes |

Implementation:

- Three function wrappers, `publicQuery`, `userMutation`/`userQuery` and `adminMutation`/`adminQuery`, load the caller from the verified token. Raw Convex builders are blocked by lint outside that file.
- Ownership checks live in small helpers such as `requireToolOwner`.
- The user ID always comes from the token, never from an argument.
- The public query has a strict return validator: name and category only. A new field cannot leak by accident.
- Next.js route protection is for convenience. Convex is the security boundary.

## 5. Automation

### The problem to solve

Convex scheduled actions run **at most once** and are not retried. Webhooks can also succeed while the response is lost. A simple "call the webhook after saving" therefore loses some messages and duplicates others.

### Outbox plus claim

```mermaid
sequenceDiagram
  participant A as Convex
  participant N as n8n
  participant M as Email
  A->>A: One transaction: save loan change, notification, scheduled dispatch
  A->>N: Signed webhook with eventId and type
  N->>N: Verify signature and timestamp
  N-->>A: 202 accepted
  N->>A: Signed claim(eventId, executionId)
  A-->>N: Recipient, tool name, dates (or "already handled")
  N->>M: Send
  N->>A: Signed result(eventId, sent or failed)
```

1. The notification is saved in the same transaction as the loan change. One cannot exist without the other.
2. Failed dispatches retry with growing delays, up to 5 attempts over a bit more than an hour, then become `failed` and appear on the admin page.
3. A Convex cron picks up anything stuck, including dispatches that never ran.
4. **n8n must claim a notification before sending it.** Only one execution can win, so duplicate webhooks do not create duplicate emails.
5. The webhook contains no personal data. n8n gets it only after a valid claim.
6. If the mail server cannot be reached, n8n tries again each minute, up to 5 times. Any other email error is reported as `failed` and not retried, because the email may already have gone out.

### Workflows

| File | Trigger | Job |
|---|---|---|
| `request-notification.json` | Webhook | Verify, claim, write the email |
| `overdue-reminders.json` | Daily at 9:00, again at 13:00 | Claim today's overdue loans, write each reminder |
| `send-and-report.json` | Called by the two above | Send one email, report how it went |
| `error-handler.json` | Error Trigger | Record the failure in Convex |
| `signed-convex-request.json` | Called by the others | Sign and send one request, with retries |

Reminders use the key `overdue:{loanId}:{date}`, so a loan gets at most one reminder a day even if the workflow is run twice. That makes the 13:00 run a safe second chance if n8n was off at 9:00.

**If n8n never runs**, its error workflow cannot help. A Convex cron checks that overdue loans were claimed that day and raises a warning on the admin page if not.

The error handler is attached to every sending workflow but not to `signed-convex-request.json`. The handler uses that workflow itself, so with Convex down it would keep triggering itself. Its callers wait for it, so they fail and report instead.

### The honest limit

Exactly-once email is not possible: n8n could crash after sending but before reporting. We choose **no duplicates over guaranteed delivery**. Such a notification is marked `unconfirmed`, shown to the admin, and only resent by hand. An overdue loan gets a new reminder the next day anyway.

## 6. Securing the integration

- **Signature:** HMAC-SHA256 over timestamp, method, path and exact raw body.
- **Separate secrets** for each direction, so one leak does not expose both.
- **Replay:** requests older than 5 minutes are rejected. Within that window, claims and results are idempotent.
- **Verification in Convex:** Web Crypto's `verify`, not string comparison.
- **Verification in n8n:** the Webhook node keeps the raw body, and the Crypto node computes the HMAC using an n8n credential. A plain comparison is not constant-time, so we HMAC both values again before comparing.
- **Secrets:** Convex environment variables and n8n credentials only. n8n 2.x blocks environment access from Code nodes by default, and we keep that on.
- **CI check:** fails if exported workflow JSON contains anything that looks like a secret.

### Data minimization

| Goes to | Fields |
|---|---|
| Public page | Tool name, category |
| Webhook | Event ID, event type |
| n8n after claim | Message type, recipient first name and email, tool name, dates, dashboard link |
| Never sent | Clerk ID, role, description, the other person's email |

n8n is set not to store data from successful runs. It does store failed runs, which can include one recipient's name and email, so someone can see what went wrong. Failure records in Convex hold only the names of the workflow and the step.

## 7. User experience

| Screen | Purpose |
|---|---|
| `/` | Tagline, public tool list, "Sign in to lend or borrow" |
| `/tools` | All tools, availability, category filter |
| `/tools/[id]` | Details and date-range request |
| `/dashboard` | My listings, My requests, Incoming requests |
| `/admin` | Listings, loans, trusted lenders, automation health |

What should make it feel good:

- **Plain status text:** "Available", "On loan until Jan 4", "Due tomorrow", "3 days overdue".
- **One main action per card**, such as Approve or Mark returned.
- **Incoming requests come first** when any are waiting, with a count.
- **Unavailable dates are disabled** in the picker, before the user hits an error.
- **Live updates** from Convex: approve in one window, see it in the other.
- **Automation activity on each loan** (the bonus): "Reminder sent 2 days ago".
- Helpful empty states, keyboard support, readable contrast, mobile first.

## 8. Repository

```
app/                 Next.js routes
components/          UI components
convex/
  schema.ts
  lib/               auth wrappers, state machine, HMAC, dates
  tools.ts  loans.ts  users.ts  admin.ts
  notifications.ts   outbox, dispatch, claim, report
  http.ts            endpoints for n8n
  crons.ts
n8n/workflows/       exported JSON
tests/               unit and end-to-end
docs/ARCHITECTURE.md
docker-compose.yml   n8n and Mailpit
```

TypeScript strict, Tailwind with shadcn/ui, Next.js 16, n8n 2.x with a pinned image version.

## 9. Running it

**Networking trap:** Convex's cloud cannot call n8n on `localhost`. Two supported setups:

- **Local (default):** a local Convex deployment, with n8n and Mailpit in Docker. No tunnel needed. Emails appear in Mailpit's web inbox, so the reviewer needs no email account.
- **Hosted demo:** Vercel, Convex cloud, and a public n8n instance.

Reviewers need their own free Clerk keys locally. A seed command creates sample tools and one overdue loan, so reminders can be tested immediately.

## 10. Testing

| Level | Covers |
|---|---|
| Convex function tests | Every cell of the permission table, state changes, double-booking |
| Integration tests | Bad signature, old timestamp, duplicate claim, duplicate result |
| End to end | List, request, approve, email arrives, return |
| Manual failure drill | Stop n8n, approve a loan, restart, watch it recover |

CI runs type checking, lint, tests and the secret check.

## 11. Build order

1. **Prove the risky part:** local Convex and n8n exchanging one signed message in both directions.
2. Schema, auth, permissions, loan rules, with tests.
3. Screens for listing, borrowing and approving.
4. Outbox and the notification workflow.
5. Reminders, error workflow, admin health, activity timeline.
6. Polish, seed data, README, hosted demo, short video.

If time runs short, cut in this order: video, hosted demo, admin health page styling. Never cut permission tests, signatures or the README.

## 12. For production

Add rate limits, secret rotation, an email provider with bounce handling, Sentry or Datadog alerts, an audit log, data retention and account deletion, separate environments, and n8n on Postgres with queue mode.

## 13. Open decisions

| Question | Proposal | Alternative |
|---|---|---|
| Notification channel | Email through Mailpit | Discord: quick to demo, but one shared channel exposes private loans |
| Who marks a loan returned? | Lender, who has the tool back | Borrower marks, lender confirms |
| Overlapping requests on approval | Auto-decline and notify | Leave pending |
| Hosted demo | Yes, if n8n hosting is available | Local only, plus a video |

**To confirm in step 1:** n8n in Docker can reach local Convex, raw-body signatures match for non-English text, and the Clerk token includes the user's email.
