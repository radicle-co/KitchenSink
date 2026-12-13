#!/usr/bin/env bash
#
# Android AE8 (S3a U5b): the cooking alarm plays on the media stream, which the ringer mode cannot mute.
#
# Run it beside the `cooking/cookingAlarm` flow on ONE emulator: it tries to set the ringer to silent, waits for an audio player
# of the app in the `started` state, and checks that player's attributes say USAGE_MEDIA (a notification or ringer
# stream would be muted by the ringer). A trap puts the ringer mode back, whatever happens.
#
# Usage: androidAlarmAudioCheck.sh <adb serial> <app id> [timeout seconds, default 420] [file for the whole audio dump on a failure]
# Exit: 0 playing on the media stream; 1 not playing, or not on the media stream; 2 bad arguments; 3 the emulator is not
# reachable (an infrastructure fault, not an alarm fault).
set -euo pipefail

serial="${1:-}"
app_id="${2:-}"
timeout_s="${3:-420}"
dump_file="${4:-}"

if [[ -z "$serial" || -z "$app_id" ]]; then
    echo "usage: $0 <adb serial> <app id> [timeout seconds]" >&2
    exit 2
fi

adb_do() { adb -s "$serial" "$@"; }

if [[ "$(adb_do get-state 2>/dev/null | tr -d '\r')" != "device" ]]; then
    echo "FAIL: the emulator $serial is not reachable" >&2
    exit 3
fi

# The ringer mode as `dumpsys audio` prints it ("mode (internal) = NORMAL"); the `cmd audio get-ringer-mode` verb prints
# nothing on the emulator image the lanes use.
ringer_mode() { adb_do shell dumpsys audio | tr -d '\r' | sed -n 's/.*mode (internal) = //p' | head -1; }
original="$(ringer_mode)"
restore() { adb_do shell cmd audio set-ringer-mode "${original:-NORMAL}" >/dev/null 2>&1 || true; }
trap restore EXIT

adb_do shell cmd audio set-ringer-mode SILENT >/dev/null || true
# Android 14 images answer `cmd audio set-ringer-mode` with nothing and keep the mode, so silence is best effort. The
# proof does not rest on it: the ringer only mutes the ring and notification streams, so a started player whose
# attributes say USAGE_MEDIA is one the ringer cannot mute. A run that could not silence the ringer says so.
silenced=yes
if [[ "$(ringer_mode)" != "SILENT" ]]; then
    silenced=no
    echo "NOTE: the ringer did not go silent (it reads '$(ringer_mode)'); the check rests on the stream alone"
fi
echo "ringer was $original, silenced=$silenced; waiting up to ${timeout_s}s for the alarm player"

# A playback record names its owner by uid and pid ("u/pid:10169/811"), never by package, so resolve the app's uid.
uid="$(adb_do shell pm list packages -U "$app_id" | tr -d '\r' | sed -n "s/^package:$app_id uid://p" | head -1)"
if [[ -z "$uid" ]]; then
    echo "FAIL: $app_id is not installed on $serial" >&2
    exit 1
fi

# On a failure, the evidence a reader needs: the Android version (the audio dump's format moves between releases), the
# whole audio dump in a file when the caller gave one, and in the output every line that names the app's uid or one of
# its player ids. A started or stopped event names the player id and not the uid, so the ids are read off the uid lines.
diagnose() {
    local dump ids
    dump="$(adb_do shell dumpsys audio | tr -d '\r')"
    echo "DIAG: Android sdk $(adb_do shell getprop ro.build.version.sdk | tr -d '\r')"
    if [[ -n "$dump_file" ]]; then
        printf '%s\n' "$dump" >"$dump_file"
        echo "DIAG: the whole audio dump is in $dump_file"
    fi
    ids="$(grep -F "u/pid:$uid/" <<<"$dump" | grep -oE "piid:[0-9]+" | sort -u || true)"
    if [[ -n "$ids" ]]; then
        grep -E "u/pid:$uid/|$app_id|($(paste -sd'|' <<<"$ids"))([^0-9]|$)" <<<"$dump" | sed 's/^/DIAG: /' || true
    else
        grep -E "u/pid:$uid/|$app_id" <<<"$dump" | sed 's/^/DIAG: /' || true
    fi
}

deadline=$((SECONDS + timeout_s))
while ((SECONDS < deadline)); do
    # One player line per started player, with its attributes on the same record.
    started="$(adb_do shell dumpsys audio | tr -d '\r' | grep -E "AudioPlaybackConfiguration" | grep -E "state:started" | grep -F "u/pid:$uid/" || true)"
    if [[ -n "$started" ]]; then
        echo "$started"
        if grep -q "USAGE_MEDIA" <<<"$started"; then
            echo "PASS: the alarm plays on the media stream (ringer silenced: $silenced)"
            exit 0
        fi
        echo "FAIL: a player of $app_id is started, but not on the media stream" >&2
        diagnose
        exit 1
    fi
    sleep 2
done

echo "FAIL: no started player for $app_id within ${timeout_s}s" >&2
diagnose
exit 1
