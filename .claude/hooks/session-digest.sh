#!/usr/bin/env bash
# SessionStart digest: where things live, versions, then the newest open items.
#
# Claude Code caps hook output at 10,000 characters; past that a session sees only a 2,000-character preview. So the
# file map comes first, each open row is cut to one line, and the whole thing stays under 8,000 bytes
# (test/session-context-size.test.js). Deterministic: no model call. Never fails a session.
set -uo pipefail
cd "$(dirname "$0")/../.." 2>/dev/null || exit 0

ver() { [ -f "$1" ] && grep -m1 '"version"' "$1" 2>/dev/null | sed 's/.*: *"//; s/".*//'; }

echo "## Where things live"
echo
echo "| File | What it answers |"
echo "|---|---|"
echo "| \`CLAUDE.md\` | the rules every session needs; wins over other docs |"
echo "| \`.claude/rules/*.md\` | bot, agent, mimic, web, database, releases, game-mechanics: read before touching that area |"
echo "| \`docs/HOW-ITS-BUILT.md\` | feature to file index. Search it, do not read it whole |"
echo "| \`docs/decisions/OPEN.md\` | everything still waiting on someone |"
echo "| \`docs/decisions/README.md\` | decisions by number and by area |"
echo "| brain, \`areas/mimic/\` | thread map, handoffs, decisions with reasons, test results |"
echo
echo "Versions on \`$(git branch --show-current 2>/dev/null || echo '?')\`: bot $(ver package.json), agent $(ver packages/wolfpack-logsync/package.json), mimic $(ver apps/mimic/package.json), web $(ver web/package.json)"
echo

if [ -f docs/decisions/OPEN.md ]; then
  TOTAL="$(grep -c '^| \*\*' docs/decisions/OPEN.md)"
  echo "## Newest open items (12 of $TOTAL, shortened; full rows in \`docs/decisions/OPEN.md\`)"
  echo
  grep '^| \*\*' docs/decisions/OPEN.md | head -12 \
    | awk -F' \\| ' '{ t=$1; s=$2; sub(/^\| /,"",t); print "- " substr(t,1,170) ": " substr(s,1,230) }'
fi
exit 0
