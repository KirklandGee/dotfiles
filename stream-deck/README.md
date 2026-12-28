# Stream Deck

Live keys for a 15-key Stream Deck. This page covers Linux, with [OpenDeck](https://github.com/nekename/OpenDeck), Omarchy and Claude Code.

- **Agents:** every open agent, and why it is waiting. Tap to read its latest message, hold to talk to it.
- **Approve or deny:** a permission request is spelled out across the keys. If it does not fit in full there is no Allow key.
- **Questions:** each option is a key; hold Other to say your own answer.
- **Read aloud:** the latest message at 2x, offline, with Piper.
- **GitHub:** recent failed builds and reviews. Tapping a failure starts an agent on it.
- **Claude usage:** 5-hour and weekly limits.
- Dictation, mic, next meeting, prompts, music.

## Install

1. Install `opendeck`, `voxtype`, `mpv`, `wtype`, `wl-clipboard`, `librsvg`, `jq`, `gh` and Node 22 or later.
2. Quit OpenDeck and run `./install.sh <deck id>`.
3. Voice: `uv tool install piper-tts`, then from its Python run
   `python -m piper.download_voices --data-dir ~/.local/share/piper en_US-lessac-medium`.
4. Add to `~/.claude/settings.json`:
   ```json
   { "hooks": { "PermissionRequest": [{ "hooks": [{ "type": "command", "command": "~/.local/bin/deck-permission" }] }] } }
   ```
5. Optional: `names.json` in the plugin folder maps project folders to short names, `{ "my-app": "My App" }`.

Next meeting uses `caldir`, and recording uses [Voxtype](https://voxtype.io) meeting mode. Keys whose tool is missing just stay idle.

## Mac

The Mac has its own setup, with its own layout: see [mac/](mac/README.md).

## Notes

- `deck-permission` reaches the plugin over a socket file only the user can open. The terminal prompt keeps working, and the first answer wins.
- No top-level `await` in `plugin.mjs`: it can make the plugin miss OpenDeck's connection.
- `./export.sh` refreshes this folder from the live setup and leaves private parts out. Check `git diff` before pushing.
- Tests: `node --test plugin/state.test.mjs`
