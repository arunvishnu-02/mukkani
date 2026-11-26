#!/usr/bin/env bash
# Run as root on the server. Makes the backup (and its email) run at 10:00 AM and 10:00 PM India time.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run as root"; exit 1; }
set_times() { # unit, minute
  local unit=$1 m=$2
  [ -f "/etc/systemd/system/$unit.timer" ] || return 0
  mkdir -p "/etc/systemd/system/$unit.timer.d"
  printf '[Timer]\nOnCalendar=\nOnCalendar=*-*-* 10:%s:00 Asia/Kolkata\nOnCalendar=*-*-* 22:%s:00 Asia/Kolkata\nPersistent=true\n' "$m" "$m" > "/etc/systemd/system/$unit.timer.d/times.conf"
  echo "set $unit: 10:$m AM and 10:$m PM"
}
set_times mukkani-backup 00          # makes the backup file
set_times mukkani-backup-resend 05   # emails it 5 minutes later
set_times mukkani-backup-mail 05
set_times mukkani-backup-telegram 05
systemctl daemon-reload
for u in mukkani-backup mukkani-backup-resend mukkani-backup-mail mukkani-backup-telegram; do
  [ -f "/etc/systemd/system/$u.timer" ] && systemctl restart "$u.timer"
done
echo; systemctl list-timers 'mukkani-backup*' --no-pager | cut -c1-110
