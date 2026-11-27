#!/usr/bin/env bash
# Proves a backup can be restored. Run as root on the server:  bash /opt/mukkani/app/scripts/test-restore.sh
# It NEVER writes to the live database. It makes a new throwaway database, restores into it, counts the rows,
# and removes only that throwaway database.
set -euo pipefail
APP=${APP:-/opt/mukkani/app}
ENVFILE=${ENVFILE:-/opt/mukkani/.env}
DIR=${DIR:-/var/backups/mukkani-db}
AS=${AS-runuser -u postgres --}   # how to run database admin commands
HOSTPORT=${HOSTPORT:-127.0.0.1:5432}
LIVE=$(sed -n 's/^DATABASE_URL=//p' "$ENVFILE" | tr -d "\"'" | sed 's/?.*//; s#.*/##')
FILE=${1:-$(ls -t "$DIR"/* | head -1)}
T="restoretest_$(date +%s)"
R="restoretest_role_$$"
[ -n "$LIVE" ] && [ "$T" != "$LIVE" ] || { echo "Cannot work out the live database name; stopping."; exit 1; }
echo "Backup file : $FILE"
echo "Live database (only read): $LIVE"
echo "Throwaway database: $T"
cleanup() {
  $AS dropdb --if-exists "$T" >/dev/null 2>&1 || true
  $AS psql -qd postgres -c "drop role if exists $R" >/dev/null 2>&1 || true
}
trap cleanup EXIT
$AS createdb "$T"
q() { $AS psql -v ON_ERROR_STOP=1 -qAtd "$1" -c "$2"; }
case "$FILE" in
  *.json.gz)
    PW=$(head -c 18 /dev/urandom | od -An -tx1 | tr -d ' \n')
    q postgres "create role $R login superuser password '$PW'"   # removed again at the end
    URL="postgresql://$R:$PW@$HOSTPORT/$T"
    (cd "$APP" && DATABASE_URL="$URL" npx prisma migrate deploy >/dev/null)
    (cd "$APP" && node scripts/restore-backup.mjs "$FILE" "$URL" --yes >/dev/null)
    ;;
  *.gz)  gzip -dc "$FILE" | $AS psql -q -v ON_ERROR_STOP=1 -d "$T" >/dev/null ;;
  *)
    if pg_restore -l "$FILE" >/dev/null 2>&1; then $AS pg_restore --no-owner --exit-on-error -d "$T" < "$FILE"
    else $AS psql -q -v ON_ERROR_STOP=1 -d "$T" < "$FILE" >/dev/null; fi ;;
esac
echo
printf '%-22s %10s %10s\n' Table "In backup" "Live now"
total=0
for t in $(q "$T" "select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' and table_name<>'_prisma_migrations' order by 1"); do
  a=$(q "$T" "select count(*) from \"$t\""); b=$(q "$LIVE" "select count(*) from \"$t\"" 2>/dev/null || echo "-")
  total=$((total + a)); printf '%-22s %10s %10s\n' "$t" "$a" "$b"
done
echo
if [ "$total" -gt 0 ]; then echo "RESTORE TEST PASSED: $total rows came back. (Live can be a little higher: work done after the backup.)"
else echo "RESTORE TEST FAILED: no rows came back."; exit 1; fi
