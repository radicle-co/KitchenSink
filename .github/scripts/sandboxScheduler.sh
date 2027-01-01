#!/usr/bin/env bash
#
# Drive the sandbox scheduler Lambda from a workflow — the ONE way any workflow does it (ADR-0060).
#
# ⚠️  DELIBERATE — read docs/architecture/decisions/0060-sandbox-starts-only-by-hand.md before changing this.
#
#   sandboxScheduler.sh start <pr-N> [region]   # Sandbox Up only: RDS, the NAT, the shared tier, and that PR
#   sandboxScheduler.sh sync [region]           # after anything that changes what is up: switch scheduled rules
#   sandboxScheduler.sh reclaim-status [region] # Sandbox Up, before it starts: is the midnight reclaim still running?
#
# Exit 0 on success, 1 on any failure, 2 on misuse (and nothing is invoked). `reclaim-status` has a third answer:
# exit 3 means a reclaim execution is RUNNING.
#
# ## Why a script rather than an inline `aws lambda invoke` per workflow
#
# Five workflows and the infra-package action drive this function. Each inline copy would have to remember that
# `aws lambda invoke` EXITS 0 WHEN THE FUNCTION THREW — the throw is reported in `FunctionError`, not the status —
# and an inline copy that forgot would report a scheduler that never ran as a success. That is the failure this
# file exists to make impossible to repeat.
#
# ## Why only `sync` is tried again when Amazon is busy
#
# `sync` reads what is up and writes each scheduled rule to the state that follows from it. It keeps nothing between two
# calls, so a second call does no harm, and a short "too many requests" costs seconds instead of the whole deploy that
# ran it. It tries again only on the codes and messages listed below, and any other fault ends red at once. `start` and
# `reclaim-status` are called once.
#
# ## Why there is no `stop` verb
#
# The midnight schedule is the ONLY thing that stops the sandbox (owner ruling 2026-10-12). A workflow that wants a
# preview gone runs `teardownSandboxPr.sh`; it does not stop the tier every other preview stands on.
#
# ## Why `reclaim-status` exists, and why a failed lookup is exit 1 (ADR-0061)
#
# The midnight reclaim deletes stacks for up to two hours after the stop. A press of Sandbox Up inside that window
# would start the database and the NAT the reclaim is about to delete from under, and the reclaim would stand down
# half-way. So the start asks first. Three answers: 0 idle, 3 RUNNING, 1 could not tell.
#
# ⛔ ONLY A REAL ABSENCE MEANS IDLE. An absent export (the scheduler stack has not been deployed with the reclaim yet)
# is idle, with a notice. A lookup that FAILS (credentials, permissions, throttling) is exit 1, because a call that
# could not be made reading as "idle" lets a press run during an active reclaim. That is why this goes through
# `cfnExport.sh --optional`, which keeps absence (0, empty) and failure (non-zero) apart, and not through
# `sandbox_scheduler_invoke`, for which an absent export is a failure.
#
# ## Why an absent scheduler FAILS
#
# Every non-prod scheduled rule deploys DISABLED, and `sync` is the only thing that switches one on. A sync that
# cannot run therefore leaves every queue check and sweeper off while the sandbox is up — silently, behind a green
# deploy — so its absence is an error, never a skip.
set -uo pipefail

SANDBOX_SCHEDULER_SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

# The scheduler's function name, exported by `kitchensink-sandbox-scheduler-sandbox` (`SandboxSchedulerStack`).
SANDBOX_SCHEDULER_EXPORT='kitchensink-sandbox-scheduler-sandbox:SchedulerFunctionName'

# The midnight reclaim's state machine, exported by the same stack (`SandboxSchedulerStack`, ADR-0061).
SANDBOX_RECLAIM_EXPORT='kitchensink-sandbox-scheduler-sandbox:ReclaimStateMachineArn'

# Amazon's ways of saying "too many requests": its error codes, and the messages that end each part of the function's
# list of failures. Both are matched in any letter case.
SANDBOX_BUSY_CODES='Throttling|ThrottlingException|TooManyRequestsException|RequestLimitExceeded'
SANDBOX_BUSY_MESSAGES='Rate exceeded|Request limit exceeded'

# The status of an invoke that Amazon answered that way. It never leaves this script.
SANDBOX_BUSY=75

# Amazon's text from the last busy invoke.
SANDBOX_BUSY_ANSWER=''

# The seconds `sync` waits before each new try.
SANDBOX_SYNC_WAITS=(5 10 20 40)

# sandbox_scheduler_cli_is_busy <stderr>
#
# Pure. Exit 0 when the AWS CLI's own error names a busy code.
sandbox_scheduler_cli_is_busy() {
    grep -qiE "An error occurred \((${SANDBOX_BUSY_CODES})\)" <<<"$1"
}

# sandbox_scheduler_answer_is_busy <response>
#
# Pure. Exit 0 when the function's answer is one busy fault, or a list of failures that are ALL busy. Only the fields are
# read, never the trace, and anything that cannot be read this way is another fault.
sandbox_scheduler_answer_is_busy() {
    local verdict

    verdict=$(jq -r --arg codes "^(${SANDBOX_BUSY_CODES})\$" --arg messages "(${SANDBOX_BUSY_MESSAGES})\\.?\$" '
        "sandbox-scheduler sync failed: " as $start
        | if .errorType == "SchedulerRunFailedError" then
              (.errorMessage | startswith($start))
              and (.errorMessage | ltrimstr($start) | split("; ") | length > 0 and all(test($messages; "i")))
          else
              .errorType | test($codes; "i")
          end' <<<"$1" 2>/dev/null)

    [ "$verdict" = 'true' ]
}

# sandbox_scheduler_show <text>
#
# @sideEffect Writes to stderr, and nothing for an empty text.
sandbox_scheduler_show() {
    if [ -n "$1" ]; then
        printf '%s\n' "$1" >&2
    fi
}

# sandbox_scheduler_is_preview_token <stage>
#
# Pure. Exit 0 for `pr-` and a PR number with no leading zero — the same rule the function's own parser applies.
sandbox_scheduler_is_preview_token() {
    [[ "${1-}" =~ ^pr-[1-9][0-9]*$ ]]
}

# sandbox_scheduler_invoke <region> <payload>
#
# Resolve the function, invoke it once, and turn the answer into an exit status and annotations. When Amazon is busy it
# returns $SANDBOX_BUSY, leaves Amazon's text on one line in SANDBOX_BUSY_ANSWER, and writes no error annotation: the
# caller decides whether to try again.
#
# @sideEffect Calls CloudFormation and Lambda, writes a temp file, and sets SANDBOX_BUSY_ANSWER.
sandbox_scheduler_invoke() {
    local region="$1" payload="$2" fn function_error response_file response error_file cli_error status=0

    error_file=$(mktemp)
    fn=$(bash "${SANDBOX_SCHEDULER_SCRIPT_DIR}/cfnExport.sh" "$SANDBOX_SCHEDULER_EXPORT" "$region" 2>"$error_file") || status=$?
    cli_error=$(cat "$error_file")
    rm -f "$error_file"

    # cfnExport's status 2 is a lookup that failed; 1 is a real absence, which is never "busy".
    if [ "$status" -eq 2 ] && sandbox_scheduler_cli_is_busy "$cli_error"; then
        # Its own annotation blames credentials, so only Amazon's text is kept.
        SANDBOX_BUSY_ANSWER=$(grep -v '^::' <<<"$cli_error" | tr '\n' ' ')
        return "$SANDBOX_BUSY"
    fi

    sandbox_scheduler_show "$cli_error"

    if [ "$status" -ne 0 ]; then
        echo "::error::the sandbox scheduler is not deployed (no export ${SANDBOX_SCHEDULER_EXPORT}) — deploy packages/infra/global at stage sandbox. Until it runs, every scheduled job stays OFF." >&2
        return 1
    fi

    response_file=$(mktemp)
    error_file=$(mktemp)
    echo "invoking ${fn} ${payload}"
    function_error=$(aws lambda invoke --region "$region" --function-name "$fn" \
        --cli-read-timeout 310 --cli-connect-timeout 10 --no-cli-pager \
        --payload "$payload" --cli-binary-format raw-in-base64-out \
        --query 'FunctionError' --output text "$response_file" 2>"$error_file") || status=$?
    response=$(cat "$response_file" 2>/dev/null)
    cli_error=$(cat "$error_file")
    rm -f "$response_file" "$error_file"

    if [ "$status" -ne 0 ] && sandbox_scheduler_cli_is_busy "$cli_error"; then
        SANDBOX_BUSY_ANSWER=$(tr '\n' ' ' <<<"$cli_error")
        return "$SANDBOX_BUSY"
    fi

    sandbox_scheduler_show "$cli_error"

    if [ "$status" -ne 0 ]; then
        echo "::error::aws lambda invoke failed for ${fn} — the scheduler did not run." >&2
        return 1
    fi

    echo "result: ${response}"

    # ⛔ `FunctionError` is the verdict, not the exit status: the handler THROWS when any resource or rule failed
    # (`assertRunSucceeded`), and the CLI reports that here while exiting 0.
    if [ -n "$function_error" ] && [ "$function_error" != 'None' ]; then
        if sandbox_scheduler_answer_is_busy "$response"; then
            SANDBOX_BUSY_ANSWER=$(jq -r '.errorType + ": " + .errorMessage' <<<"$response" | tr '\n' ' ')
            return "$SANDBOX_BUSY"
        fi

        echo "::error::the sandbox scheduler failed (${function_error}): ${response}" >&2
        return 1
    fi

    # Warnings do not fail the run; they are reported on every run until the gap closes.
    if ! printf '%s' "$response" | jq -r '.warnings[]? | "::warning::" + .' 2>/dev/null; then
        echo "::warning::could not read the scheduler's warnings from its answer; the run itself succeeded."
    fi

    return 0
}

# sandbox_scheduler_run <region> <payload> [wait-seconds...]
#
# Invoke, and try once more after each given wait while Amazon is busy. With no wait it is one call.
#
# @sideEffect Calls CloudFormation and Lambda, and sleeps.
sandbox_scheduler_run() {
    local region="$1" payload="$2" tries try=1 status
    shift 2
    tries=$(($# + 1))

    while true; do
        status=0
        sandbox_scheduler_invoke "$region" "$payload" || status=$?

        if [ "$status" -ne "$SANDBOX_BUSY" ]; then
            return "$status"
        fi

        if [ "$#" -eq 0 ]; then
            break
        fi

        echo "Amazon is busy: try ${try} of ${tries} failed, trying again in ${1} seconds: ${SANDBOX_BUSY_ANSWER}"
        sleep "$1"
        shift
        try=$((try + 1))
    done

    echo "::error::Amazon is busy and no try is left (${tries} of ${tries}), so the sandbox scheduler did not finish: ${SANDBOX_BUSY_ANSWER}" >&2
    return 1
}

# sandbox_scheduler_reclaim_status <region>
#
# Exit 0 idle (including: no reclaim state machine exists), 3 RUNNING, 1 could not tell. See the header.
#
# @sideEffect Calls CloudFormation and Step Functions.
sandbox_scheduler_reclaim_status() {
    local region="$1" arn count

    # `--optional`: absence is an answer (empty, exit 0); a failed lookup is not (non-zero, diagnostic intact).
    if ! arn=$(bash "${SANDBOX_SCHEDULER_SCRIPT_DIR}/cfnExport.sh" --optional "$SANDBOX_RECLAIM_EXPORT" "$region"); then
        echo "::error::could not look up the reclaim state machine (${SANDBOX_RECLAIM_EXPORT}) — not treating that as idle." >&2
        return 1
    fi

    if [ -z "$arn" ]; then
        echo "::notice::no reclaim state machine is deployed (no export ${SANDBOX_RECLAIM_EXPORT}); nothing can be reclaiming."
        return 0
    fi

    if ! count=$(aws stepfunctions list-executions --region "$region" --state-machine-arn "$arn" \
        --status-filter RUNNING --no-paginate --max-results 1 --no-cli-pager \
        --query 'length(executions)' --output text); then
        echo "::error::could not list the executions of ${arn} — not treating that as idle." >&2
        return 1
    fi

    # Only a non-negative integer is an answer. `None`, an empty string or anything else is "could not tell".
    if ! [[ "$count" =~ ^[0-9]+$ ]]; then
        echo "::error::unreadable execution count '${count}' for ${arn} — not treating that as idle." >&2
        return 1
    fi

    if [ "$count" -gt 0 ]; then
        echo "the midnight reclaim is RUNNING (${count} execution(s) of ${arn})"
        return 3
    fi

    echo 'the midnight reclaim is not running'
    return 0
}

if [ "${BASH_SOURCE[0]}" = "${0}" ]; then
    case "${1-}" in
        start)
            if ! sandbox_scheduler_is_preview_token "${2-}"; then
                echo "::error::sandboxScheduler.sh start takes one PR token (pr-<N>); got '${2-}'. A start is for ONE PR — there is no start-everything." >&2
                exit 2
            fi
            sandbox_scheduler_run "${3:-${AWS_REGION:-us-east-1}}" "{\"action\":\"start\",\"stage\":\"${2}\"}"
            ;;
        sync)
            sandbox_scheduler_run "${2:-${AWS_REGION:-us-east-1}}" '{"action":"sync"}' "${SANDBOX_SYNC_WAITS[@]}"
            ;;
        reclaim-status)
            sandbox_scheduler_reclaim_status "${2:-${AWS_REGION:-us-east-1}}"
            ;;
        *)
            echo 'usage: sandboxScheduler.sh {start <pr-N> [region] | sync [region] | reclaim-status [region]}' >&2
            exit 2
            ;;
    esac
fi
