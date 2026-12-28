# Stream Deck on the Mac

The Mac setup, for the official Elgato app, Rex and superwhisper. It has its own layout and scripts. Only the key drawing (`../plugin/state.mjs`), icons and `../bin/deck-permission` are shared with [Linux](../README.md).

## Install

1. `brew install --cask elgato-stream-deck` and `brew install librsvg whisper-cpp jq gh`
2. Run `./install.sh` and click Install in the Stream Deck window.
3. Add the Claude Code hook from step 4 of the [Linux steps](../README.md#install).
4. In Rex, turn on Remote Control (Settings, General), so a key can switch to another session.

## Change the keys

Edit `layout.json`, then run `./install.sh` again. Each page is three rows of five:

- `"run slack"` runs `deck slack`, an action in `bin/deck`, with the icon `slack.png`
- `"go Ask"` opens the Ask page
- `"mic"`, `"slot 3"` and so on are live keys, drawn by `plugin.mjs`
- `""` is blank

## Notes

- Projects are read from `~/repos`. The GitHub key counts only your own work and reviews requested from you by name.
- Holding a key to talk uses superwhisper's `ggml-small.en.bin` model, offline. `DECK_MODEL` points to another.
- Not on the Mac: next meeting countdown, meeting recording, Claude usage.
