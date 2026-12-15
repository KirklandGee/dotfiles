# dotfiles

## Ghostty
- `ghostty/config` → `~/Library/Application Support/com.mitchellh.ghostty/config`
- `ghostty/themes/` → `~/.config/ghostty/themes/`
- Needs the JetBrainsMono Nerd Font: `brew install --cask font-jetbrains-mono-nerd-font`

## Rex
- `rex/init.lua` → `~/.config/rex/init.lua`
- `rex/restore-prefs.sh`: run with Rex closed to restore theme, sidebar and tab layout

## Rectangle
- Restore with Rectangle closed: `defaults import com.knollsoft.Rectangle rectangle/com.knollsoft.Rectangle.plist`
- Custom keys (on top of the alternate defaults): ⌃⌥↩ center half, ⌃⌘↩ maximize, ⌃⌥ Z/X/./slash for fourths, ⌃⌥N reflow todo, ⌃⌥B toggle todo
