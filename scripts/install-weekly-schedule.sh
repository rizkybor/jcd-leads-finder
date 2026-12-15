#!/usr/bin/env bash
# Menjadwalkan "npm run weekly" (cari leads + buat laporan) tiap Senin jam 08:00
# lewat launchd (bukan cron) — pola standar macOS untuk tugas terjadwal per-user.
#
# CATATAN JUJUR: ini hanya akan jalan kalau Mac Anda MENYALA dan TIDAK TIDUR pada
# jadwalnya. launchd tidak otomatis menjalankan jadwal yang terlewat saat Mac mati/tidur.
# Kalau butuh jaminan jalan 100% tiap minggu tanpa tergantung Mac menyala, pertimbangkan
# pindahkan tool ini ke server kecil yang selalu nyala (VPS murah) dan pakai cron di sana.

set -euo pipefail
cd "$(dirname "$0")/.."
PROJECT_DIR="$(pwd)"
PLIST_NAME="com.jcd.leadsfinder.weekly.plist"
TARGET="$HOME/Library/LaunchAgents/$PLIST_NAME"

NPM_PATH="$(command -v npm || true)"
if [ -z "$NPM_PATH" ]; then
  echo "npm tidak ditemukan di PATH. Install Node.js dulu sebelum menjadwalkan ini." >&2
  exit 1
fi

mkdir -p "$HOME/Library/LaunchAgents"
sed -e "s|__PROJECT_DIR__|$PROJECT_DIR|g" -e "s|__NPM_PATH__|$NPM_PATH|g" \
  scripts/com.jcd.leadsfinder.weekly.plist.template > "$TARGET"

launchctl unload "$TARGET" 2>/dev/null || true
launchctl load "$TARGET"

echo "Terjadwal. 'npm run weekly' akan jalan otomatis tiap Senin jam 08:00 (selama Mac menyala)."
echo "Log tiap run: $PROJECT_DIR/output/weekly-run.log"
echo ""
echo "Untuk membatalkan jadwal ini nanti: bash scripts/uninstall-weekly-schedule.sh"
