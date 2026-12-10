#!/usr/bin/env bash
set -euo pipefail

# The SSH forced command provides only the immutable release identifier.
IFS= read -r release
if [[ ! "$release" =~ ^[0-9a-f]{40}$ ]]; then
  printf '%s\n' 'Identificatorul versiunii este invalid.' >&2
  exit 1
fi

cd /home/ubuntu/p35-bootstrap
export P35_IMAGE="ghcr.io/andreeaziduu/proiect2-web2:$release"
compose=(docker compose --env-file .env -f docker-compose.prod.yml)

for volume in p35-bootstrap_pgdata p35-bootstrap_caddy_data p35-bootstrap_caddy_config; do
  docker volume inspect "$volume" >/dev/null
done

"${compose[@]}" pull web
"${compose[@]}" up -d --wait --wait-timeout 60 db
"${compose[@]}" run --rm --no-deps web npm run db:migrate
"${compose[@]}" up -d --no-deps web caddy
for attempt in {1..5}; do
  if "${compose[@]}" exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile; then
    break
  fi
  if (( attempt == 5 )); then
    exit 1
  fi
  sleep 2
done

SMOKE_ACCOUNTS="$(cat /etc/p35/smoke-accounts.json)" \
  bash scripts/smoke.sh https://p35-pilates.duckdns.org
printf 'Versiune verificată: %s\n' "$release"
