#!/usr/bin/env bash
# Did this pull request ask for a web preview, and does it have to?
#
# Usage: previewAsked.sh <owner/repo> <pr-number, or empty>    (needs gh, with GH_TOKEN)
#
# Prints `asked=true|false`: the PR has the label `preview`. And `must=true|false`: it changes website sign-in, or it
# has the label `mobile-e2e`, whose phone tests need the preview address. No PR number prints false twice.
# Labels are read live, because a re-run carries the old ones. A failed read exits non-zero, never "not asked".
set -euo pipefail

repo=$1
pr=${2-}
web='packages/apps/commise/web/src'
asked=false
must=false

if [ -n "$pr" ]; then
    labels=$(gh api --paginate "repos/${repo}/issues/${pr}/labels" --jq '.[].name')
    # A moved file counts under both names.
    files=$(gh api --paginate "repos/${repo}/pulls/${pr}/files" --jq '.[] | .filename, (.previous_filename // empty)')

    if grep -qxF 'preview' <<<"$labels"; then
        asked=true
    fi
    if grep -qxF 'mobile-e2e' <<<"$labels"; then
        must=true
    fi

    while IFS= read -r file; do
        case "$file" in
            */__tests__/* | *.test.* | *.spec.* | *.md) continue ;;
        esac
        case "$file" in
            "$web/middleware.ts" | "$web/app/appDocument.tsx" | "$web/components/auth/"* | \
                "$web/lib/signInReturn.ts" | "$web/lib/requireSignedIn.ts" | "$web/lib/unauthorizedRedirect.ts" | \
                "$web/lib/publicPagePath.ts" | "$web/lib/staticAssetPath.ts" | \
                "$web/app/[locale]/sign-in/"* | "$web/app/[locale]/sign-up/"* | \
                packages/apps/commise/features/account/src/session/*)
                must=true
                ;;
        esac
    done <<<"$files"
fi

echo "asked=${asked}"
echo "must=${must}"
