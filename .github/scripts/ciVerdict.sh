#!/usr/bin/env bash
# Decide the `CI verdict` of `_ci.yml`: the ONE stable check name a branch ruleset can require.
#
# Usage: NEEDS_JSON='<needs context>' SANDBOX_MAY_SKIP='job-a job-b' ciVerdict.sh
#
# NEEDS_JSON is `toJSON(needs)` of the verdict job: { "<job id>": { "result": "...", "outputs": {...} }, ... }.
# SANDBOX_MAY_SKIP is the space-separated list of job ids allowed to skip because they depend on the sandbox.
#
# Green means every needed job is `success`, or `skipped` AND listed in SANDBOX_MAY_SKIP AND allowed to skip by what
# `sandbox-status` answered (its outputs `branch`, `asked` and `must`):
#
#   branch=skip (no sandbox to test)     every listed job
#   branch=run, asked=true               the phone test app build
#   branch=run, asked=false, must=false  the phone test app build and the preview address
#   branch=run, asked=false, must=true   the phone test app build; the address is red until the label is added
#   anything else, or an empty value     none
#
# Everything else is red:
# `failure`, `cancelled`, any other or missing result, and a skip of a job that does not depend on the sandbox
# (owner rule 2026-10-03: a check may skip only for the sandbox; a green over a job that never ran claims
# something false). An empty or unreadable needs set fails closed, so a verdict wired to nothing cannot pass.
set -euo pipefail

needs_json="${NEEDS_JSON-}"
may_skip=" ${SANDBOX_MAY_SKIP-} "
summary_file="${GITHUB_STEP_SUMMARY:-/dev/null}"

if ! jobs_tsv="$(printf '%s' "$needs_json" | jq -r 'to_entries | sort_by(.key)[] | [.key, (.value.result // "missing")] | @tsv' 2>/dev/null)" \
    || [ -z "$jobs_tsv" ]; then
    echo "::error::ciVerdict: NEEDS_JSON is empty or not a needs context; refusing to pass on no evidence" >&2
    exit 2
fi

# One output of `sandbox-status`, empty when it gave none.
gate() {
    printf '%s' "$needs_json" | jq -r --arg name "$1" '."sandbox-status".outputs[$name] // ""'
}

branch=$(gate branch)
asked=$(gate asked)
must=$(gate must)

# The verdict for one skipped job that is in the sandbox list.
skip_verdict() {
    local job=$1
    case "${branch}/${asked}/${must}" in
        skip/*)
            echo 'ok (skipped: depends on the sandbox)'
            return
            ;;
        run/true/true | run/true/false)
            if [ "$job" = 'mobile-app-build' ]; then
                echo 'ok (skipped: depends on the sandbox)'
                return
            fi
            ;;
        run/false/true | run/false/false)
            case "${job}/${must}" in
                'mobile-app-build'/*)
                    echo 'ok (skipped: no preview was asked for)'
                    return
                    ;;
                'preview-address'/false)
                    echo 'ok (skipped: no preview was asked for, so no test ran against a deployed website)'
                    return
                    ;;
                'preview-address'/true)
                    # "Re-run failed jobs" keeps the old answer, so the text says what has to run again.
                    echo 'FAIL: skipped, but this change needs a preview: add the label `preview`, then push, or re-run Sandbox Web Preview Route and then the job "Is the sandbox up?"'
                    return
                    ;;
            esac
            ;;
    esac
    echo "FAIL: skipped, but not allowed to (branch='${branch}', asked='${asked}', must='${must}')"
}

failures=0
{
    echo "### CI verdict"
    echo
    echo "| Job | Result | Verdict |"
    echo "| --- | --- | --- |"
} >>"$summary_file"

while IFS=$'\t' read -r job result; do
    case "$result" in
        success)
            verdict='ok'
            ;;
        skipped)
            case "$may_skip" in
                *" $job "*)
                    verdict=$(skip_verdict "$job")
                    case "$verdict" in
                        FAIL*) failures=$((failures + 1)) ;;
                    esac
                    ;;
                *)
                    verdict='FAIL: skipped, but this job does not depend on the sandbox'
                    failures=$((failures + 1))
                    ;;
            esac
            ;;
        *)
            verdict="FAIL: ${result}"
            failures=$((failures + 1))
            ;;
    esac
    echo "${job}: ${result} -> ${verdict}"
    echo "| ${job} | ${result} | ${verdict} |" >>"$summary_file"
done <<<"$jobs_tsv"

if [ "$failures" -gt 0 ]; then
    echo "::error::CI verdict: ${failures} job(s) not green" >&2
    echo "${failures} job(s) not green." >>"$summary_file"
    exit 1
fi

echo "CI verdict: green"
echo "Green." >>"$summary_file"
