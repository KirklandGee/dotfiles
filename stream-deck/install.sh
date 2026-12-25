#!/bin/bash
# Put this setup on a machine. Quit OpenDeck first: it saves over changes.
# Usage: install.sh <deck id>   (the folder name in ~/.config/opendeck/profiles, like sd-ABC123)
set -euo pipefail
id=${1:?deck id, like sd-ABC123}
[[ $id =~ ^sd-[A-Za-z0-9]+$ ]] || { echo "That is not a deck id: $id" >&2; exit 1; }
pgrep -x opendeck >/dev/null && [[ -z ${FORCE:-} ]] && { echo "Quit OpenDeck first." >&2; exit 1; }
cd "$(dirname "$0")"
dst="$HOME/.config/opendeck"
if [[ -e $dst/profiles/$id ]]; then cp -r "$dst/profiles/$id" "$dst/profiles-backup-$(date +%Y%m%d-%H%M%S)"; fi
mkdir -p "$dst"/{icons,plugins/com.kgee.live.sdPlugin,"profiles/$id"} "$HOME/.local/bin" "$HOME/.claude/skills"
cp -r plugin/. "$dst/plugins/com.kgee.live.sdPlugin/"
cp icons/* "$dst/icons/"
cp bin/* "$HOME/.local/bin/"
cp -r skills/. "$HOME/.claude/skills/"
for p in profiles/*.json; do sed -e "s/DECK_ID/$id/g" -e "s|HOME_DIR|$HOME|g" "$p" >"$dst/$p.tmp"; mv "$dst/$p.tmp" "$dst/profiles/$id/$(basename "$p")"; done
echo "Done. See README.md for the Claude Code hook and the voice."
