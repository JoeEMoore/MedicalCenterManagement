#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [ ! -f .env ]; then
  cp .env.example .env
  echo "[setup] Created .env from .env.example"
fi

echo "[setup] Installing backend dependencies..."
npm install --no-audit --no-fund

if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  echo "[setup] Starting PostgreSQL via Docker Compose..."
  docker compose up -d postgres
  until docker compose exec -T postgres pg_isready -U mcms_user -d mcms >/dev/null 2>&1; do
    sleep 1
  done
elif command -v psql >/dev/null 2>&1; then
  echo "[setup] Using local PostgreSQL..."
  if command -v sudo >/dev/null 2>&1; then
    sudo service postgresql start >/dev/null 2>&1 || true
    sudo -u postgres psql -c "DO \$\$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'mcms_user') THEN CREATE ROLE mcms_user WITH LOGIN PASSWORD 'mcms_password'; END IF; END \$\$;" >/dev/null 2>&1 || true
    sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname = 'mcms'" | grep -q 1 || sudo -u postgres createdb -O mcms_user mcms
    sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname = 'mcms_test'" | grep -q 1 || sudo -u postgres createdb -O mcms_user mcms_test
    sudo -u postgres psql -d mcms -c "CREATE EXTENSION IF NOT EXISTS btree_gist; CREATE EXTENSION IF NOT EXISTS pgcrypto;" >/dev/null 2>&1 || true
    sudo -u postgres psql -d mcms_test -c "CREATE EXTENSION IF NOT EXISTS btree_gist; CREATE EXTENSION IF NOT EXISTS pgcrypto;" >/dev/null 2>&1 || true
  fi
else
  echo "[setup] ERROR: Neither Docker nor PostgreSQL is installed."
  exit 1
fi

echo "[setup] Running database migrations..."
npm run db:migrate

echo "[setup] Seeding John Smith & demo dataset..."
npm run db:seed

if [ -d client ] && [ -f client/package.json ]; then
  echo "[setup] Installing & building frontend..."
  npm --prefix client install --no-audit --no-fund
  npm --prefix client run build
fi

echo "[setup] Done! Run 'npm start' and open http://localhost:3000"
