#!/bin/bash
# Rebuilds a LOCAL PostgreSQL 16 replica of the schema from supabase/migrations + stubs (not a copy of live data).
# Usage: PGDIR=/tmp/pgdry PGPORT=5499 bash docs/db/replica/build.sh      (server must already run on that socket/port)
# STOP_BEFORE=<version> builds only the migrations older than that version, so a test that applies a migration itself
# (from docs/ux/proposals/final) still runs after that migration has been saved in supabase/migrations.
# Start a throwaway server first:  initdb -D $PGDIR/data -U postgres && pg_ctl -D $PGDIR/data -o "-p 5499 -k $PGDIR" start
# Known gaps vs live: see docs/db/MISSING_MIGRATIONS.md (auth/Vault are stubs; 2 migrations are not in the repo; TeacherApp migrations are skipped).
set -u
PGDIR=${PGDIR:-/tmp/pgdry}; PGPORT=${PGPORT:-5499}; STOP_BEFORE=${STOP_BEFORE:-}
HERE=$(cd "$(dirname "$0")" && pwd); MIG=$(cd "$HERE/../../../supabase/migrations" && pwd)
P="psql -q -v ON_ERROR_STOP=1 -h $PGDIR -p $PGPORT -U postgres"
$P -c "drop database if exists dry" -c "create database dry" || exit 1
$P -d dry -f "$HERE/stub.sql" 2>&1 | grep -i error
cd "$MIG"
for f in 2*.sql; do
  case "$f" in 20261119*) continue;; esac          # TeacherApp sync migrations need the teacherapp schema
  v=${f%%_*}
  if [ -n "$STOP_BEFORE" ] && [[ ! "$v" < "$STOP_BEFORE" ]]; then continue; fi
  if [ "$v" = "20260930000100" ]; then $P -d dry -f "$HERE/missing_ai_runs_SCHEMA_RESTORE_NOT_ORIGINAL.sql" || exit 1; fi
  out=$($P -d dry -f "$f" 2>&1 | grep -i "error" | head -3); [ -n "$out" ] && { echo "== $f"; echo "$out"; exit 2; }
done
echo BUILD-OK
