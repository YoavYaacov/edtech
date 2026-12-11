#!/usr/bin/env bash
# גיבוי ידני מלא ומוצפן של מסד Supabase (הבנתי + TeacherApp — אותו מסד). רץ על המחשב שלך. לא מכיל סודות.
# שימוש:  SOURCE_DB_URL='postgresql://…session-pooler…' AGE_RECIPIENT_FILE=~/keys/backup-recipient.txt \
#          LABEL=pre-M13 OUT_DIR=~/backups ./manual_backup.sh
# אופציונלי (קבצי Storage): STORAGE_S3_ENDPOINT, STORAGE_S3_REGION, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY
# דורש: pg_dump/psql מגרסה >= גרסת השרת (17), age, tar, sha256sum; (aws cli רק ל-Storage)
set -euo pipefail
umask 077
: "${SOURCE_DB_URL:?SOURCE_DB_URL missing}"; : "${AGE_RECIPIENT_FILE:?AGE_RECIPIENT_FILE missing}"
LABEL="${LABEL:-manual}"; OUT_DIR="${OUT_DIR:-$HOME/backups}"; PGBIN="${PGBIN:-}"
pg() { "${PGBIN:+$PGBIN/}$1" "${@:2}"; }
TS="$(date -u +%Y%m%dT%H%M%SZ)"; NAME="hevanti_${LABEL}_${TS}"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT     # תיקייה זמנית לא מוצפנת; נמחקת תמיד
mkdir -p "$OUT_DIR" "$WORK/$NAME"; D="$WORK/$NAME"

# 1. בדיקת גרסאות: pg_dump ישן משרת חדש = גיבוי לא שמיש
SRV=$(pg psql "$SOURCE_DB_URL" -Atc "show server_version_num" | cut -c1-2)
CLI=$(pg pg_dump --version | sed -E 's/[^0-9]*([0-9]+).*/\1/')
[ "$CLI" -ge "$SRV" ] || { echo "pg_dump $CLI is older than server $SRV — aborting" >&2; exit 2; }

# 2. dump מלא (נתונים + סכמה + פונקציות + טריגרים + RLS + הרשאות). בלי --no-privileges / --no-owner בכוונה.
SCHEMAS=(-n public -n private -n auth -n storage)
pg pg_dump "$SOURCE_DB_URL" -Fc "${SCHEMAS[@]}" -f "$D/full.dump"
# 3. סכמה/הרשאות/מדיניות בטקסט (לקריאה ולהשוואה לפני/אחרי מיגרציה)
pg pg_dump "$SOURCE_DB_URL" --schema-only "${SCHEMAS[@]}" -f "$D/schema_grants_policies.sql"
# 4. מניפסט: ספירות שורות לכל טבלה (לבדיקת שחזור) + גרסאות + רשימת סכמות שלא נכללו
pg psql "$SOURCE_DB_URL" -At -F $'\t' -c "
  select table_schema||'.'||table_name,
         (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text
  from information_schema.tables where table_type='BASE TABLE' and table_schema in ('public','private','auth','storage') order by 1" > "$D/rowcounts.tsv"
{ echo "created_utc=$TS"; echo "label=$LABEL"; echo "server_version=$(pg psql "$SOURCE_DB_URL" -Atc 'show server_version')"
  echo "pg_dump=$(pg pg_dump --version)"; echo "schemas=public,private,auth,storage"
  echo "policies=$(pg psql "$SOURCE_DB_URL" -Atc "select count(*) from pg_policies")"; echo "functions=$(pg psql "$SOURCE_DB_URL" -Atc "select count(*) from pg_proc where pronamespace in ('public'::regnamespace,'private'::regnamespace)")"; echo "NOT_INCLUDED=vault values; edge function secrets; auth settings; storage file bytes unless storage/ present; dashboard settings"; } > "$D/MANIFEST.txt"
# 5. קבצי Storage (אם הוגדר)
if [ -n "${STORAGE_S3_ENDPOINT:-}" ]; then
  mkdir -p "$D/storage"
  for b in $(aws s3 ls --endpoint-url "$STORAGE_S3_ENDPOINT" --region "${STORAGE_S3_REGION:-eu-central-1}" | awk '{print $3}'); do
    aws s3 sync --endpoint-url "$STORAGE_S3_ENDPOINT" --region "${STORAGE_S3_REGION:-eu-central-1}" --only-show-errors "s3://$b" "$D/storage/$b"
  done
  echo "storage_files=$(find "$D/storage" -type f | wc -l)" >> "$D/MANIFEST.txt"
else
  echo "storage_files=NOT_BACKED_UP (STORAGE_S3_* not set)" >> "$D/MANIFEST.txt"
fi
( cd "$D" && sha256sum $(find . -type f | sort) > SHA256SUMS )
# 6. הצפנה (age, מפתח ציבורי) — רק הקובץ המוצפן יוצא מהתיקייה הזמנית
tar -C "$WORK" -cf - "$NAME" | age -R "$AGE_RECIPIENT_FILE" -o "$OUT_DIR/$NAME.tar.age"
( cd "$OUT_DIR" && sha256sum "$NAME.tar.age" > "$NAME.tar.age.sha256" )
echo "OK: $OUT_DIR/$NAME.tar.age  ($(du -h "$OUT_DIR/$NAME.tar.age" | cut -f1))"
echo "Next: copy it OUTSIDE Supabase (private Drive / external disk). Never commit it to git."
