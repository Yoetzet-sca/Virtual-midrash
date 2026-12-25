#!/usr/bin/env bash
# Saves the summaries written so far in this run to the site's repository, without touching the folder the run is
# working in. It is called every few minutes while a run is going and once more at the end, so a run that is cut off
# (the machine it is on can simply be taken away) loses minutes of work, not the whole run. Twice a whole run's paid
# work was lost for want of this.
# It works in a second copy of the repository: brings that copy level with the site as it is now, lays this run's new
# and changed summaries on top, and pushes. Nothing else that changed on the site meanwhile can clash with that.
set -u
S=/tmp/ai-save
git config user.name "Virtual Midrash bot"; git config user.email "noreply@github.com"
if [ ! -e "$S/.git" ]; then git fetch -q origin main && git worktree add -q --detach "$S" origin/main || exit 1; fi
# Only what this run wrote or changed, and only files that are whole (one being written this instant waits for next time).
mapfile -t files < <(git status --porcelain content/ai content/ai-none.json | cut -c4- | grep '\.json$')
[ "${#files[@]}" -eq 0 ] && { echo "Nothing new to save."; exit 0; }
for try in 1 2 3 4; do
  git -C "$S" fetch -q origin main && git -C "$S" reset -q --hard origin/main || { sleep 10; continue; }
  mkdir -p "$S/content/ai"
  for f in "${files[@]}"; do node -e 'JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))' "$f" 2>/dev/null && cp "$f" "$S/$f"; done
  git -C "$S" add content/ai; [ -f "$S/content/ai-none.json" ] && git -C "$S" add content/ai-none.json
  if git -C "$S" diff --cached --quiet; then echo "Already saved."; exit 0; fi
  n=$(git -C "$S" diff --cached --name-only | grep -c 'content/ai/' || true)
  git -C "$S" commit -q -m "AI summaries: $n classes" && git -C "$S" push -q origin HEAD:main && { echo "Saved $n."; exit 0; }
  echo "Save did not go through (try $try); trying again."; sleep $((try * 10))
done
echo "The summaries could not be saved this time."; exit 1
