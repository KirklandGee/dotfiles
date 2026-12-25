#!/bin/bash
# Copy the live Stream Deck setup into this folder. This repo is public, so
# client and business details stay out: names.json, the Projects page and its
# icons, two prompt skills, and the deck's serial number.
set -euo pipefail
cd "$(dirname "$0")"
src="$HOME/.config/opendeck"
rm -rf plugin bin icons profiles skills
mkdir -p plugin bin icons profiles skills
cp -r "$src/plugins/com.kgee.live.sdPlugin/." plugin/ && rm -f plugin/names.json
cp "$HOME"/.local/bin/{deck,deck-permission,deck-speak} bin/
for i in "$src"/icons/*.png; do [[ $i == */project-* || $i == */go-projects.png ]] || cp "$i" icons/; done
for p in "$src"/profiles/sd-*/*.json; do
  [[ $p == */Projects.json ]] && continue
  serial=$(basename "$(dirname "$p")")
  sed -e "s/$serial/DECK_ID/g" -e "s|$HOME|HOME_DIR|g" "$p" >"profiles/$(basename "$p")"
done
for s in morning-brief draft-reply screen-question; do cp -r "$HOME/.claude/skills/$s" skills/; done
