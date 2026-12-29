# How LendLoop is hosted

The live demo is at https://lendloop-3af2.vercel.app. This explains what runs where, how it was set up, and what each file does.

## What runs where

```mermaid
flowchart LR
  B[Visitor's browser] --> V[Vercel: the website]
  B <-->|live data| C[(Convex cloud: data and rules)]
  B -->|sign in| K[Clerk]
  C -->|signed message| T[Cloudflare tunnel]
  subgraph computer [Your computer, in Docker]
    T --> G[gate: allows two addresses]
    G --> N[n8n: writes and sends emails]
    N --> M[Mailpit: test inbox]
  end
  N -->|signed answer| C
```

| Part | Where | If it stops |
|---|---|---|
| Website | Vercel | The site is down |
| Data and rules | Convex, deployment `valiant-cod-225` | Pages stay on grey placeholders |
| Sign-in | Clerk, development keys | Nobody can sign in |
| Emails | n8n on your computer | Lending still works. Messages are retried for about an hour, then show as failed on the Admin page |

**Why a tunnel?** Convex is on the internet, and n8n is on a computer the internet cannot reach. The tunnel gives n8n a temporary public address.

## What we did, in order

1. **Convex:** created a project with a production deployment. Set `CLERK_JWT_ISSUER_DOMAIN`, so it trusts sign-ins from our Clerk app. Created a deploy key, so Vercel may upload our functions.
2. **Vercel:** imported the GitHub repository, and added the deploy key and the two Clerk keys.
3. **Build command:** changed it to `npx convex deploy --cmd 'npm run build'`. This builds the website with the right Convex address, then uploads the functions in `convex/`. Before this change the website was online but Convex was empty.
4. **n8n:** started a second n8n for the live site, behind a tunnel, with `scripts/start-tunnel.sh`.
5. **Connected them:** the script gave Convex the tunnel's address and the signing secrets. We also set `APP_URL`, so links in emails open the live site.
6. **Checked:** 12 test messages, valid and tampered, in both directions.

No application code changed. The website and the Convex functions are the same as before.

## The files we added or changed

| File | What it is |
|---|---|
| `docker-compose.tunnel.yml` | New. The list of programs Docker runs for the live site |
| `scripts/start-tunnel.sh` | New. Starts them and connects them to Convex |
| `scripts/check-connection.mjs` | Changed two lines, so it can test the live site as well as the local one |
| `.env.tunnel.local` | Created by the script. Holds secrets, and Git ignores it |

### `docker-compose.tunnel.yml`

Four programs, separate from the local ones in `docker-compose.yml`:

- **n8n** runs the workflows. Its editor opens only on this computer.
- **mailpit** is a test inbox. It catches every email, so nothing reaches real people.
- **gate** is a small web server (Caddy) and the only thing the tunnel can reach. It passes on two webhook addresses and answers 404 to everything else, so the n8n editor and login are never public.
- **tunnel** (Cloudflare) provides the public address.

### `scripts/start-tunnel.sh`

1. Creates two random signing secrets, the first time only.
2. Starts the four programs and waits for n8n.
3. Loads the secrets and the workflows into n8n. In the workflows it replaces the local Convex address with the live one. This is skipped when nothing changed.
4. Finds the tunnel's current address in its log.
5. Saves the address and both secrets in Convex.

### Why there are two secrets

The tunnel address is public, so anyone could send messages to it. Convex signs each message with one secret and n8n signs its answers with the other. Anything unsigned, changed, or older than 5 minutes is refused.

## Settings

| Where | Name | Purpose |
|---|---|---|
| Vercel | `CONVEX_DEPLOY_KEY` | Lets the build upload functions |
| Vercel | `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Sign-in |
| Convex | `CLERK_JWT_ISSUER_DOMAIN` | The Clerk app Convex trusts |
| Convex | `APP_URL` | Links in emails |
| Convex | `N8N_WEBHOOK_BASE_URL` | The tunnel's address, set by the script |
| Convex | `CONVEX_TO_N8N_SECRET`, `N8N_TO_CONVEX_SECRET` | Signing, set by the script |

`NEXT_PUBLIC_CONVEX_URL` is not set in Vercel on purpose: the build command provides it.

## Everyday use

**Update the live site:** push to `main`. Vercel builds it and updates Convex too.

**After restarting the computer or Docker:** the tunnel has a new address, so run

```bash
bash scripts/start-tunnel.sh valiant-cod-225
```

**Check the connection:** expect 12 lines that say `PASS`.

```bash
ENV_FILE=.env.tunnel.local CONVEX_SITE_URL=https://valiant-cod-225.convex.site node scripts/check-connection.mjs
```

**Stop n8n and the tunnel:** `docker compose -f docker-compose.tunnel.yml down`

| | Local | Live site |
|---|---|---|
| Website | http://localhost:3000 | https://lendloop-3af2.vercel.app |
| Test inbox | http://127.0.0.1:8025 | http://127.0.0.1:8026 |
| n8n editor | http://127.0.0.1:5678 | http://127.0.0.1:5679 |
| Convex commands | `npx convex ...` | add `--deployment valiant-cod-225` |

Careful: `npx convex deploy` always goes to the live site, even from this computer.

## Problems we met

| What we saw | Why | Fix |
|---|---|---|
| Convex dashboard said "WebSocket connection failed", and the live site stayed on grey placeholders | Something in one browser blocks WebSockets, which carry all live data | Used Chrome |
| Vercel refused `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` as a secret | Names starting with `NEXT_PUBLIC_` are visible in the browser. This key is meant to be | Saved it as Config |
| Website online, but Convex had no functions | The functions had not been uploaded | Set the build command above and redeployed |

## Limits of this setup

It is a demo. For real users it needs n8n on a server that is always on, a real email provider, and Clerk production keys, which require your own domain. See [what I would change for production](../README.md#what-i-would-change-for-production).
