#!/usr/bin/env bash
# בדיקת שחזור בסביבה מקומית ומבודדת. **לעולם לא מול המסד החי**: הסקריפט מסרב אם יעד השחזור אינו מקומי.
# שימוש: BACKUP_FILE=…tar.age AGE_IDENTITY_FILE=~/keys/backup-identity.txt \
#        SCRATCH_PGHOST=localhost SCRATCH_PGPORT=5432 SCRATCH_PGUSER=postgres ./restore_test.sh   # (סיסמה: PGPASSWORD)
set -euo pipefail
umask 077
: "${BACKUP_FILE:?}"; : "${AGE_IDENTITY_FILE:?}"; SCRATCH_PGHOST="${SCRATCH_PGHOST:?}"; SCRATCH_PGPORT="${SCRATCH_PGPORT:-5432}"; SCRATCH_PGUSER="${SCRATCH_PGUSER:-postgres}"; PGBIN="${PGBIN:-}"
pg() { "${PGBIN:+$PGBIN/}$1" "${@:2}"; }
export PGHOST="$SCRATCH_PGHOST" PGPORT="$SCRATCH_PGPORT" PGUSER="$SCRATCH_PGUSER"
case "$SCRATCH_PGHOST" in *supabase*|*pooler*|*amazonaws*) echo "REFUSING: target looks like Supabase" >&2; exit 3;; esac
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
( cd "$(dirname "$BACKUP_FILE")" && sha256sum -c "$(basename "$BACKUP_FILE").sha256" ) 2>/dev/null || echo "WARN: no .sha256 next to the backup (skipped)"
age -d -i "$AGE_IDENTITY_FILE" "$BACKUP_FILE" | tar -C "$WORK" -xf -
D="$(echo "$WORK"/hevanti_*)"
( cd "$D" && sha256sum -c SHA256SUMS --quiet )
DB="restore_test_$(date +%s)"
pg psql -d postgres -qc "create database $DB"
# תפקידי Supabase שה-dump מתייחס אליהם (אם חסרים בשרת המקומי; בשרת מקומי רגיל בלבד)
pg psql -d postgres -q <<'SQL'
do $$ declare r text; begin
  foreach r in array array['anon','authenticated','service_role','authenticator','supabase_auth_admin','supabase_storage_admin','dashboard_user','supabase_admin'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I nologin', r); end if;
  end loop; end $$;
SQL
TARGET="$DB"
pg psql -d "$TARGET" -q -c 'create schema if not exists extensions; create extension if not exists pgcrypto with schema extensions; create extension if not exists "uuid-ossp" with schema extensions;' || true
pg psql -d "$TARGET" -qc 'drop schema if exists public cascade'   # מסד חדש נוצר עם סכמת public ריקה; ה-dump יוצר אותה מחדש
# שגיאות שחזור נאספות ומוצגות (ללא הסתרה); רכיבי Supabase מנוהלים עלולים לדרוש התאמה — ראו README
pg pg_restore --no-owner -d "$TARGET" "$D/full.dump" 2> "$WORK/restore.err" || true
echo "pg_restore messages: $(grep -c . "$WORK/restore.err") lines (first 10 shown)"; head -10 "$WORK/restore.err" || true
# השוואת ספירות שורות מול המניפסט
pg psql -d "$TARGET" -At -F $'\t' -c "
  select table_schema||'.'||table_name,
         (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text
  from information_schema.tables where table_type='BASE TABLE' and table_schema in ('public','private','auth','storage') order by 1" > "$WORK/restored.tsv"
if diff -q "$D/rowcounts.tsv" "$WORK/restored.tsv" >/dev/null; then echo "ROW COUNTS: MATCH ($(wc -l < "$D/rowcounts.tsv") tables)"; RC=0
else echo "ROW COUNTS: MISMATCH"; diff "$D/rowcounts.tsv" "$WORK/restored.tsv" | head -20; RC=1; fi
GOT="policies=$(pg psql -d "$TARGET" -Atc "select count(*) from pg_policies") functions=$(pg psql -d "$TARGET" -Atc "select count(*) from pg_proc where pronamespace in ('public'::regnamespace,'private'::regnamespace)")"
WANT="$(grep -E '^(policies|functions)=' "$D/MANIFEST.txt" | tr '\n' ' ' | sed 's/ $//')"
[ "$GOT" = "$WANT" ] && echo "STRUCTURE: MATCH ($GOT)" || { echo "STRUCTURE: MISMATCH got[$GOT] want[$WANT]"; RC=1; }
echo "Scratch DB left for inspection: $DB   (drop with: psql -d postgres -c 'drop database $DB')"
exit $RC
