#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [ ! -f .env ]; then
  cp .env.example .env
  echo "[setup] Created .env from .env.example"
fi

echo "[setup] Installing dependencies..."
npm install --no-audit --no-fund

ensure_db() {
  local db="$1"
  sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname = '$db'" | grep -q 1 \
    || sudo -u postgres createdb -O mcms_user "$db"
}

if command -v psql >/dev/null 2>&1; then
  echo "[setup] Using local PostgreSQL..."
  sudo service postgresql start >/dev/null 2>&1 || true
  sudo -u postgres psql -c "DO \$\$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'mcms_user') THEN CREATE ROLE mcms_user WITH LOGIN PASSWORD 'mcms_password' SUPERUSER; END IF; END \$\$;" >/dev/null
  ensure_db mcms
  ensure_db mcms_test
  sudo -u postgres psql -d mcms -c "CREATE EXTENSION IF NOT EXISTS pgcrypto;" >/dev/null
  sudo -u postgres psql -d mcms_test -c "CREATE EXTENSION IF NOT EXISTS pgcrypto;" >/dev/null
elif command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  echo "[setup] Starting PostgreSQL via Docker Compose (optional)..."
  docker compose up -d postgres
  until docker compose exec -T postgres pg_isready -U mcms_user -d mcms >/dev/null 2>&1; do sleep 1; done
  docker compose exec -T postgres psql -U mcms_user -d postgres -c "SELECT 1 FROM pg_database WHERE datname='mcms_test'" | grep -q 1 \
    || docker compose exec -T postgres psql -U mcms_user -d postgres -c "CREATE DATABASE mcms_test OWNER mcms_user;"
else
  echo "[setup] ERROR: Install PostgreSQL 16+ locally (preferred) or Docker."
  exit 1
fi

echo "[setup] Resetting schema + seed (db/schema.sql + db/seed.sql)..."
npm run db:reset

echo "[setup] Done. Run: npm start  →  http://localhost:3000"
