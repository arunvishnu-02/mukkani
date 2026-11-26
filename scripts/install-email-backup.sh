#!/usr/bin/env bash
# One-time setup (run as root on the server). Emails each night's database backup to you,
# locked with a password so only you can open it. Run:  bash /opt/mukkani/app/scripts/install-email-backup.sh
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run as root"; exit 1; }
clean() { printf %s "$1" | tr -d '[:space:]'; }

echo "Which email sends the backup? (Gmail or Outlook, with an APP PASSWORD, not your normal password)"
read -r -p "Sender email address: " FROM; FROM=$(clean "$FROM")
read -r -s -p "App password (hidden): " APPPASS; echo; APPPASS=$(clean "$APPPASS")
read -r -p "Send the backup to which email? [same as sender]: " TO; TO=$(clean "${TO:-$FROM}")
case "$FROM" in *@gmail.com|*@googlemail.com) HOST=smtp.gmail.com;; *@outlook.com|*@hotmail.com|*@live.com) HOST=smtp-mail.outlook.com;; *) read -r -p "SMTP server (for example smtp.yourmail.com): " HOST; HOST=$(clean "$HOST");; esac
case "$FROM$TO" in *@*@*) ;; *) echo "That does not look like an email address"; exit 1;; esac
[ -n "$APPPASS" ] || { echo "App password is needed"; exit 1; }

umask 077
[ -s /opt/mukkani/backup.pass ] || head -c 24 /dev/urandom | base64 | tr -d '/+=\n' > /opt/mukkani/backup.pass
printf "MAIL_FROM='%s'\nMAIL_TO='%s'\nMAIL_HOST='%s'\nMAIL_PASS='%s'\n" "$FROM" "$TO" "$HOST" "$APPPASS" > /opt/mukkani/mail.env
chmod 600 /opt/mukkani/mail.env /opt/mukkani/backup.pass

cat > /opt/mukkani/send-backup-mail.sh <<'S'
#!/usr/bin/env bash
set -euo pipefail
. /opt/mukkani/mail.env
DIR=/var/backups/mukkani-db
FILE=$(ls -t "$DIR"/* 2>/dev/null | head -1 || true)
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
send() { curl -sS -m 300 --ssl-reqd --url "smtp://$MAIL_HOST:587" --user "$MAIL_FROM:$MAIL_PASS" --mail-from "$MAIL_FROM" --mail-rcpt "$MAIL_TO" -T "$1"; }
if [ -z "$FILE" ]; then
  printf 'From: Mukkani <%s>\nTo: <%s>\nSubject: Mukkani backup: NO backup file found today\n\nNo backup file was found on the server.\n' "$MAIL_FROM" "$MAIL_TO" > "$W/m"; send "$W/m"; exit 1
fi
NAME=$(basename "$FILE").enc
openssl enc -aes-256-cbc -pbkdf2 -salt -pass file:/opt/mukkani/backup.pass -in "$FILE" -out "$W/$NAME"
SIZE=$(stat -c %s "$W/$NAME")
B=mukkani$RANDOM$RANDOM
if [ "$SIZE" -gt 18000000 ]; then
  printf 'From: Mukkani <%s>\nTo: <%s>\nSubject: Mukkani backup too big to email\n\nThe backup is %s bytes. It is saved on the server.\n' "$MAIL_FROM" "$MAIL_TO" "$SIZE" > "$W/m"; send "$W/m"; exit 1
fi
{
  printf 'From: Mukkani <%s>\nTo: <%s>\nSubject: Mukkani backup %s (locked)\nMIME-Version: 1.0\nContent-Type: multipart/mixed; boundary="%s"\n\n' "$MAIL_FROM" "$MAIL_TO" "$(date +%F)" "$B"
  printf -- '--%s\nContent-Type: text/plain; charset=utf-8\n\nMukkani database backup, locked with your backup password.\nOpen it: openssl enc -d -aes-256-cbc -pbkdf2 -in %s -out backup\n\n' "$B" "$NAME"
  printf -- '--%s\nContent-Type: application/octet-stream; name="%s"\nContent-Transfer-Encoding: base64\nContent-Disposition: attachment; filename="%s"\n\n' "$B" "$NAME" "$NAME"
  base64 "$W/$NAME"
  printf -- '\n--%s--\n' "$B"
} > "$W/m"
send "$W/m"
echo "emailed $(basename "$FILE")"
S
chmod 700 /opt/mukkani/send-backup-mail.sh

cat > /etc/systemd/system/mukkani-backup-mail.service <<'S'
[Unit]
Description=Email the Mukkani backup
[Service]
Type=oneshot
ExecStart=/opt/mukkani/send-backup-mail.sh
S
cat > /etc/systemd/system/mukkani-backup-mail.timer <<'S'
[Unit]
Description=Email the Mukkani backup every night
[Timer]
OnCalendar=*-*-* 21:00:00 UTC
Persistent=true
[Install]
WantedBy=timers.target
S
systemctl daemon-reload
systemctl enable --now mukkani-backup-mail.timer >/dev/null
echo "Sending a test backup now..."
if /opt/mukkani/send-backup-mail.sh; then echo "Done. Check your email (also the Spam folder)."; else echo "EMAIL FAILED. Check the sender, app password and server name."; fi
echo
echo "SAVE THIS PASSWORD somewhere safe (not in email). It opens the backups:"
cat /opt/mukkani/backup.pass; echo
