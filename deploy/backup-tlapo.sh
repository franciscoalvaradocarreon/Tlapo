#!/usr/bin/env bash
# Respaldo diario de la base TLAPO.
# - copia local: /opt/tlapo/respaldos, 14 días
# - copia fuera del servidor: bucket OCI sirve-sih-respaldos/tlapo/base, 30 días
set -euo pipefail

cd /opt/tlapo
umask 077
BACKUP_DIR=/opt/tlapo/respaldos
OCI=/home/ubuntu/oci-venv/bin/oci
REGION=mx-queretaro-1
BUCKET=sirve-sih-respaldos
PREFIX=tlapo/base
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

STAMP="$(date +%Y%m%d-%H%M%S)"
OUT="$BACKUP_DIR/TLAPO-$STAMP.dump"
TMP_OUT="$OUT.tmp"

cleanup() {
  rm -f "$TMP_OUT"
  docker exec sih-ia-db-1 rm -f /tmp/tlapo-backup-check.dump >/dev/null 2>&1 || true
}
trap cleanup EXIT

# Las tablas tienen RLS FORCE: pg_dump debe usar el superusuario local del
# clúster (confianza por socket dentro del contenedor). El rol de la
# aplicación (tlapo_app) no puede leer las tablas para respaldarlas.
docker exec sih-ia-db-1 \
  pg_dump -U User_app -d TLAPO --format=custom --no-owner --no-acl > "$TMP_OUT"

docker cp "$TMP_OUT" sih-ia-db-1:/tmp/tlapo-backup-check.dump >/dev/null
docker exec sih-ia-db-1 pg_restore --no-owner --no-acl --file=/dev/null /tmp/tlapo-backup-check.dump >/dev/null
docker exec sih-ia-db-1 rm -f /tmp/tlapo-backup-check.dump
chmod 600 "$TMP_OUT"
mv "$TMP_OUT" "$OUT"
trap - EXIT

FALLOS=0
if [ -x "$OCI" ]; then
  REMOTE="${PREFIX}/$(basename "$OUT")"
  if timeout 300 "$OCI" os object put --auth instance_principal --region "$REGION" \
      --bucket-name "$BUCKET" --file "$OUT" --force --name "$REMOTE" >/dev/null 2>&1; then
    echo "$(date -Is) subido al bucket: $REMOTE"
  else
    echo "$(date -Is) ERROR: no se pudo subir $REMOTE al bucket" >&2
    FALLOS=$((FALLOS + 1))
  fi

  LIMITE="$(date -u -d '30 days ago' +%Y-%m-%dT%H:%M:%SZ)"
  while read -r nombre; do
    [ -z "$nombre" ] && continue
    timeout 120 "$OCI" os object delete --auth instance_principal --region "$REGION" \
      --bucket-name "$BUCKET" --object-name "$nombre" --force >/dev/null 2>&1 || true
  done < <(timeout 180 "$OCI" os object list --auth instance_principal --region "$REGION" \
              --bucket-name "$BUCKET" --prefix "$PREFIX/" --all \
              --query "data[?\"time-created\"<='$LIMITE'].name" --raw-output 2>/dev/null \
              | tr -d '",[]' | tr ' ' '\n' || true)
else
  echo "$(date -Is) AVISO: no existe el CLI de OCI; el respaldo quedó solo en el servidor" >&2
  FALLOS=$((FALLOS + 1))
fi

find "$BACKUP_DIR" -maxdepth 1 -type f -name 'TLAPO-*.dump' -mtime +14 -delete
echo "$(date -Is) respaldo=$OUT bytes=$(stat -c%s "$OUT")"
exit "$FALLOS"
