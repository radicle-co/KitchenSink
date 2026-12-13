#!/usr/bin/env bash
#
# Android AE8 (S3a U5b): the cooking alarm plays on the media stream, which the ringer mode cannot mute.
#
# Run it ONCE, after the `cooking/cookingAlarm` flow has ended, on the flow's emulator. It reads the audio service's
# event history (`dumpsys audio`, "Events log: playback activity as reported through PlayerBase") and passes when a
# player of the app, created since the flow began, is on USAGE_MEDIA and has a `started` event. A notification or ringer
# stream would be muted by the ringer. Android never lets the ringer mode mute USAGE_MEDIA, so that usage is the proof.
# There is no ringer step: it could not set SILENT on the emulator image the lanes use, so it proved nothing.
#
# Why the history and not the live player list: the alarm plays for a moment (1.7 s on the captured sdk 36 run) before
# the flow taps Stop, and a poll can miss that window. The history keeps `started` after the player pauses.
#
# Three limits the history has, and the safe direction of each:
#   - It lives from device boot and the app keeps its uid across reinstalls, so a start from an EARLIER run would pass
#     this one. The `since` cutoff (the device clock read when the flow began) counts only events at or after it. The
#     clock has no year, so a flow that straddles 31 December fails, which is the safe direction.
#   - It is a capped ring buffer (about 100 events): a start that was pushed out fails, never passes.
#   - A player can change its usage after it is created (a `player piid:N new AudioAttributes` line), so the last usage
#     counts.
#
# Usage: androidAlarmAudioCheck.sh <adb serial> <app id> <since "MM-DD HH:MM:SS"> [file for the whole dump on a failure]
# Exit: 0 a media player of the app started; 1 none did; 2 bad arguments; 3 the emulator is not reachable (an
# infrastructure fault, not an alarm fault).
set -euo pipefail

serial="${1:-}"
app_id="${2:-}"
since="${3:-}"
keep_dump="${4:-}"

if [[ -z "$serial" || -z "$app_id" || -z "$since" ]]; then
    echo "usage: $0 <adb serial> <app id> <since 'MM-DD HH:MM:SS'> [file for the whole dump on a failure]" >&2
    exit 2
fi

adb_do() { adb -s "$serial" "$@"; }

if [[ "$(adb_do get-state 2>/dev/null | tr -d '\r')" != "device" ]]; then
    echo "FAIL: the emulator $serial is not reachable" >&2
    exit 3
fi

# A history line names its owner by uid and pid ("uid/pid:10192/4809"), never by package, so resolve the app's uid.
if ! packages="$(adb_do shell pm list packages -U "$app_id" | tr -d '\r')"; then
    echo "FAIL: could not list the packages of emulator $serial" >&2
    exit 3
fi
uid="$(sed -n "s/^package:$app_id uid://p" <<<"$packages" | head -1)"
if [[ -z "$uid" ]]; then
    echo "FAIL: $app_id is not installed on $serial" >&2
    exit 1
fi

if ! dump="$(adb_do shell dumpsys audio | tr -d '\r')"; then
    echo "FAIL: could not read the audio dump from $serial" >&2
    exit 3
fi

# One verdict word. A history line reads "MM-DD HH:MM:SS:mmm new player piid:N uid/pid:U/P ... usage=X" when a
# player is made, "... player piid:N new AudioAttributes ... usage=X" when its usage changes, and
# "... player piid:N event:started" when it starts.
verdict="$(awk -v uid="$uid" -v since="$since" '
    $1 ~ /^[0-9][0-9]-[0-9][0-9]$/ && $2 ~ /^[0-9][0-9]:[0-9][0-9]:[0-9][0-9]:[0-9]+$/ &&
        ($1 " " substr($2, 1, 8)) >= since {
        if ($3 == "new" && $4 == "player" && index($6, "uid/pid:" uid "/") == 1) {
            piid = $5
            created[piid] = 1
            for (i = 7; i <= NF; i++) if (index($i, "usage=") == 1) usage[piid] = substr($i, 7)
        } else if ($3 == "player" && $5 == "new" && ($4 in created)) {
            for (i = 6; i <= NF; i++) if (index($i, "usage=") == 1) usage[$4] = substr($i, 7)
        } else if ($3 == "player" && $5 == "event:started") {
            started[$4] = 1
        }
    }
    END {
        for (piid in created) {
            made++
            if (usage[piid] == "USAGE_MEDIA") {
                media++
                if (piid in started) passed++
            }
        }
        print (passed ? "pass" : (media ? "never_started" : (made ? "not_media" : "none")))
    }' <<<"$dump")"

diagnose() {
    echo "DIAG: Android sdk $(adb_do shell getprop ro.build.version.sdk 2>/dev/null | tr -d '\r' || echo unknown)"
    if [[ -n "$keep_dump" ]]; then
        mkdir -p "$(dirname "$keep_dump")"
        printf '%s\n' "$dump" >"$keep_dump"
        echo "DIAG: the whole audio dump is in $keep_dump"
    fi
}

case "$verdict" in
    pass)
        echo "PASS: the alarm player started on USAGE_MEDIA (the history, read once after the flow)"
        ;;
    never_started)
        echo "FAIL: a media player of $app_id was created but never started" >&2
        diagnose
        exit 1
        ;;
    not_media)
        echo "FAIL: a player of $app_id was created, but not on the media stream" >&2
        diagnose
        exit 1
        ;;
    *)
        echo "FAIL: no player of $app_id was created since $since" >&2
        diagnose
        exit 1
        ;;
esac
