#!/usr/bin/env bash
# Comprueba que el respaldo más reciente de Tlapo existe, es reciente, es legible
# y también está en el bucket de OCI.
set -euo pipefail

MAX_HORAS="${1:-48}"
BACKUP_DIR=/opt/tlapo/respaldos
OCI=/home/ubuntu/oci-venv/bin/oci
REGION=mx-queretaro-1
BUCKET=sirve-sih-respaldos
PREFIX=tlapo/base
LATEST="$(find "$BACKUP_DIR" -maxdepth 1 -type f -name 'TLAPO-*.dump' | sort | tail -1)"

if [ -z "$LATEST" ]; then
  echo "No hay respaldos en $BACKUP_DIR" >&2
  exit 1
fi

AGE_SECONDS=$(( $(date +%s) - $(stat -c %Y "$LATEST") ))
AGE_HOURS=$(( AGE_SECONDS / 3600 ))
SIZE="$(stat -c %s "$LATEST")"

if [ "$AGE_HOURS" -gt "$MAX_HORAS" ]; then
  echo "El respaldo más reciente tiene $AGE_HOURS h (máximo $MAX_HORAS h): $LATEST" >&2
  exit 1
fi
if [ "$SIZE" -lt 1024 ]; then
  echo "El respaldo está vacío o es demasiado pequeño: $LATEST" >&2
  exit 1
fi

docker cp "$LATEST" sih-ia-db-1:/tmp/tlapo-guard.dump >/dev/null
if ! docker exec sih-ia-db-1 pg_restore --no-owner --no-acl --file=/dev/null /tmp/tlapo-guard.dump >/dev/null; then
  docker exec sih-ia-db-1 rm -f /tmp/tlapo-guard.dump
  echo "El respaldo no se puede leer completo: $LATEST" >&2
  exit 1
fi
docker exec sih-ia-db-1 rm -f /tmp/tlapo-guard.dump

REMOTE="$PREFIX/$(basename "$LATEST")"
if [ ! -x "$OCI" ]; then
  echo "No existe el CLI de OCI; no se puede comprobar el bucket" >&2
  exit 1
fi
if ! timeout 60 "$OCI" os object head --auth instance_principal --region "$REGION" \
      --bucket-name "$BUCKET" --name "$REMOTE" >/dev/null 2>&1; then
  echo "El respaldo no está en el bucket: $REMOTE" >&2
  exit 1
fi

echo "OK respaldo=$LATEST edad=${AGE_HOURS}h bytes=$SIZE bucket=$REMOTE"
