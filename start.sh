#!/usr/bin/env sh
set -e
if [ ! -f .env ]; then
  cp .env.example .env
fi
if command -v docker >/dev/null 2>&1; then
  docker compose up --build
else
  echo "Docker no está instalado. Usa Docker Compose para levantar app + PostgreSQL."
  exit 1
fi
