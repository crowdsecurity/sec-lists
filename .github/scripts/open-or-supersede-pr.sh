#!/usr/bin/env bash
# Open an automated PR for the commit(s) on the current branch, unless an open PR
# from a previous run already carries the exact same change. Any older automated
# PR that does not carry it is closed as superseded once the new PR exists.
#
# Call it from a workflow after committing the update on a local branch created
# from the base branch, *without* pushing it: this script decides whether a push
# is needed at all.
#
# Required env:
#   BRANCH_PREFIX  Head-branch prefix shared by every PR of this update stream.
#                  Must be specific enough not to match other streams (e.g. one
#                  prefix per CRS plugin, not one for all plugins).
#   PR_TITLE       Title of the new PR.
#   PR_BODY_FILE   File holding the PR body (or set PR_BODY instead).
#   GH_TOKEN / GITHUB_TOKEN  Token for gh.
# Optional env:
#   PR_BODY        PR body text, used when PR_BODY_FILE is unset.
#   PR_LABEL       Label to put on the new PR.
#   BASE_BRANCH    Base branch (default: master).
#   DRY_RUN        If "true", report decisions without pushing, opening or
#                  closing anything.
#   BOT_EMAIL      Author email of automated commits
#                  (default: github-actions[bot] noreply address).
#
# "Covered" means: for every file touched either by the new commit or by the
# existing PR, the PR head holds exactly the content the new commit would
# produce. Merging that PR would therefore land the same state, so a new PR is
# pointless. Files touched only by the old PR count too: if the new run left one
# at its base value, the old PR would push a stale version, so it is not covered.
#
# PRs that a human pushed commits to are never closed, only reported, so manual
# fixes are not thrown away.

set -euo pipefail

: "${BRANCH_PREFIX:?BRANCH_PREFIX is required}"
: "${PR_TITLE:?PR_TITLE is required}"
BASE_BRANCH="${BASE_BRANCH:-master}"
BOT_EMAIL="${BOT_EMAIL:-41898282+github-actions[bot]@users.noreply.github.com}"
export GH_TOKEN="${GH_TOKEN:-${GITHUB_TOKEN:-}}"

BRANCH=$(git symbolic-ref --short HEAD)
if [[ "$BRANCH" != "$BRANCH_PREFIX"* ]]; then
  echo "::error::Current branch '$BRANCH' does not start with BRANCH_PREFIX '$BRANCH_PREFIX'"
  exit 1
fi

if [[ -n "${PR_BODY_FILE:-}" ]]; then
  BODY_FILE="$PR_BODY_FILE"
else
  BODY_FILE=$(mktemp)
  printf '%s\n' "${PR_BODY:-Automated update.}" > "$BODY_FILE"
fi

# Merge-base computations below need real history.
if [[ "$(git rev-parse --is-shallow-repository)" == "true" ]]; then
  git fetch --quiet --no-tags --unshallow origin
fi
git fetch --quiet --no-tags origin "+refs/heads/${BASE_BRANCH}:refs/remotes/origin/${BASE_BRANCH}"

# Files touched by a range, NUL-separated, renames split into delete + add.
touched() { git diff -z --no-renames --name-only "$(git merge-base "origin/${BASE_BRANCH}" "$1")" "$1"; }

if [[ -z "$(touched HEAD | tr -d '\0')" ]]; then
  echo "::error::HEAD carries no change compared to ${BASE_BRANCH}; nothing to propose."
  exit 1
fi

# Open automated PRs of this stream, newest first.
mapfile -t CANDIDATES < <(
  gh pr list --state open --base "$BASE_BRANCH" --author "app/github-actions" --limit 200 \
    --json number,headRefName \
    --jq "sort_by(-.number) | .[] | select(.headRefName | startswith(\"${BRANCH_PREFIX}\")) | .number"
)
echo "Open PRs for prefix '$BRANCH_PREFIX': ${CANDIDATES[*]:-none}"

COVERING=""      # newest PR already carrying this exact change
CLOSABLE=()      # automated PRs we may close
for n in "${CANDIDATES[@]}"; do
  ref="refs/remotes/pr/$n"
  git fetch --quiet --no-tags origin "+refs/pull/$n/head:$ref"

  if git log --format='%ae' "$(git merge-base "origin/${BASE_BRANCH}" "$ref")..$ref" | grep -qvxF "$BOT_EMAIL"; then
    echo "::warning::PR #$n has commits not made by the bot; leaving it open for a human to handle."
    is_human=1
  else
    is_human=0
  fi

  mapfile -d '' -t files < <({ touched HEAD; touched "$ref"; } | sort -zu)
  if [[ -z "$COVERING" ]] && git --literal-pathspecs diff --quiet HEAD "$ref" -- "${files[@]}"; then
    echo "PR #$n already contains this change."
    COVERING="$n"
  elif (( ! is_human )); then
    echo "PR #$n does not contain this change (or a newer PR does)."
    CLOSABLE+=("$n")
  fi
done

DRY_RUN="${DRY_RUN:-false}"

close_all() { # $1 = PR (URL or #number) that replaces them
  for n in "${CLOSABLE[@]}"; do
    echo "Closing superseded PR #$n"
    [[ "$DRY_RUN" == "true" ]] && continue
    gh pr close "$n" --delete-branch \
      --comment "Superseded by $1, which contains the current upstream state."
  done
}

if [[ -n "$COVERING" ]]; then
  echo "Not opening a new PR: #$COVERING is up to date."
  close_all "#$COVERING"
  exit 0
fi

if [[ "$DRY_RUN" == "true" ]]; then
  echo "[dry run] Would push $BRANCH and open PR '$PR_TITLE'"
  close_all "<new PR>"
  exit 0
fi

git push --quiet --set-upstream origin "$BRANCH"

create_args=(--base "$BASE_BRANCH" --head "$BRANCH" --title "$PR_TITLE" --body-file "$BODY_FILE")
[[ -n "${PR_LABEL:-}" ]] && create_args+=(--label "$PR_LABEL")
PR_URL=$(gh pr create "${create_args[@]}")
echo "Opened $PR_URL"

# Only retire older PRs once the replacement exists, so a failure above leaves
# them open rather than dropping updates.
close_all "$PR_URL"
