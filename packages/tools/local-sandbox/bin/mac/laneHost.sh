#!/usr/bin/env bash
# Runs ON the Mac. Owns the lane Simulators, which are named `ks-maestro-lane-<k>` (iPhone), `ks-maestro-ipad-<k>` (iPad)
# or `ks-maestro-se-<k>` (iPhone SE) and nothing else is touched. A class is `iphone` (the default), `ipad` or `iphone-se`;
# a run uses one class for every lane.
#   laneHost.sh ensure <k> [class]         print the UDID of lane k's Simulator, creating it when none carries the name
#   laneHost.sh udid <k> [class]           print lane k's Simulator UDID, or nothing when it does not exist (creates nothing)
#   laneHost.sh check-type <udid> <class>  print the device type the Simulator reports; die when it is not the class's
#   laneHost.sh delete-class iphone-se     delete the Simulators of that class; refuses the shared iPhone and iPad ones
#   laneHost.sh boot <udid>     boot and wait until it is usable
#   laneHost.sh erase <udid>    shut down and erase (a clean app state for the next run)
#   laneHost.sh install <udid> <dir>   install the one .app bundle inside <dir>
#   laneHost.sh facts           cpu count, memory bytes, load average and the kernel's free percentage, for the lane planner
#   laneHost.sh cleanup         delete every lane Simulator of every class
# KS_SIM_DEVICE_TYPE (iPhone), KS_SIM_IPAD_DEVICE_TYPE (iPad) and KS_SIM_RUNTIME choose what `ensure` creates.
set -euo pipefail

IPHONE_DEVICE_TYPE="${KS_SIM_DEVICE_TYPE:-com.apple.CoreSimulator.SimDeviceType.iPhone-17}"
# 820 pt wide (iPad Air 11-inch, M3), as `xcrun simctl list devicetypes` prints it on the Mac.
IPAD_DEVICE_TYPE="${KS_SIM_IPAD_DEVICE_TYPE:-com.apple.CoreSimulator.SimDeviceType.iPad-Air-11-inch-M3}"
SE_DEVICE_TYPE='com.apple.CoreSimulator.SimDeviceType.iPhone-SE-3rd-generation'
RUNTIME="${KS_SIM_RUNTIME:-com.apple.CoreSimulator.SimRuntime.iOS-26-5}"

die() {
    echo "laneHost: $*" >&2
    exit 1
}

# class_of <class>   sets NAME_PREFIX and DEVICE_TYPE for a class; any other word dies (it reaches a Simulator name)
class_of() {
    case "$1" in
        iphone)
            NAME_PREFIX='ks-maestro-lane-'
            DEVICE_TYPE="$IPHONE_DEVICE_TYPE"
            ;;
        ipad)
            NAME_PREFIX='ks-maestro-ipad-'
            DEVICE_TYPE="$IPAD_DEVICE_TYPE"
            ;;
        iphone-se)
            NAME_PREFIX='ks-maestro-se-'
            DEVICE_TYPE="$SE_DEVICE_TYPE"
            ;;
        *) die "device class must be iphone, ipad or iphone-se, got '$1'" ;;
    esac
}

# udid_by_name <name>   prints the UDID, or nothing
udid_by_name() {
    xcrun simctl list -j devices | jq -r --arg n "$1" '[.devices[][] | select(.name == $n) | .udid] | first // empty'
}

# record_by_name <name>   prints "<udid><TAB><device type>" of the FIRST Simulator with that name, or nothing; the type is
# empty when the listing states none. One record, so the udid and the type are never taken from two Simulators.
record_by_name() {
    xcrun simctl list -j devices | jq -r --arg n "$1" '[.devices[][] | select(.name == $n) | [.udid, (.deviceTypeIdentifier // "")] | @tsv] | first // empty'
}

# delete_named <name regex>   shut down and delete every Simulator whose name matches
delete_named() {
    xcrun simctl list -j devices |
        jq -r --arg re "$1" '.devices[][] | select(.name | test($re)) | .udid' |
        while read -r udid; do
            xcrun simctl shutdown "$udid" || true
            xcrun simctl delete "$udid"
        done
}

case "${1:-}" in
    ensure)
        [[ "${2:-}" =~ ^[1-9][0-9]*$ ]] || die "ensure needs a positive lane number, got '${2:-}'"
        class_of "${3-iphone}"
        name="${NAME_PREFIX}$2"
        # A Simulator kept from a run with another device type is replaced, never reused under the new name's promise.
        # A listing that states no type (nothing to compare) keeps the Simulator.
        # Its own assignment, so a failed listing stops the script (set -e); inside the here-string it would be swallowed.
        record="$(record_by_name "$name")"
        IFS=$'\t' read -r udid have_type <<<"$record"
        if [ -n "$udid" ] && [ -n "$have_type" ] && [ "$have_type" != "$DEVICE_TYPE" ]; then
            xcrun simctl shutdown "$udid" || true
            xcrun simctl delete "$udid"
            udid=''
        fi
        [ -n "$udid" ] || udid="$(xcrun simctl create "$name" "$DEVICE_TYPE" "$RUNTIME")"
        echo "$udid"
        ;;
    udid)
        [[ "${2:-}" =~ ^[1-9][0-9]*$ ]] || die "udid needs a positive lane number, got '${2:-}'"
        class_of "${3-iphone}"
        udid_by_name "${NAME_PREFIX}$2"
        ;;
    boot)
        xcrun simctl boot "${2:?udid}" || true # already booted is fine
        xcrun simctl bootstatus "$2" -b
        ;;
    erase)
        xcrun simctl shutdown "${2:?udid}" || true
        xcrun simctl erase "$2"
        ;;
    install)
        app="$(find "${3:?dir}" -maxdepth 1 -name '*.app' -type d | head -2)"
        [ -n "$app" ] && [ "$(printf '%s\n' "$app" | wc -l)" -eq 1 ] || die "expected exactly one .app in $3, found: ${app:-none}"
        xcrun simctl install "${2:?udid}" "$app"
        ;;
    facts)
        echo "ncpu $(sysctl -n hw.ncpu)"
        echo "memsize $(sysctl -n hw.memsize)"
        echo "loadavg $(sysctl -n vm.loadavg)"
        # The kernel's own measure of what is free or reclaimable (cache included), as its own line: `parseFreePercent`
        # (e2e-plan) reads it, the one memory rule. No line means a failed read, and `set -e` stops here.
        memory_pressure | grep 'System-wide memory free percentage'
        ;;
    check-type)
        class_of "${3:?class}"
        have_type="$(xcrun simctl list -j devices | jq -r --arg u "${2:?udid}" '[.devices[][] | select(.udid == $u) | .deviceTypeIdentifier // ""] | first // ""')"
        [ "$have_type" = "$DEVICE_TYPE" ] || die "Simulator $2 reports device type '${have_type:-none}', not $DEVICE_TYPE"
        echo "$have_type"
        ;;
    delete-class)
        # The refusal is the safety: the shared lane Simulators are never deleted by a run.
        [ "${2:-}" = iphone-se ] || die "delete-class takes iphone-se only, got '${2:-}'"
        class_of "$2"
        delete_named "^${NAME_PREFIX}[1-9][0-9]*$"
        ;;
    cleanup)
        delete_named '^ks-maestro-(lane|ipad|se)-[1-9][0-9]*$'
        ;;
    *)
        die "unknown command '${1:-}'"
        ;;
esac
