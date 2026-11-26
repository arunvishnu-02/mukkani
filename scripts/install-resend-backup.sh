#!/usr/bin/env bash
# One-time setup (run as root on the server). Emails each night's database backup to you through Resend,
# locked with a password so only you can open it. Run:  bash /opt/mukkani/app/scripts/install-resend-backup.sh
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run as root"; exit 1; }
clean() { printf %s "$1" | tr -d '[:space:]'; }

read -r -s -p "Resend API key (hidden, starts with re_): " KEY; echo; KEY=$(clean "$KEY")
read -r -p "Send the backup to which email (the email you signed up to Resend with): " TO; TO=$(clean "$TO")
read -r -p "Sender address [Enter = onboarding@resend.dev]: " FROM; FROM=$(clean "${FROM:-onboarding@resend.dev}")
case "$KEY" in re_*) ;; *) echo "That does not look like a Resend key (it starts with re_)"; exit 1;; esac
case "$TO" in *@*.*) ;; *) echo "That does not look like an email address"; exit 1;; esac

umask 077
[ -s /opt/mukkani/backup.pass ] || head -c 24 /dev/urandom | base64 | tr -d '/+=\n' > /opt/mukkani/backup.pass
printf "RESEND_KEY='%s'\nMAIL_TO='%s'\nMAIL_FROM='%s'\n" "$KEY" "$TO" "$FROM" > /opt/mukkani/resend.env
chmod 600 /opt/mukkani/resend.env /opt/mukkani/backup.pass

cat > /opt/mukkani/send-backup-resend.sh <<'S'
#!/usr/bin/env bash
set -euo pipefail
. /opt/mukkani/resend.env
DIR=/var/backups/mukkani-db
FILE=$(ls -t "$DIR"/* 2>/dev/null | head -1 || true)
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
post() { curl -sS -m 300 -o "$W/out" -w '%{http_code}' https://api.resend.com/emails -H "Authorization: Bearer $RESEND_KEY" -H 'Content-Type: application/json' --data-binary @"$1"; }
note() { python3 -c 'import json,sys;print(json.dumps({"from":"Mukkani <"+sys.argv[1]+">","to":[sys.argv[2]],"subject":sys.argv[3],"text":sys.argv[4]}))' "$MAIL_FROM" "$MAIL_TO" "$1" "$2" > "$W/j"; post "$W/j" >/dev/null || true; }
if [ -z "$FILE" ]; then note "Mukkani backup: NO backup file found today" "No backup file was found on the server."; exit 1; fi
NAME=$(basename "$FILE").enc
openssl enc -aes-256-cbc -pbkdf2 -salt -pass file:/opt/mukkani/backup.pass -in "$FILE" -out "$W/$NAME"
SIZE=$(stat -c %s "$W/$NAME")
if [ "$SIZE" -gt 25000000 ]; then note "Mukkani backup too big to email" "The backup is $SIZE bytes. It is saved on the server."; exit 1; fi
python3 - "$W/$NAME" "$NAME" "$MAIL_FROM" "$MAIL_TO" > "$W/j" <<'P'
import base64, json, sys, datetime
path, name, frm, to = sys.argv[1:5]
data = base64.b64encode(open(path, 'rb').read()).decode()
print(json.dumps({"from": "Mukkani <%s>" % frm, "to": [to], "subject": "Mukkani backup %s (locked)" % datetime.date.today(),
  "text": "Mukkani database backup, locked with your backup password.\nOpen it: openssl enc -d -aes-256-cbc -pbkdf2 -in %s -out backup" % name,
  "attachments": [{"filename": name, "content": data}]}))
P
CODE=$(post "$W/j")
if [ "$CODE" != 200 ]; then echo "Resend said $CODE: $(cat "$W/out")"; exit 1; fi
echo "emailed $(basename "$FILE")"
S
chmod 700 /opt/mukkani/send-backup-resend.sh

cat > /etc/systemd/system/mukkani-backup-resend.service <<'S'
[Unit]
Description=Email the Mukkani backup (Resend)
[Service]
Type=oneshot
ExecStart=/opt/mukkani/send-backup-resend.sh
S
cat > /etc/systemd/system/mukkani-backup-resend.timer <<'S'
[Unit]
Description=Email the Mukkani backup every night (Resend)
[Timer]
OnCalendar=*-*-* 21:00:00 UTC
Persistent=true
[Install]
WantedBy=timers.target
S
systemctl daemon-reload
systemctl enable --now mukkani-backup-resend.timer >/dev/null
echo "Sending a test backup now..."
if /opt/mukkani/send-backup-resend.sh; then echo "Done. Check your email (also Spam)."; else echo "EMAIL FAILED. See the message above."; fi
echo
echo "SAVE THIS PASSWORD somewhere safe (not in email). It opens the backups:"
cat /opt/mukkani/backup.pass; echo
