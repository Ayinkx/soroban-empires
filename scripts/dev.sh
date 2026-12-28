#!/usr/bin/env bash
#
# Starts Postgres, runs the migrations, then starts the backend and frontend.
#
# Usage: ./scripts/dev.sh

set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

if ! command -v pnpm > /dev/null; then
  echo "❌ pnpm is not installed: npm install -g pnpm" >&2
  exit 1
fi
if ! docker info > /dev/null 2>&1; then
  echo "❌ Docker is not running; Postgres needs it." >&2
  exit 1
fi

echo "📦 Starting Postgres..."
docker compose up -d --wait postgres

echo "📥 Installing dependencies..."
pnpm install

if [ ! -f backend/.env ]; then
  cp backend/.env.example backend/.env
  echo "   Created backend/.env from .env.example; add your contract IDs to index events."
fi

# The frontend and the migrations import or read these, so they come first.
pnpm --filter @soroban-empires/sdk build
set -a
# shellcheck disable=SC1091
source <(grep -E '^(DATABASE_URL|PORT)=' backend/.env)
set +a
pnpm --filter @soroban-empires/backend migrate:up

echo "🚀 Backend: http://localhost:${PORT:-3000}  Frontend: http://localhost:5173  (Ctrl+C stops both)"
trap 'kill 0' EXIT
pnpm --filter @soroban-empires/backend dev &
pnpm --filter @soroban-empires/frontend dev &
wait
