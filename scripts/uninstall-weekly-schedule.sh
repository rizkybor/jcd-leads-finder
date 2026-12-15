#!/usr/bin/env bash
set -euo pipefail
TARGET="$HOME/Library/LaunchAgents/com.jcd.leadsfinder.weekly.plist"

if [ -f "$TARGET" ]; then
  launchctl unload "$TARGET" 2>/dev/null || true
  rm "$TARGET"
  echo "Jadwal mingguan dibatalkan."
else
  echo "Tidak ada jadwal terpasang."
fi
