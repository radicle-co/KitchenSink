#!/usr/bin/env bash
#
# Android AE8 (S3a U5b): with the ringer on SILENT, the cooking alarm still plays, on the media stream.
#
# Run it beside the `cooking/cookingAlarm` flow on ONE emulator: it sets the ringer to silent, waits for an audio player
# of the app in the `started` state, and checks that player's attributes say USAGE_MEDIA (a notification or ringer
# stream would be muted by the ringer). A trap puts the ringer mode back, whatever happens.
#
# Usage: androidAlarmAudioCheck.sh <adb serial> <app id> [timeout seconds, default 420]
# Exit: 0 playing on the media stream; 1 not playing, or not on the media stream; 2 bad arguments.
set -euo pipefail

serial="${1:-}"
app_id="${2:-}"
timeout_s="${3:-420}"

if [[ -z "$serial" || -z "$app_id" ]]; then
    echo "usage: $0 <adb serial> <app id> [timeout seconds]" >&2
    exit 2
fi

adb_do() { adb -s "$serial" "$@"; }

# `cmd audio get-ringer-mode` prints "Ringer mode: NORMAL" (or VIBRATE, SILENT).
original="$(adb_do shell cmd audio get-ringer-mode | tr -d '\r' | sed 's/.*: *//')"
restore() { adb_do shell cmd audio set-ringer-mode "${original:-NORMAL}" >/dev/null 2>&1 || true; }
trap restore EXIT

adb_do shell cmd audio set-ringer-mode SILENT >/dev/null
echo "ringer was $original, now SILENT; waiting up to ${timeout_s}s for the alarm player"

deadline=$((SECONDS + timeout_s))
while ((SECONDS < deadline)); do
    # One player line per started player, with its attributes on the same record.
    started="$(adb_do shell dumpsys audio | tr -d '\r' | grep -E "AudioPlaybackConfiguration" | grep -E "state:started" | grep -F "$app_id" || true)"
    if [[ -n "$started" ]]; then
        echo "$started"
        if grep -q "USAGE_MEDIA" <<<"$started"; then
            echo "PASS: the alarm plays on the media stream with the ringer silent"
            exit 0
        fi
        echo "FAIL: a player of $app_id is started, but not on the media stream" >&2
        exit 1
    fi
    sleep 2
done

echo "FAIL: no started player for $app_id within ${timeout_s}s" >&2
exit 1
