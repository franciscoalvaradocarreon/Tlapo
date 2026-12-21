#!/usr/bin/env bash
# Prueba de restauración de la base TLAPO en una base temporal.
#   ./restore-tlapo-test.sh           usa el último respaldo local
#   ./restore-tlapo-test.sh --bucket  baja el último respaldo del bucket OCI
set -euo pipefail

cd /opt/tlapo
BACKUP_DIR=/opt/tlapo/respaldos
OCI=/home/ubuntu/oci-venv/bin/oci
REGION=mx-queretaro-1
BUCKET=sirve-sih-respaldos
PREFIX=tlapo/base
SCHEMA="$(grep '^DB_SCHEMA=' .env | cut -d= -f2- || true)"
SCHEMA="${SCHEMA:-Tlapo}"
TEST_DB="TLAPO_restore_test_$(date +%s)"
TMP_DUMP="/tmp/tlapo-restore-${TEST_DB}.dump"
ORIGEN="local"
INICIO="$(date +%s)"

if [ "${1:-}" = "--bucket" ]; then
  ORIGEN="bucket"
  REMOTE="$("$OCI" os object list --auth instance_principal --region "$REGION" \
    --bucket-name "$BUCKET" --prefix "$PREFIX/" --all \
    --query 'data[].name' --raw-output 2>/dev/null \
    | tr -d '",[]' | tr ' ' '\n' | grep '^tlapo/base/.*\.dump$' | sort | tail -1)"
  if [ -z "$REMOTE" ]; then
    echo "No hay respaldos en el bucket" >&2
    exit 1
  fi
  timeout 300 "$OCI" os object get --auth instance_principal --region "$REGION" \
    --bucket-name "$BUCKET" --name "$REMOTE" --file "$TMP_DUMP" >/dev/null
  LATEST="$TMP_DUMP"
  ETIQUETA="$REMOTE"
else
  LATEST="$(find "$BACKUP_DIR" -maxdepth 1 -type f -name 'TLAPO-*.dump' | sort | tail -1)"
  ETIQUETA="$LATEST"
  if [ -z "$LATEST" ]; then
    echo "No hay respaldos en $BACKUP_DIR" >&2
    exit 1
  fi
fi

cleanup() {
  docker exec sih-ia-db-1 dropdb -U User_app --if-exists "$TEST_DB" >/dev/null 2>&1 || true
  rm -f "$TMP_DUMP"
  docker exec sih-ia-db-1 rm -f /tmp/tlapo-restore-test.dump >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker exec sih-ia-db-1 createdb -U User_app -O tlapo_app "$TEST_DB"
docker cp "$LATEST" sih-ia-db-1:/tmp/tlapo-restore-test.dump >/dev/null
docker exec sih-ia-db-1 \
  pg_restore -U tlapo_app -d "$TEST_DB" --no-owner --no-acl --exit-on-error /tmp/tlapo-restore-test.dump

PROD_TABLES="$(docker exec sih-ia-db-1 \
  psql -U tlapo_app -d TLAPO -tAc \
  "select table_name from information_schema.tables where table_schema='$SCHEMA' and table_type='BASE TABLE' order by table_name" | sort)"
REST_TABLES="$(docker exec sih-ia-db-1 \
  psql -U tlapo_app -d "$TEST_DB" -tAc \
  "select table_name from information_schema.tables where table_schema='$SCHEMA' and table_type='BASE TABLE' order by table_name" | sort)"

if [ -z "$PROD_TABLES" ] || [ "$PROD_TABLES" != "$REST_TABLES" ]; then
  echo "La lista de tablas restaurada no coincide con producción" >&2
  echo "Producción: $PROD_TABLES" >&2
  echo "Restaurado: $REST_TABLES" >&2
  exit 1
fi

while IFS= read -r tabla; do
  [ -z "$tabla" ] && continue
  docker exec sih-ia-db-1 \
    psql -U tlapo_app -d "$TEST_DB" -tAc "select count(*) from \"$SCHEMA\".\"$tabla\"" >/dev/null
done <<< "$REST_TABLES"

COMPARADAS="$(printf '%s\n' "$REST_TABLES" | grep -c . || true)"

FIN="$(date +%s)"
DURACION=$((FIN - INICIO))
echo "$(date -Is) restauración ok origen=$ORIGEN tablas=$COMPARADAS archivo=$ETIQUETA bytes=$(stat -c%s "$LATEST") segundos=$DURACION"
