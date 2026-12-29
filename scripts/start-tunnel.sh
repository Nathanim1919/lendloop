#!/usr/bin/env bash
# Connects a hosted Convex deployment to n8n on this computer, through a public tunnel.
# Run it again after a restart: the tunnel gets a new address each time.
#
#   npx convex login                              (once)
#   bash scripts/start-tunnel.sh <deployment>     for example happy-otter-123
#
# Secrets are never printed. They are kept in .env.tunnel.local, which Git ignores,
# and are different from the local ones.
set -euo pipefail
cd "$(dirname "$0")/.."

deployment=${1:-}
[[ $deployment =~ ^[a-z]+-[a-z]+-[0-9]+$ ]] || {
  echo "Usage: bash scripts/start-tunnel.sh <deployment name, such as happy-otter-123>" >&2
  exit 1
}
site="https://$deployment.convex.site"
ENV_FILE=.env.tunnel.local
compose() { docker compose -f docker-compose.tunnel.yml "$@"; }

if [ ! -f "$ENV_FILE" ]; then
  (umask 077 && {
    echo "CONVEX_TO_N8N_SECRET=$(openssl rand -hex 32)"
    echo "N8N_TO_CONVEX_SECRET=$(openssl rand -hex 32)"
  } > "$ENV_FILE")
fi
# shellcheck disable=SC1090
source "$ENV_FILE"

wait_for_n8n() {
  for _ in $(seq 60); do
    curl -fsS -m 2 http://127.0.0.1:5679/healthz/readiness > /dev/null 2>&1 && return
    sleep 1
  done
  echo "n8n did not start. See: docker compose -f docker-compose.tunnel.yml logs n8n" >&2
  exit 1
}

compose up -d
wait_for_n8n

n8n_exec() { compose exec -T n8n "$@"; }

# Setting up n8n takes about a minute, so it is skipped when nothing changed since last time.
# The mark is kept in n8n's own volume, so it disappears together with the data.
MARK=/home/node/.n8n/lendloop-setup
setup=$({ echo "$site $CONVEX_TO_N8N_SECRET $N8N_TO_CONVEX_SECRET"; cat "$0" n8n/workflows/*.json; } | sha256sum | cut -d' ' -f1)
if [ "$(n8n_exec cat "$MARK" 2> /dev/null || true)" != "$setup" ]; then
  # Sent over stdin so the secrets do not appear in the process list.
  n8n_exec sh -c 'umask 077; f=$(mktemp); trap "rm -f $f" EXIT; cat > "$f"; n8n import:credentials --input="$f"' <<JSON
[
  {"id":"lendloopConvexToN8n","name":"LendLoop: Convex to n8n","type":"crypto","data":{"hmacSecret":"$CONVEX_TO_N8N_SECRET"}},
  {"id":"lendloopN8nToConvex","name":"LendLoop: n8n to Convex","type":"crypto","data":{"hmacSecret":"$N8N_TO_CONVEX_SECRET"}},
  {"id":"lendloopSmtp","name":"LendLoop: email","type":"smtp","data":{"host":"mailpit","port":1025,"secure":false,"disableStartTls":true,"user":"","password":""}}
]
JSON

  # The exported workflows call local Convex. Here they call the hosted one instead.
  folder=$(mktemp -d)
  trap 'rm -rf "$folder"' EXIT
  for file in n8n/workflows/*.json; do
    sed "s|http://host.docker.internal:3211|$site|" "$file" > "$folder/$(basename "$file")"
  done
  tar -C "$folder" -c . |
    n8n_exec sh -c 'd=$(mktemp -d); trap "rm -rf $d" EXIT; tar -C "$d" -x && n8n import:workflow --separate --input="$d"'
  # Shared workflows go first: the others cannot be published without them.
  for name in signed-convex-request error-handler send-and-report connection-check overdue-reminders request-notification; do
    id=$(sed -n 's/^  "id": "\(.*\)",$/\1/p' "n8n/workflows/$name.json")
    n8n_exec n8n publish:workflow --id="$id"
  done
  compose restart n8n
  wait_for_n8n
  echo "$setup" | n8n_exec sh -c "cat > $MARK"
fi

url=""
for _ in $(seq 30); do
  # The last one, because the log keeps addresses from earlier starts.
  url=$(compose logs --no-log-prefix tunnel 2>&1 | grep -oE 'https://[a-z0-9]+(-[a-z0-9]+)+\.trycloudflare\.com' | tail -1 || true)
  [ -n "$url" ] && break
  sleep 1
done
[ -n "$url" ] || { echo "The tunnel did not start. See: docker compose -f docker-compose.tunnel.yml logs tunnel" >&2; exit 1; }

(umask 077 && {
  echo "CONVEX_TO_N8N_SECRET=$CONVEX_TO_N8N_SECRET"
  echo "N8N_TO_CONVEX_SECRET=$N8N_TO_CONVEX_SECRET"
  echo "N8N_WEBHOOK_BASE_URL=$url"
} > "$ENV_FILE")
echo "Tunnel: $url"

npx --no-install convex env set --force --from-file "$ENV_FILE" --deployment "$deployment" || {
  echo "n8n is running, but Convex was not updated. Run 'npx convex login', then this script again." >&2
  exit 1
}

echo "Connected. Emails: http://127.0.0.1:8026   n8n: http://127.0.0.1:5679"
echo "Check with: ENV_FILE=$ENV_FILE CONVEX_SITE_URL=$site node scripts/check-connection.mjs"
