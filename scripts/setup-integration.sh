#!/usr/bin/env bash
# Creates the signing secrets (once) and loads them into local Convex and n8n,
# along with the n8n workflows. `npx convex dev` and `docker compose up -d` must be running.
# Secrets are never printed. They are kept in .env.integration.local, which Git ignores.
set -euo pipefail
cd "$(dirname "$0")/.."

ENV_FILE=.env.integration.local
if [ ! -f "$ENV_FILE" ]; then
  (umask 077 && {
    echo "CONVEX_TO_N8N_SECRET=$(openssl rand -hex 32)"
    echo "N8N_TO_CONVEX_SECRET=$(openssl rand -hex 32)"
    echo "N8N_WEBHOOK_BASE_URL=http://127.0.0.1:5678"
  } > "$ENV_FILE")
fi
# shellcheck disable=SC1090
source "$ENV_FILE"

issuer=$(sed -n 's/^CLERK_FRONTEND_API_URL=//p' .env.local | tr -d "\"'")
[ -n "$issuer" ] || { echo "Set CLERK_FRONTEND_API_URL in .env.local first" >&2; exit 1; }
npx --no-install convex env set CLERK_JWT_ISSUER_DOMAIN "$issuer"
npx --no-install convex env set --force --from-file "$ENV_FILE"

n8n_exec() { docker compose exec -T n8n "$@"; }

# Sent over stdin so the secrets do not appear in the process list.
n8n_exec sh -c 'umask 077; f=$(mktemp); trap "rm -f $f" EXIT; cat > "$f"; n8n import:credentials --input="$f"' <<JSON
[
  {"id":"lendloopConvexToN8n","name":"LendLoop: Convex to n8n","type":"crypto","data":{"hmacSecret":"$CONVEX_TO_N8N_SECRET"}},
  {"id":"lendloopN8nToConvex","name":"LendLoop: n8n to Convex","type":"crypto","data":{"hmacSecret":"$N8N_TO_CONVEX_SECRET"}},
  {"id":"lendloopSmtp","name":"LendLoop: email","type":"smtp","data":{"host":"mailpit","port":1025,"secure":false,"disableStartTls":true,"user":"","password":""}}
]
JSON

# Import them all before publishing, because some workflows call another one.
for file in n8n/workflows/*.json; do
  n8n_exec sh -c 'f=$(mktemp); trap "rm -f $f" EXIT; cat > "$f"; n8n import:workflow --input="$f"' < "$file"
done
# Shared workflows go first: the others cannot be published without them.
for file in n8n/workflows/{signed-convex-request,error-handler,send-and-report}.json n8n/workflows/*.json; do
  id=$(sed -n 's/^  "id": "\(.*\)",$/\1/p' "$file")
  n8n_exec n8n publish:workflow --id="$id"
done

# Restart so the published workflows are live as soon as n8n is ready.
docker compose restart n8n
echo "Convex and n8n are set up. Check with: node scripts/check-connection.mjs"
