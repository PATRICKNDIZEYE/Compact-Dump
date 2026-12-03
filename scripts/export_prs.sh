#!/usr/bin/env bash
# Export every pull request (open, closed, merged) from both repos into prs/. Requires: gh auth login.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p prs
{
  echo "# Pull requests"
  echo
  echo "Exported $(date -u +%Y-%m-%dT%H:%MZ). One file per PR with the full description."
  echo
} > prs/INDEX.md
for repo in DEVSPARK-GLOBAL/flarre DEVSPARK-GLOBAL/fllare-admin-Mails; do
  slug=${repo#*/}
  echo "## $repo" >> prs/INDEX.md
  echo >> prs/INDEX.md
  echo "| # | Title | State | Base ← Head | File |" >> prs/INDEX.md
  echo "|---|---|---|---|---|" >> prs/INDEX.md
  for n in $(gh pr list -R "$repo" --state all --limit 500 --json number -q '.[].number' | sort -n); do
    f="prs/${slug}-PR-$(printf %03d "$n").md"
    gh pr view "$n" -R "$repo" --json number,title,state,url,baseRefName,headRefName,createdAt,mergedAt,body \
      -q '"# " + .title + "\n\n- Repo: '"$repo"'\n- PR: #" + (.number|tostring) + " (" + .url + ")\n- State: " + .state + "\n- Base ← Head: `" + .baseRefName + "` ← `" + .headRefName + "`\n- Created: " + .createdAt + "\n- Merged: " + (.mergedAt // "not merged") + "\n\n---\n\n" + .body' > "$f"
    t=$(gh pr view "$n" -R "$repo" --json title,state,baseRefName,headRefName -q '[.title, .state, .baseRefName + " ← " + .headRefName] | @tsv')
    IFS=$'\t' read -r title state br <<< "$t"
    echo "| $n | ${title//|/\\|} | $state | \`$br\` | [${f#prs/}](${f#prs/}) |" >> prs/INDEX.md
  done
  echo >> prs/INDEX.md
done
echo "Exported to prs/"
