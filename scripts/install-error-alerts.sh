#!/usr/bin/env bash
# One-time setup (run as root, after install-resend-backup.sh). Emails you when the app has a new error or stops answering.
# Only reads the database. Run:  bash /opt/mukkani/app/scripts/install-error-alerts.sh
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run as root"; exit 1; }
[ -s /opt/mukkani/resend.env ] || { echo "First run: bash /opt/mukkani/app/scripts/install-resend-backup.sh"; exit 1; }
mkdir -p /var/lib/mukkani-alerts
cat > /opt/mukkani/error-alerts.sh <<'S'
#!/usr/bin/env bash
set -uo pipefail
. /opt/mukkani/resend.env
D=/var/lib/mukkani-alerts
URL=$(sed -n 's/^DATABASE_URL=//p' /opt/mukkani/.env | tr -d "\"'" | sed 's/?.*//')
send() { # subject, text
  python3 -c 'import json,sys;print(json.dumps({"from":"Mukkani <%s>"%sys.argv[1],"to":[sys.argv[2]],"subject":sys.argv[3],"text":sys.argv[4]}))' "$MAIL_FROM" "$MAIL_TO" "$1" "$2" |
    curl -sS -m 60 -f -o /dev/null https://api.resend.com/emails -H "Authorization: Bearer $RESEND_KEY" -H 'Content-Type: application/json' --data-binary @-
}
if [ "${1:-}" = test ]; then send "Mukkani alerts are on" "This is a test. You will get an email when the app has an error or stops answering."; exit $?; fi
# 1. App not answering (twice in a row): one email, and one more when it is back.
if curl -sf -m 15 https://mukkani.cloud/api/health >/dev/null; then
  [ -f $D/down-told ] && send "Mukkani is working again" "The app answers again." && rm -f $D/down-told
  rm -f $D/fails
else
  n=$(( $(cat $D/fails 2>/dev/null || echo 0) + 1 )); echo $n > $D/fails
  if [ $n -ge 2 ] && [ ! -f $D/down-told ]; then send "Mukkani is NOT working" "https://mukkani.cloud did not answer twice. Check the server in hPanel." && touch $D/down-told; fi
fi
# 2. New app errors written in Team notices.
since=$(cat $D/since 2>/dev/null || date -u '+%F %T')
rows=$(psql "$URL" -qAt -F ' | ' -c "select \"createdAt\", text from \"AdminNotice\" where \"byRole\"='SYSTEM' and text like 'App error%' and \"createdAt\" > '$since' order by 1 limit 20") || exit 0
if [ -n "$rows" ]; then
  send "Mukkani: new app error" "$rows
Open the app > Team notices for details. (Times are UTC.)" && echo "$rows" | tail -1 | cut -d'|' -f1 | sed 's/ *$//' > $D/since
else
  echo "$since" > $D/since
fi
S
chmod 700 /opt/mukkani/error-alerts.sh
printf '[Unit]\nDescription=Mukkani error alerts by email\n[Service]\nType=oneshot\nExecStart=/opt/mukkani/error-alerts.sh\n' > /etc/systemd/system/mukkani-alert-mail.service
printf '[Unit]\nDescription=Check for Mukkani errors every 5 minutes\n[Timer]\nOnBootSec=3min\nOnUnitActiveSec=5min\n[Install]\nWantedBy=timers.target\n' > /etc/systemd/system/mukkani-alert-mail.timer
systemctl daemon-reload
systemctl enable --now mukkani-alert-mail.timer >/dev/null
if /opt/mukkani/error-alerts.sh test; then echo "Done. A test email was sent."; else echo "TEST EMAIL FAILED. Check the Resend key."; fi
