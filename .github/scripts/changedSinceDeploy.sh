#!/usr/bin/env bash
#
# What a production run deploys: every part that any commit on `main` touched since the last production deploy that
# ended green. A run that was replaced while it waited, or that failed, is not lost: the next run counts past it.
#
# ⚠️  DELIBERATE — see docs/architecture/decisions/0010-ensure-exists-per-pr-deploy-gate.md. Do NOT replace this with a
# diff of two end states (a change tool with a `base`): a change that a failed run left live and that was taken back
# afterwards compares as unchanged.
#
# `decide` is PURE: event, attempt and relation in, verdict out. `evaluate` holds every `gh`, `git` and file access.
# Usage:
#     changedSinceDeploy.sh decide   <push|workflow_dispatch> <attempt> <before|same|after|unrelated|unknown>
#     changedSinceDeploy.sh evaluate
#
# Environment (evaluate): GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_EVENT_NAME, GITHUB_RUN_ATTEMPT, GITHUB_OUTPUT,
# GH_TOKEN, and FILTERS: a JSON object `{"<group>": ["<glob>", …]}`.
#
# Exit status: 0 = a decision was made, 1 = refused (nothing may be deployed), 2 = misuse.
set -uo pipefail

CHANGED_SINCE_WORKFLOW='prod-deploy.yml'
# The name of the job that deploys. A run counts when THIS job ended green, whatever ran after it.
CHANGED_SINCE_JOB='Deploy Production'
CHANGED_SINCE_RUNS=50
CHANGED_SINCE_REPEAT_HINT='if this run replaced a waiting one, start a run by hand on main'

# changed_since_decide <event> <attempt> <relation>
#
# Prints `all`, `range` or `refuse`. Pure. Returns 2 on a value it does not know.
changed_since_decide() {
    local event="${1-}" attempt="${2-}" relation="${3-}"

    case "$event" in
        push | workflow_dispatch) ;;
        *)
            echo "changed-since: unknown event '${event}'" >&2
            return 2
            ;;
    esac
    if ! [[ $attempt =~ ^[1-9][0-9]*$ ]]; then
        echo "changed-since: <attempt> must be a number from 1, got '${attempt}'" >&2
        return 2
    fi
    case "$relation" in
        before | same | after | unrelated | unknown) ;;
        *)
            echo "changed-since: unknown relation '${relation}'" >&2
            return 2
            ;;
    esac

    if [ "$event" = 'workflow_dispatch' ] && [ "$attempt" -eq 1 ]; then
        echo 'all'
    elif [ "$relation" = 'before' ]; then
        echo 'refuse'
    elif [ "$attempt" -gt 1 ] && { [ "$relation" = 'unknown' ] || [ "$relation" = 'unrelated' ]; }; then
        # A first attempt is normally the newest run, a repeated one often is not: "everything" could put old code live.
        echo 'refuse'
    elif [ "$event" = 'workflow_dispatch' ]; then
        echo 'all'
    elif [ "$relation" = 'after' ] || [ "$relation" = 'same' ]; then
        echo 'range'
    else
        echo 'all'
    fi
}

# changed_since_find_deploy
#
# Walks the workflow's runs on `main`, newest first, to the first whose deploy job ended green. Sets COUNTED_SHA and
# COUNTED_RUN, and collects in STARTED_SHAS the commits of newer runs whose deploy job started and did not end green:
# such a run may have put part of its code live. Sets WHY and returns 1 when it cannot tell.
#
# @sideEffect Calls `gh`.
changed_since_find_deploy() {
    local repo="$GITHUB_REPOSITORY"
    local answer runs id sha status conclusion jobs verdict

    if ! answer=$(gh api "repos/${repo}/actions/workflows/${CHANGED_SINCE_WORKFLOW}/runs?branch=main&per_page=${CHANGED_SINCE_RUNS}"); then
        WHY='GitHub did not answer with the runs'
        return 1
    fi
    # `-s`: an empty answer is then a list of nothing, where some jq versions exit 0 on no input at all.
    if ! jq -es 'length == 1 and (.[0].workflow_runs | type == "array")' <<<"$answer" >/dev/null 2>&1 ||
        ! runs=$(jq -r '.workflow_runs[] | [.id, .head_sha, .status, .conclusion // "none"] | join(" ")' <<<"$answer"); then
        WHY='the answer about the runs was not a list of runs'
        return 1
    fi

    while read -r id sha status conclusion; do
        if [ -z "$id" ]; then
            continue
        fi
        # `filter=all`: an earlier attempt of a run may be the green one.
        if ! jobs=$(gh api "repos/${repo}/actions/runs/${id}/jobs?filter=all&per_page=100" </dev/null); then
            WHY="GitHub did not answer with the jobs of run ${id}"
            return 1
        fi
        if ! jq -es 'length == 1 and (.[0].jobs | type == "array")' <<<"$jobs" >/dev/null 2>&1 ||
            ! verdict=$(jq -r --arg name "$CHANGED_SINCE_JOB" '
                [.jobs[] | select(.name == $name)]
                | if any(.conclusion == "success") then "green"
                  elif any(.status == "in_progress" or .conclusion == "failure" or .conclusion == "timed_out"
                      or ((.steps // []) | length) > 0) then "started"
                  elif length > 0 then "waited"
                  else "absent" end' <<<"$jobs"); then
            WHY="the answer about the jobs of run ${id} was not a list of jobs"
            return 1
        fi

        case "$verdict" in
            green)
                COUNTED_SHA="$sha"
                COUNTED_RUN="$id"
                return 0
                ;;
            started)
                STARTED_SHAS+=("$sha")
                ;;
            absent)
                # A run that was replaced while it waited has no jobs. Any other finished run without them is a
                # late or partial answer, and passing over it could hide a newer green deploy.
                if [ "$status" = 'completed' ] && [ "$conclusion" != 'cancelled' ]; then
                    WHY="run ${id} ended '${conclusion}' and lists no job '${CHANGED_SINCE_JOB}'"
                    return 1
                fi
                ;;
        esac
    done <<<"$runs"

    WHY="no run among the newest ${CHANGED_SINCE_RUNS} has a green job '${CHANGED_SINCE_JOB}'"
    return 1
}

# changed_since_is_older <a> <b>
#
# 0 = commit a is an ancestor of commit b and not b itself, 1 = it is not, 2 = git cannot tell.
#
# @sideEffect Reads the checkout.
changed_since_is_older() {
    if [ "$1" = "$2" ]; then
        return 1
    fi
    git merge-base --is-ancestor "$1" "$2" 2>/dev/null
    case $? in
        0) return 0 ;;
        1) return 1 ;;
        *) return 2 ;;
    esac
}

# changed_since_relate <own>
#
# How the run's commit stands to what was deployed. Sets RELATION, OTHER_SHA (the commit it is older than) and WHY.
#
# @sideEffect Calls `gh`, reads the checkout.
changed_since_relate() {
    local own="$1" found=0 sha rc

    changed_since_find_deploy || found=1

    for sha in "${STARTED_SHAS[@]+"${STARTED_SHAS[@]}"}"; do
        changed_since_is_older "$own" "$sha"
        rc=$?
        if [ "$rc" -eq 0 ]; then
            RELATION='before'
            OTHER_SHA="$sha"
            return 0
        fi
        if [ "$rc" -eq 2 ]; then
            RELATION='unknown'
            WHY="git cannot compare with the commit ${sha}"
            return 0
        fi
    done

    RELATION='unknown'
    if [ "$found" -ne 0 ]; then
        return 0
    fi
    if [ "$own" = "$COUNTED_SHA" ]; then
        RELATION='same'
        return 0
    fi

    changed_since_is_older "$COUNTED_SHA" "$own"
    rc=$?
    if [ "$rc" -eq 0 ]; then
        RELATION='after'
        return 0
    fi
    if [ "$rc" -eq 2 ]; then
        WHY="the commit ${COUNTED_SHA} is not in the checkout"
        return 0
    fi

    changed_since_is_older "$own" "$COUNTED_SHA"
    rc=$?
    if [ "$rc" -eq 0 ]; then
        RELATION='before'
        OTHER_SHA="$COUNTED_SHA"
    elif [ "$rc" -eq 1 ]; then
        RELATION='unrelated'
        WHY="main does not lead from ${COUNTED_SHA} to ${own}"
    else
        WHY="git cannot compare with the commit ${COUNTED_SHA}"
    fi
}

# changed_since_touched <group> <from> <to>
#
# Prints `true` when any commit in from..to touched the group's paths. Returns 1 when git cannot tell.
#
# ⚠️ Commit by commit, never the two end states. `--first-parent` makes a merge count with everything it brought.
#
# @sideEffect Reads the checkout.
changed_since_touched() {
    local group="$1" from="$2" to="$3" listed out
    local -a paths

    listed=$(jq -r --arg group "$group" '.[$group][] | ":(glob)" + .' <<<"$FILTERS") || return 1
    mapfile -t paths <<<"$listed"
    out=$(git log --first-parent -1 --format=%h "${from}..${to}" -- "${paths[@]}") || return 1

    if [ -n "$out" ]; then
        echo 'true'
    else
        echo 'false'
    fi
}

# changed_since_evaluate
#
# Writes `<group>=true|false` per group to stdout and $GITHUB_OUTPUT. Writes nothing when it refuses.
#
# @sideEffect Calls `gh` and `git`, writes stdout and $GITHUB_OUTPUT.
changed_since_evaluate() {
    local name
    for name in GITHUB_REPOSITORY GITHUB_SHA GITHUB_EVENT_NAME GITHUB_RUN_ATTEMPT FILTERS; do
        if [ -z "${!name-}" ]; then
            echo "::error::changed-since: ${name} is not set" >&2
            return 2
        fi
    done

    # An empty path list would match every file of the repository, so it is an error and never "everything".
    local listed
    local -a groups
    if ! jq -e 'type == "object" and length > 0 and all(.[]; type == "array" and length > 0
        and all(.[]; type == "string" and length > 0))' <<<"$FILTERS" >/dev/null ||
        ! listed=$(jq -r 'keys_unsorted[]' <<<"$FILTERS"); then
        echo '::error::changed-since: FILTERS is not an object of non-empty path lists' >&2
        return 2
    fi
    mapfile -t groups <<<"$listed"

    local own="$GITHUB_SHA" event="$GITHUB_EVENT_NAME" attempt="$GITHUB_RUN_ATTEMPT"
    local COUNTED_SHA='' COUNTED_RUN='' OTHER_SHA='' RELATION='unknown' WHY=''
    local -a STARTED_SHAS=()
    local verdict

    # A first start by hand is the way out, so it asks neither GitHub nor git.
    if ! { [ "$event" = 'workflow_dispatch' ] && [ "$attempt" = '1' ]; }; then
        changed_since_relate "$own"
    else
        WHY='nobody asked: a run started by hand'
    fi
    verdict=$(changed_since_decide "$event" "$attempt" "$RELATION") || return 2

    local group value
    local -a lines=() changed=()
    if [ "$verdict" = 'range' ]; then
        for group in "${groups[@]}"; do
            if ! value=$(changed_since_touched "$group" "$COUNTED_SHA" "$own"); then
                WHY="git could not list the changes of '${group}'"
                verdict=$(changed_since_decide "$event" "$attempt" 'unknown') || return 2
                break
            fi
            lines+=("${group}=${value}")
            if [ "$value" = 'true' ]; then
                changed+=("$group")
            fi
        done
    fi

    case "$verdict" in
        refuse)
            if [ -n "$OTHER_SHA" ]; then
                echo "::error::this run's commit ${own} is older than ${OTHER_SHA}, which was deployed or started to" \
                    "deploy: nothing is deployed; ${CHANGED_SINCE_REPEAT_HINT}"
            else
                echo "::error::this run is a repeated one and what was deployed last cannot be told (${WHY}):" \
                    "nothing is deployed; start a run by hand on main, also if this run replaced a waiting one"
            fi
            return 1
            ;;
        all)
            lines=()
            for group in "${groups[@]}"; do
                lines+=("${group}=true")
            done
            echo "::notice::deploying everything: ${WHY:-a repeated run started by hand}"
            ;;
        range)
            if [ "$RELATION" = 'same' ]; then
                echo "::notice::nothing since ${COUNTED_SHA} (run ${COUNTED_RUN}); ${CHANGED_SINCE_REPEAT_HINT}"
            else
                echo "::notice::counting from ${COUNTED_SHA} (run ${COUNTED_RUN}); changed: ${changed[*]:-nothing}"
            fi
            ;;
    esac

    printf '%s\n' "${lines[@]}"
    if [ -n "${GITHUB_OUTPUT-}" ]; then
        printf '%s\n' "${lines[@]}" >>"$GITHUB_OUTPUT"
    fi
}

case "${1-}" in
    decide)
        shift
        changed_since_decide "$@"
        ;;
    evaluate)
        shift
        changed_since_evaluate "$@"
        ;;
    *)
        echo 'usage: changedSinceDeploy.sh decide|evaluate …' >&2
        exit 2
        ;;
esac
