#!/usr/bin/env bash
# One-time setup (run as root on the server). Sends each night's database backup to your Telegram chat,
# locked with a password so only you can open it. Run:  bash /opt/mukkani/app/scripts/install-telegram-backup.sh
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run as root"; exit 1; }

read -r -p "Telegram bot token (from BotFather): " TOKEN
read -r -p "Your Telegram chat id (a number): " CHAT
TOKEN=$(printf %s "$TOKEN" | tr -d '[:space:]')
CHAT=$(printf %s "$CHAT" | tr -d '[:space:]')
case "$TOKEN" in [0-9]*:*) ;; *) echo "That token does not look right. It looks like 123456789:ABC... with no spaces."; exit 1;; esac
case "$CHAT" in -*[0-9]|[0-9]*) ;; *) echo "The chat id must be a number."; exit 1;; esac
[ -n "$TOKEN" ] && [ -n "$CHAT" ] || { echo "Both are needed"; exit 1; }

umask 077
[ -s /opt/mukkani/backup.pass ] || head -c 24 /dev/urandom | base64 | tr -d '/+=\n' > /opt/mukkani/backup.pass
printf "TG_TOKEN='%s'\nTG_CHAT='%s'\n" "$TOKEN" "$CHAT" > /opt/mukkani/telegram.env
chmod 600 /opt/mukkani/telegram.env /opt/mukkani/backup.pass

cat > /opt/mukkani/send-backup.sh <<'S'
#!/usr/bin/env bash
set -euo pipefail
. /opt/mukkani/telegram.env
DIR=/var/backups/mukkani-db
FILE=$(ls -t "$DIR"/* 2>/dev/null | head -1 || true)
api="https://api.telegram.org/bot${TG_TOKEN}"
if [ -z "$FILE" ]; then curl -s -m 30 "$api/sendMessage" -d chat_id="$TG_CHAT" -d text="Mukkani backup: NO backup file found on the server today." >/dev/null; exit 1; fi
OUT=/tmp/mukkani-$(basename "$FILE").enc
trap 'rm -f "$OUT"' EXIT
openssl enc -aes-256-cbc -pbkdf2 -salt -pass file:/opt/mukkani/backup.pass -in "$FILE" -out "$OUT"
SIZE=$(stat -c %s "$OUT")
if [ "$SIZE" -gt 49000000 ]; then
  curl -s -m 30 "$api/sendMessage" -d chat_id="$TG_CHAT" -d text="Mukkani backup is too big for Telegram ($SIZE bytes). It is saved on the server." >/dev/null; exit 1
fi
curl -s -m 300 -F chat_id="$TG_CHAT" -F document=@"$OUT" -F caption="Mukkani backup $(date +%F) (locked). Open: openssl enc -d -aes-256-cbc -pbkdf2 -pass pass:YOURPASSWORD -in FILE.enc -out backup" "$api/sendDocument" | grep -q '"ok":true' || { echo "Telegram send failed"; exit 1; }
echo "sent $(basename "$FILE")"
S
chmod 700 /opt/mukkani/send-backup.sh

cat > /etc/systemd/system/mukkani-backup-telegram.service <<'S'
[Unit]
Description=Send the Mukkani backup to Telegram
[Service]
Type=oneshot
ExecStart=/opt/mukkani/send-backup.sh
S
cat > /etc/systemd/system/mukkani-backup-telegram.timer <<'S'
[Unit]
Description=Send the Mukkani backup to Telegram every night
[Timer]
OnCalendar=*-*-* 21:00:00 UTC
Persistent=true
[Install]
WantedBy=timers.target
S
systemctl daemon-reload
systemctl enable --now mukkani-backup-telegram.timer >/dev/null
echo "Sending a test backup now..."
/opt/mukkani/send-backup.sh && echo "Done. Check Telegram."
echo
echo "SAVE THIS PASSWORD somewhere safe (not in Telegram). It opens the backups:"
cat /opt/mukkani/backup.pass; echo
