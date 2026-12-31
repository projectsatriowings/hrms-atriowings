#!/usr/bin/env bash
# Complete deploy / update script for Attenza HRMS on Hostinger VPS.
# Domain: hrms.atriowings.in (Web :5032, API :5033 behind Nginx on :80/:443)
#
# Usage:
#   chmod +x scripts/deploy-vps.sh
#   ./scripts/deploy-vps.sh
#
# Optional env overrides:
#   APP_DIR=/var/www/attenza
#   UPLOAD_DIR=/var/lib/attenza/uploads
#   BRANCH=main

set -euo pipefail

APP_DIR="${APP_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
UPLOAD_DIR="${UPLOAD_DIR:-/var/lib/attenza/uploads}"
BRANCH="${BRANCH:-}"

cd "$APP_DIR"

echo "==> Checking prerequisites..."
for cmd in node npm pm2 curl; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "ERROR: Required command '$cmd' is not installed." >&2
    exit 1
  fi
done

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "ERROR: Node.js >= 20 is required (found $(node -v))." >&2
  exit 1
fi

if [ ! -f "apps/api/.env" ]; then
  echo "ERROR: apps/api/.env is missing." >&2
  echo "Create it from apps/api/.env.example before running deploy-vps.sh (see deploy/DEPLOY.md)." >&2
  exit 1
fi

if [ ! -f "apps/web/.env.production" ]; then
  echo "==> Creating apps/web/.env.production (NEXT_PUBLIC_API_URL=/api/v1)..."
  printf "NEXT_PUBLIC_API_URL=/api/v1\n" > apps/web/.env.production
fi

echo "==> Ensuring upload directory exists: $UPLOAD_DIR"
mkdir -p "$UPLOAD_DIR/field-visits"

if [ -n "$BRANCH" ]; then
  echo "==> Pulling latest code from branch '$BRANCH'..."
  git fetch origin "$BRANCH"
  git checkout "$BRANCH"
  git pull origin "$BRANCH"
fi

echo "==> Installing dependencies..."
npm ci

echo "==> Building @hrms/shared and generating Prisma client..."
npm run build -w @hrms/shared
npm exec -w @hrms/api -- prisma generate

echo "==> Running database migrations..."
MIGRATE_DB_URL="$(node -e '
  const fs = require("fs");
  const env = fs.readFileSync("apps/api/.env", "utf8");
  const direct = env.match(/^DIRECT_URL=["\x27]?([^"\x27\r\n]+)["\x27]?/m);
  if (direct) { console.log(direct[1]); process.exit(0); }
  const db = env.match(/^DATABASE_URL=["\x27]?([^"\x27\r\n]+)["\x27]?/m);
  if (db) console.log(db[1].replace("-pooler.", "."));
')"
if [ -n "$MIGRATE_DB_URL" ]; then
  DATABASE_URL="$MIGRATE_DB_URL" npm exec -w @hrms/api -- prisma migrate deploy
else
  npm exec -w @hrms/api -- prisma migrate deploy
fi

echo "==> Building @hrms/api and @hrms/web..."
npm run build -w @hrms/api
NEXT_PUBLIC_API_URL=/api/v1 npm run build -w @hrms/web

echo "==> Starting / restarting PM2 processes..."
if pm2 describe hrms-api >/dev/null 2>&1; then
  pm2 restart ecosystem.config.cjs --update-env
else
  pm2 start ecosystem.config.cjs
fi
pm2 save

echo "==> Waiting for API health check on http://127.0.0.1:5033/api/v1/health..."
HEALTH_OK=0
for i in $(seq 1 15); do
  if RESP="$(curl -fsS http://127.0.0.1:5033/api/v1/health 2>/dev/null)"; then
    echo "Health response: $RESP"
    if echo "$RESP" | grep -q '"db":"up"'; then
      HEALTH_OK=1
      break
    fi
  fi
  sleep 2
done

if [ "$HEALTH_OK" -ne 1 ]; then
  echo "ERROR: API health check failed or database is down. Check 'pm2 logs hrms-api'." >&2
  exit 1
fi

echo "==> Deployment complete! Verify live site at https://hrms.atriowings.in"
