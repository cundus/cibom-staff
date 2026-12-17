#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="$SCRIPT_DIR/.env"
BACKUP_DIR="$SCRIPT_DIR/backups"
CONTAINER_NAME="cibom-postgres"
RETENTION_DAYS=14

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Error: file .env tidak ditemukan di $SCRIPT_DIR" >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

: "${POSTGRES_USER:?POSTGRES_USER wajib diisi di .env}"
: "${POSTGRES_DB:?POSTGRES_DB wajib diisi di .env}"

umask 077
mkdir -p "$BACKUP_DIR"

TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
OUTPUT_FILE="$BACKUP_DIR/cibom_${TIMESTAMP}.dump"
TMP_FILE="${OUTPUT_FILE}.tmp"

cleanup() {
  rm -f "$TMP_FILE"
}
trap cleanup EXIT

docker exec "$CONTAINER_NAME" \
  pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  --format=custom --no-owner --no-acl > "$TMP_FILE"

mv "$TMP_FILE" "$OUTPUT_FILE"
echo "Backup berhasil: $OUTPUT_FILE"

# Hapus backup .dump yang lebih tua dari 14 hari
find "$BACKUP_DIR" -type f -name '*.dump' -mtime +"$RETENTION_DAYS" -delete
