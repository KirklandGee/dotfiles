#!/bin/bash
# Put this setup on a Mac. Safe to run again after changes.
set -euo pipefail
cd "$(dirname "$0")"
for t in rsvg-convert whisper-cli jq gh swiftc; do command -v $t >/dev/null || { echo "Missing $t: brew install librsvg whisper-cpp jq gh" >&2; exit 1; }; done
mkdir -p "$HOME/.local/bin"; mkdir -p -m 700 "$HOME/.cache/deck"
cp bin/deck bin/deck-speak ../bin/deck-permission "$HOME/.local/bin/"
swiftc -O record.swift -o "$HOME/.local/bin/deck-record"
for s in draft-reply screen-question; do
  mkdir -p "$HOME/.claude/skills/$s"
  sed -e 's|~/Work|~/repos|g' -e 's|`wl-copy`|`pbcopy`|g' -e 's| (`caldir --json events`)||' "../skills/$s/SKILL.md" >"$HOME/.claude/skills/$s/SKILL.md"
done
python3 build.py "$HOME/.cache/deck/build"
[[ ${1:-} == --no-open ]] && exit
plugins="$HOME/Library/Application Support/com.elgato.StreamDeck/Plugins"
if [[ -d $plugins/com.kgee.live.sdPlugin ]]; then
  # The app ignores a version it already has, so update the files and restart the plugin.
  unzip -qo "$HOME/.cache/deck/build/com.kgee.live.streamDeckPlugin" -d "$plugins"
  pkill -f "$plugins/com.kgee.live.sdPlugin/plugin.mjs" || true
  echo "Updated. If the keys stay blank, quit and reopen Stream Deck."
else
  open "$HOME/.cache/deck/build/com.kgee.live.streamDeckPlugin"
  echo "Click Install in the Stream Deck window. See README.md for the Claude Code hook."
fi
