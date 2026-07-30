#!/usr/bin/env bash
set -Eeuo pipefail

superset db upgrade

if ! superset fab list-users | grep -Fq "${SUPERSET_ADMIN_USERNAME}"; then
  superset fab create-admin \
    --username "${SUPERSET_ADMIN_USERNAME}" \
    --firstname Gray \
    --lastname Analytics \
    --email "${SUPERSET_ADMIN_EMAIL}" \
    --password "${SUPERSET_ADMIN_PASSWORD}"
fi

superset init
exec gunicorn \
  --bind 0.0.0.0:8088 \
  --workers 2 \
  --worker-class gthread \
  --threads 8 \
  --timeout 120 \
  "superset.app:create_app()"
