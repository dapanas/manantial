# Theme

The client's look is a set of **theme variables**: CSS custom properties declared once, in the first rule of
`style.css` (`:root`), named by role, never by material or color. Every rule of `style.css` takes its colors,
fonts, radii and shadows from them, and so does the drawing on the canvas: `js/theme.js` reads the ones it uses
through the browser (a variable may be any CSS color, `color-mix()` and `var()` included) when the page starts
and again once a game's theme has loaded, never per frame. Their values in `style.css` are the **neutral look**,
what a game without a theme gets: sober, dark slate around the map and light panels, every text of the main
controls at a contrast of 4.5:1 or more.

**A theme only redefines theme variables.** It is the game's style sheet (`style` in `game.json`), with one
`:root { … }` rule that gives new values to the variables it wants changed; the others keep their defaults. It
never targets the client's elements, classes or ids: those may change from one version of the client to the next,
the variables do not. `tools/validate.py --theme FILE` checks a theme against this: one `:root` rule of the client's variables and nothing else (no at-rule, `@import` and `@font-face` among them, no other rule, no text outside it), and a `url()` only in a picture variable, to a path inside the game's folder relative to the sheet (no scheme such as `https:` or `data:`, no leading `/`, no `..`, no escapes); every other variable holds only colors, lengths, numbers, percentages, keywords, quoted font names and the functions `var()`, `color-mix()`, the color functions (`rgb()`, `hsl()`, `hwb()`, `lab()`, `lch()`, `oklab()`, `oklch()`, `color()`, `light-dark()`), `calc()`, `min()`, `max()`, `clamp()` and the gradients, never a backslash nor any other function (`image-set()`, `cross-fade()`, `src()`, `element()`… in any case), since the rules use many of them as a whole background; a table of bad sheets in the validator checks that check on every run; on the client side it fails
on a color written in `style.css` outside the variables block, on a color in the JavaScript outside
`js/theme.js` (which declares only which variables the drawing reads, and the rainbow's hues) and on a
`var(--…)` that `style.css` does not declare. Allowed anywhere: `transparent`, `currentColor` and the CSS-wide
keywords, and `color-mix()` of a variable with `transparent`, which is how the rules make the translucent tints of
a role. The development pages `diagnostics.html`, `keys.html` and `particles.html` keep their own small dark
style: they are tools, not the game, and no theme reaches them.

`?theme=none` in the address loads the client without the game's theme, to see or test the neutral look (the
smoke test's `neutral look` step); the [test API](test-api.md)'s `theme()` gives the values the drawing uses and
`setThemeVariable(name, value)` changes one while playing (the `theme on canvas` step).

The colors the Mana client gives a meaning (names, floating texts of blows, minimap dots) keep the Mana client's
values as defaults; those of the text codes are its hues, darkened to read on a light panel.

**Page and surfaces**

| Variable | Role | Default |
|---|---|---|
| `--page-background` | The page behind everything: around and under the game screen, and the browser bar of the neutral look | `#1c2027` |
| `--screen-background` | Behind the login, character selection and character creation forms (any CSS background) | `linear-gradient(#2a313b, var(--page-background))` |
| `--map-background` | The canvas where the map does not reach, and the minimap's | `#111418` |
| `--surface` | Panels: the forms of the first screens, windows (the equipment and outfits windows too), dialog, bag, shop, trade, storage; the chat field | `#f6f7f9` |
| `--surface-raised` | Things on a panel: character cards, item slots, empty equipment boxes, quests, trade offers, secondary buttons, key caps, the install card and its steps' pictures | `#ffffff` |
| `--surface-input` | Text fields | `#ffffff` |
| `--surface-pressed` | A card or slot while pressed | `#e3e7ed` |
| `--surface-selected` | The character card selected | `#e8f0fa` |
| `--surface-tinted` | Labels of what an item does or a dialog changed, the trade summary, an equipped item's slot, a filled equipment box, the shop's bag count and coins | `#e5e9ef` |
| `--preview-background` | Behind a character's preview (creation: the big view, the direction views and the hair style samples; selection) | `#dde3ea` |
| `--border` | Borders and separators on panels | `#cbd2db` |
| `--border-strong` | The border of an equipped item's slot and of a filled equipment box | `#8d98a8` |

**Pictures** (see [Pictures](#pictures) below)

| Variable | Role | Default |
|---|---|---|
| `--surface-texture` | The texture of the panels, over `--surface`: `url("…")` of a picture in the game's folder, or `none` | `none` |
| `--surface-texture-size` | The size it is drawn at, a whole multiple of the picture's (`128px 64px` for a picture of 64 x 32) | `auto` |
| `--surface-raised-texture` | The texture of what is raised on a panel, over `--surface-raised` (secondary buttons, cards, item slots, empty equipment boxes, quests, trade offers, key caps) | `none` |
| `--surface-raised-texture-size` | Its size | `auto` |
| `--panel-border-picture` | The border picture of every panel: `url("…")`, or `none` | `none` |
| `--panel-border-slice` | Where it is cut in nine, in the picture's own pixels (`border-image-slice`: one number, or four) | `0` |
| `--panel-border-width` | How wide the border is drawn: the slice times the scale (a slice of 6 at twice its size: `12px`). It takes the place of the panel's padding, down to a gap of 6 px, so what the panel holds keeps most of its room | `0px` |
| `--panel-border-repeat` | How its sides fill the edges (`border-image-repeat`): `stretch` for sides that are the same along their length | `stretch` |
| `--texture-rendering` | How the pictures are scaled (`image-rendering`): `pixelated` keeps each pixel a sharp square; `auto` smooths a painted picture | `pixelated` |
| `--focus-ring` | The ring around the control a keyboard reached (Tab): at least 3:1 with every pixel under it | `var(--accent)` |

**Text**

| Variable | Role | Default |
|---|---|---|
| `--text` | Text on panels | `#1b1f27` |
| `--text-secondary` | Descriptions, the names of figures in the status window, finished quests | `#465061` |
| `--text-muted` | Hints, empty lists, the name of an empty equipment box, the dialog's "leave" option; the background of the pressed ignore button | `#576174` |
| `--text-on-accent` | Text on accent, danger, success and warning backgrounds | `#ffffff` |
| `--text-on-overlay` | Text over the map: HUD, chat, notices, announcements, overlay; its translucent tints (bar tracks, outlines, times) | `#ffffff` |
| `--text-on-highlight` | Text on the highlight: the stat points badge | `#1b1f27` |

**Accent, highlight and states**

| Variable | Role | Default |
|---|---|---|
| `--accent` | Buttons, focus, selection (the equipment box whose choice shows), ticks and sliders | `#2d62a6` |
| `--accent-strong` | A pressed button; window titles, prices, coins, figures to notice | `#1e4577` |
| `--accent-surface` | A light tint of the accent: a fact that takes away, the sound note | `#dfe9f6` |
| `--highlight` | Experience, the stat points badge, coins (the HUD's icon of them), an equipped shortcut, the frame of the trade request and of the party invitation | `#f0b72f` |
| `--shop-spark`, `--shop-spark-light` | The sparks a shop's answer bursts from its button, one of each in turn | `var(--highlight)`, `#ffffff` |
| `--highlight-surface` | An item the other player added late in a trade | `#fff3c7` |
| `--danger` | Errors on panels, the delete button, a shop answer refused (the button's background), the coins a purchase floats ("−24") | `#b42318` |
| `--danger-strong` | The delete button pressed | `#8b1a12` |
| `--danger-surface` | The box that asks to type a character's name to delete it | `#fdeceb` |
| `--danger-border` | Its border | `#edb7b2` |
| `--danger-on-overlay` | A shortcut whose item ran out | `#ff958a` |
| `--danger-on-overlay-soft` | An error under the overlay's text | `#ffcbc5` |
| `--price-unaffordable` | A price the player cannot pay (its shop row is dimmed) | `var(--danger)` |
| `--difference-better` | A better difference (▲) in the equipment choice and the item tip: its text and its chip's edge (4.5:1 or more on its chip; the smoke test's `neutral look` and `equipment differences` steps measure it) | `#17602a` |
| `--difference-worse` | A worse difference (▼): the same. Both are tuned for light panels: a theme whose `--surface-raised` is dark must give them light values (and check the chips, mixed with it, at 4.5:1) | `#a61f15` |
| `--difference-better-surface`, `--difference-worse-surface` | Their chips, opaque, so the contrast does not hang on the panel or its texture | `color-mix(in srgb, var(--difference-better) 10%, var(--surface-raised))`, the same with `--difference-worse` |
| `--success` | The agree button of a trade, "confirmed", a shop answer that went through (the button's background), the coins a sale floats ("+15") | `#2b7a3d` |
| `--success-border` | A confirmed trade offer's border | `#67a674` |
| `--success-surface` | A confirmed trade offer's background | `#ebf5ed` |
| `--warning` | The "late" label of a trade | `#b54708` |
| `--warning-surface` | The trade's warning box | `#fdebd4` |
| `--warning-text` | Its text | `#7a2e0b` |

**Over the map**

| Variable | Role | Default |
|---|---|---|
| `--overlay` | The dark of everything over the map; rules mix it with transparency (72 % HUD, 85 to 90 % pressed, 86 % chat) | `#12161c` |
| `--overlay-hud` | The HUD's chips and buttons, the party list, the chat lines and the announcements over the map | `color-mix(in srgb, var(--overlay) 72%, transparent)` |
| `--overlay-panel` | The open chat, the emote picker | `color-mix(in srgb, var(--overlay) 86%, transparent)` |
| `--overlay-cover` | The overlay that covers the whole screen (a lost connection) | `rgb(10 12 16 / 78%)` |
| `--hud-surface` | The HUD pieces: the player card, the coins, the minimap, the chat button, the shortcuts, the combat items and the party list; and the discs of the thumb button, of the combat items button and of the ring buttons (with its texture, round, no border picture) | `var(--overlay-hud)` |
| `--hud-surface-pressed` | A HUD piece while pressed (the player card, the party list, a shortcut) | `color-mix(in srgb, var(--overlay) 85%, transparent)` |
| `--hud-texture` | The texture of the HUD pieces, over `--hud-surface` | `none` |
| `--hud-texture-size` | Its size | `auto` |
| `--hud-border-picture` | The border picture of the HUD pieces | `none` |
| `--hud-border-slice` | Where it is cut in nine | `0` |
| `--hud-border-width` | How wide it is drawn. It is drawn over the pieces' own edges, inside them, so that the HUD keeps its places: keep it narrow (3 or 4 px) | `0px` |
| `--hud-border-repeat` | How its sides fill the edges | `stretch` |
| `--text-on-hud` | Text on the HUD pieces (the HP figures stay in `--text-on-overlay`, over the bar) | `var(--text-on-overlay)` |
| `--hud-text-shadow` | The shadow of that text | `var(--text-shadow)` |
| `--hud-bar-track` | The empty part of the HP, MP and experience bars and of the party list's HP bars | `color-mix(in srgb, var(--text-on-overlay) 20%, transparent)` |
| `--callout` | The trade request and the party invitation (mixed at 92 %) | `#1a1f27` |
| `--outline` | Shadows and outlines behind text over the map | `#000000` |
| `--text-shadow` | The shadow of text over the map | `0 1px 1px color-mix(in srgb, var(--outline) 60%, transparent)` |
| `--action` | The edge of the thumb button while it attacks, and of an action ring's "Attack" | `var(--accent)` |
| `--action-pick-up` | The same while it picks up, and of a ring's "Pick up" | `var(--success)` |
| `--key-badge-surface` | A key badge (the key of a HUD button or a me ring's, over it) and the key in a HUD tip: opaque enough to read over any HUD piece and its texture | `color-mix(in srgb, var(--overlay) 92%, transparent)` |
| `--key-badge-text` | Its text | `var(--text-on-overlay)` |
| `--key-badge-border` | Its edge | `color-mix(in srgb, var(--text-on-overlay) 55%, transparent)` |
| `--hud-disc-border` | The edge of the thumb button, of the combat items button and of the ring buttons' discs (round, so without the border picture) | `color-mix(in srgb, var(--text-on-overlay) 45%, transparent)` |
| `--hp` | The HP bar: the local player's, a monster's, a party member's in the party list | `#c93c3c` |
| `--mp` | The MP bar of the player card (a lighter blue than the Mana client's `#1a66e6`: 6.4:1 on `--overlay`, 3.5:1 on the bar's own track) | `#5b9bf5` |
| `--experience` | The experience bar | `var(--highlight)` |
| `--pvp-sign` | The PvP sign on the player card | `var(--danger)` |
| `--text-on-pvp-sign` | Its text | `var(--text-on-accent)` |

**Chat lines**

| Variable | Role | Default |
|---|---|---|
| `--chat-speaker` | Who speaks: a player | `#ffd580` |
| `--chat-local-speaker` | The local player | `var(--text-on-overlay)` |
| `--chat-npc-speaker` | An NPC | `var(--name-npc)` |
| `--chat-whisper` | A whisper's text | `#ffd6cf` |
| `--chat-whisper-speaker` | Who whispers, or to whom | `#ffa79c` |
| `--chat-server` | Lines of the server and of scripts | `#e3e8ef` |
| `--chat-announcement` | Announcements in the chat, and over the map their edge and who announced them | `var(--highlight)` |
| `--chat-party` | A line of the party chat | `#d9f7cf` |
| `--chat-party-speaker` | Who said it; the party tab's name | `#a4e58c` |
| `--chat-link` | A link to an item or a monster in a chat line | `#8fd3ff` |
| `--chat-tab-unread` | The dot of a chat tab with a line not seen, and the strip's edge when that tab is out of view | `var(--highlight)` |
| `--chat-text-code-0` | Text after `##0` in a chat line (the Mana client's black: on the dark panel, the panel's text) | `var(--text-on-overlay)` |
| `--chat-text-code-1` | After `##1` in a chat line (its red, lightened to read on the dark panel) | `#ff8a8a` |
| `--chat-text-code-2` | After `##2` (its green) | `#7ee07e` |
| `--chat-text-code-3` | After `##3` (its blue) | `#9cb9ff` |
| `--chat-text-code-4` | After `##4` (its orange) | `#ffb46a` |
| `--chat-text-code-5` | After `##5` (its yellow) | `#ffe36e` |
| `--chat-text-code-6` | After `##6` (its pink) | `#ff94e0` |
| `--chat-text-code-7` | After `##7` (its purple) | `#cca8ff` |
| `--chat-text-code-8` | After `##8` (its gray) | `#bcc3cd` |
| `--chat-text-code-9` | After `##9` (its brown) | `#dcaa7e` |

A whisper tab's name is in `--chat-whisper-speaker` while it is not the open tab, which is in `--accent`.

**Text codes**

What a script paints with a text code in a dialog's line or a quest's text, on a panel. The Mana client's ten
colors, darkened in the neutral look so that each keeps 4.5:1 on `--surface` (the smoke test's `neutral look`
step measures them); a theme that changes the surface should look at these too.

| Variable | Role | Default |
|---|---|---|
| `--text-code-0` | Text after `##0` (the Mana client's black) | `var(--text)` |
| `--text-code-1` | After `##1` (its red) | `#c41c1c` |
| `--text-code-2` | After `##2` (its green) | `#1a7a1a` |
| `--text-code-3` | After `##3` (its blue) | `#1a3fd6` |
| `--text-code-4` | After `##4` (its orange) | `#a35400` |
| `--text-code-5` | After `##5` (its yellow) | `#7a6400` |
| `--text-code-6` | After `##6` (its pink) | `#c2109a` |
| `--text-code-7` | After `##7` (its purple) | `#7a1ad6` |
| `--text-code-8` | After `##8` (its gray) | `#5f6672` |
| `--text-code-9` | After `##9` (its brown, as it is) | `#8e4c17` |
| `--text-link` | A link to an item or a monster in a dialog's line or a quest's text (the Mana client's link color) | `var(--accent)` |

**Drawn on the canvas (`js/theme.js` reads these)**

| Variable | Role | Default |
|---|---|---|
| `--name-player` | A player's name (the Mana client's) | `#ffffff` |
| `--name-npc` | An NPC's name (the Mana client's) | `#cfe3ff` |
| `--name-monster` | A monster's name (the Mana client's) | `#ffd0c8` |
| `--name-administrator` | An administrator's name (the Mana client's GM green) | `#00ff00` |
| `--name-party` | A party member's name (the Mana client's) | `#ff00d8` |
| `--party-dead` | The word that marks a dead party member in the party window | `var(--danger)` |
| `--party-dead-on-overlay` | That word, and the member's name, in the party list | `var(--danger-on-overlay)` |
| `--name-outline` | The outline of names, floating texts and the quest marker | `color-mix(in srgb, var(--outline) 75%, transparent)` |
| `--bar-backdrop` | The frame of a monster's HP bar, the ring of a minimap dot | `color-mix(in srgb, var(--outline) 70%, transparent)` |
| `--quest-new` | The quest marker over an NPC with a new quest ("!") | `var(--highlight)` |
| `--quest-active` | The quest marker of a quest under way ("?") | `#e4e8ee` |
| `--quest-mark` | The sign inside the marker | `var(--text-on-highlight)` |
| `--skill-active` | The "Active" label of a focus skill in the skills window | `var(--success)` |
| `--skill-active-surface` | The row of that skill | `var(--success-surface)` |
| `--speech-bubble` | A speech bubble | `color-mix(in srgb, var(--overlay) 82%, transparent)` |
| `--speech-text` | Its text | `var(--text-on-overlay)` |
| `--target-ring` | The ring under the target | `#fff3b0` |
| `--target-ring-attacking` | The ring while attacking it | `#ff6b5e` |
| `--walk-marker` | The mark where a tap sends the player | `#ffffff` |
| `--walk-marker-refused` | The walk marker crossed out, where no path leads | `#ff6b5e` |
| `--floor-item` | A floor item that has no icon | `#e8c36a` |
| `--night` | The night over the map and the minimap at full night: a translucent color, its opacity how dark (see [features](features.md#night-lights-and-weather)) | `rgb(10 10 60 / 0.41)` |
| `--night-light` | The faint tint at the middle of a light at night, at this opacity; a light may bring its own color, drawn at this opacity | `rgb(255 176 96 / 0.22)` |
| `--rain` | The rain's streaks and splashes | `rgb(214 226 242 / 0.6)` |
| `--rain-shade` | The darker light of heavy rain, at this opacity (rain: half of it) | `rgb(16 26 44 / 0.18)` |
| `--fog` | The fog's banks | `#e2e8ee` |
| `--item-sparkle` | The item sparkle: the twinkle over a floor item, where the game has lively floor items | `#fffbe3` |
| `--butterfly` | A butterfly's wings, where the game has ambient life | `#f6f1c9` |
| `--butterfly-other` | The wings of the butterflies of the other color (about half of them) | `#f0a55c` |
| `--butterfly-body` | A butterfly's body | `#3a3026` |
| `--being-placeholder` | A being whose sprite has not loaded | `#4d7fd1` |
| `--being-placeholder-monster` | A monster whose sprite has not loaded | `#c25a4a` |
| `--minimap-npc` | An NPC on the minimap | `#ffd34d` |
| `--minimap-monster` | A monster on the minimap | `#ff6b5e` |
| `--minimap-player` | Another player on the minimap | `#7fd4ff` |
| `--minimap-self` | The local player on the minimap | `#ffffff` |
| `--minimap-party` | A party member on the minimap (the party dot) | `var(--name-party)` |
| `--minimap-portal` | A portal sign on the minimap | `#c58cff` |
| `--minimap-landmark` | A landmark sign on the minimap, where the landmark has no icon | `#ffb347` |
| `--minimap-name` | A landmark's name on the enlarged minimap (outlined in `--name-outline`) | `#ffffff` |
| `--damage-hit-by-local-player` | Floating text: the local player's hit on a monster (the Mana client's colors, userpalette.cpp) | `#00ff00` |
| `--damage-hit-by-other` | Another player's hit on a monster | `#0064ff` |
| `--damage-hit-on-player` | A hit on a player | `#ff3232` |
| `--damage-critical` | A critical: a color, or `rainbow` (the hues go round while it rises) | `rainbow` |
| `--damage-dodge` | A dodge: a color, or `rainbow` | `rainbow` |
| `--damage-miss-by-local-player` | The local player's miss | `#00ffa6` |
| `--damage-miss` | Anyone else's miss | `#ffff00` |

**Type, shapes and shadows**

| Variable | Role | Default |
|---|---|---|
| `--font-ui` | The base font: the canvas's texts (names, speech bubbles, blows' numbers, the minimap's names) and the HUD's small figures and badges (HP, the stat points' badge, the party list, the PvP sign, a key's cap) | `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif` |
| `--font-display` | The titles of the first screens | `var(--font-ui)` |
| `--font-title` | A window's title (and the dialog's speaker) and a section's title | `var(--font-ui)` |
| `--font-body` | What windows, dialogs, notices and the chat say, labels and help texts included | `var(--font-ui)` |
| `--font-button` | Buttons, the HUD's and the windows' alike | `var(--font-ui)` |
| `--font-size-body` | The body's size | `16px` |
| `--font-weight-body` | The body's weight | `400` |
| `--line-height-body` | The body's line height | `1.4` |
| `--font-size-title` | A window's title | `15px` |
| `--font-weight-title` | A window's title | `700` |
| `--font-size-section` | A section's title (the settings' groups, the storage's two lists, a trade offer, the spells) | `14px` |
| `--font-weight-section` | A section's title | `700` |
| `--font-weight-label` | A setting's name, a form's labels | `600` |
| `--font-weight-button` | Buttons | `600` |
| `--font-weight-strong` | Bold within a text (a text code's bold): heavier than the body's weight | `700` |
| `--font-size-help` | Help under a setting | `13px` |
| `--radius-small` | Text fields, item slots, HUD chips, chat lines | `8px` |
| `--radius` | Buttons, cards, the minimap, boxes on panels | `10px` |
| `--radius-large` | Windows, the dialog, the bag, the shop, the trade, the storage | `14px` |
| `--radius-panel` | The forms of the first screens | `14px` |
| `--shadow` | The shadow of windows and forms | `0 6px 24px rgb(0 0 0 / 35%)` |

The variables `--panel-fill`, `--raised-fill` and `--hud-fill` are each role's color with its texture over it,
and `--panel-padding` a window's padding less its border picture, made of the variables above, as are
`--window-padding-top` and `--window-padding-side`, a window's padding at its top and sides, which its title bar
spans to stay at the very top of the window while the rest scrolls (a window that differs sets its own); a theme
leaves them alone. `--thumb-size`, `--combat-items-size`, `--ring-button-width` and `--ring-button-height` are the thumb button's, the
combat items button's and the ring buttons' sizes, part of the layout (the code places the ring buttons by them). The variables `--safe-top`, `--safe-bottom`, `--safe-left` and `--safe-right` (the phone's safe areas), `--hud-left`, `--hud-right` and `--hud-bottom` (how far the HUD keeps from the screen's edges, made of them) `--carried-count-foot` (where the HUD's carried count ends while a pick-up flight shows it: the notices go under it on a narrow screen) and `--cards-top` (where the trade
request and the party invitation go, which the code sets as the party list grows) are part of the layout, not of
a theme.

## Fonts

A game may bring its own fonts: files of its folder that its game file names under family names (`fonts`, see
[the game file](game-file.md)), which its theme gives to the font roles. A theme cannot load a font itself (no
`@font-face`: no at-rule is taken), only name one:

```css
:root {
  --font-title: "Pixel Sans", var(--font-ui);
  --font-button: "Pixel Sans", var(--font-ui);
  --font-display: "Pixel Sans", var(--font-ui);
  --font-body: "Round Sans", var(--font-ui);
  --font-size-body: 16px;
  --font-weight-body: 600;
  --line-height-body: 1.6;
}
```

- **Always a list ending in `var(--font-ui)`:** a font that does not load (a file missing, a slow network past 3
  s) leaves its texts in the next one, never in a browser's default serif.
- **Loaded before the first screen:** the client loads the game's fonts while its theme's sheet loads and waits
  for both (the fonts 3 s at most) before the login form shows, so no text changes its size once on screen; one that comes later is used as it arrives.
- **What stays in `--font-ui`:** the texts drawn on the canvas (the beings' names, speech bubbles, the numbers of
  blows, the minimap's names), which are drawn at sizes a pixel font is not made for, and the HUD's small figures
  and badges (11 to 13 px). A game that wants its pixel font there too sets `--font-ui` to it.
- **A pixel font** is drawn sharp at whole multiples of its grid (Pixelify Sans, for one, at 16 or 22 px for a
  title; a button's text is 16 px): give titles and buttons sizes it was made for, and the body a font made for
  reading. Larger body text and line height make the windows taller: the client's windows scroll, and the smoke
  test's `fonts` step checks that the settings window in Spanish, the longest of its texts, fits a phone, a phone
  held sideways and a computer.
- **The neutral look** is the system's font in every role, at the sizes of the table above.

## Pictures

A theme may lay pictures over the surfaces: a **texture**, repeated edge to edge behind the panels, behind what is
raised on them and behind the HUD pieces, and a **border picture** around the panels and around the HUD pieces.
In the neutral look there is none, and nothing else changes when a theme gives them: the client keeps its
controls, its colors and its layout; the pictures only dress them.

- **Where the files go.** In the game's folder, beside the theme's sheet; the sheet names them relative to
  itself (`url("wood.png")`). The client makes each address whole from the sheet's own when the sheet loads,
  because a `url()` in a variable is otherwise read where the variable is used, which browsers do not agree on.
- **A texture** is a picture that repeats both ways without a seam (its left edge goes on into its right, its top
  into its bottom). It is drawn at a whole multiple of its size (`--surface-texture-size: 128px 64px` for a
  picture of 64 x 32 drawn at twice), with `--texture-rendering: pixelated`, so that its pixels stay sharp
  squares; a phone of 3 device pixels per CSS pixel then draws each of the picture's pixels as 6 x 6. Where the
  picture is translucent, the role's color shows through. A pressed or selected control shows its flat color
  (`--surface-pressed`, `--surface-selected`, `--hud-surface-pressed`): the change is what tells it.
- **A border picture** is a square picture cut in nine at its slice (`border-image-slice`): the four corners are
  drawn as they are, the four sides are stretched along the edges (`--…-border-repeat: stretch`; draw sides that
  are the same along their length), and the middle is left out, so the texture shows there. It is drawn
  `--…-border-width` wide: the slice times the scale (a picture of 18 x 18 cut at 6, at twice: `12px`). On a
  panel it takes the place of the panel's padding (12 to 24 px) down to a gap of 6 px (8 on the forms of the
  first screens) left between it and what the panel holds, so a narrow phone loses little width; past that the
  panel grows (the license notice, the news and the install steps have no padding and grow by it; the companion panel keeps its size and leaves its page that much less). A HUD piece draws it over its own edge, so the HUD's places do not move; what a piece holds (the minimap's map, the player card's bars, a shortcut's icon) keeps clear of it, inside a padding at least as wide (a shortcut's icon of 32 px fits up to 7 px). The panels'
  `--radius-large` and `--radius-panel` round only the texture, never the picture: a theme with a border
  picture sets them to its corners (`0px` for square ones).
- **Readability.** Every color written on a texture keeps **4.5:1 with the texture's average color and 3:1 with
  every pixel of it**, its grain and its seams too: `--text`, `--text-secondary`, `--text-muted`,
  `--accent-strong` (titles, prices), `--danger`, `--text-link`, `--price-unaffordable` and the ten
  `--text-code-N` on the panels' texture, `--text`, `--text-secondary` and `--text-muted` on the raised one,
  `--text-on-hud` on the HUD's; and `--focus-ring` 3:1 with every pixel of the panels' texture. A light wood thus
  wants dark text and the text codes darkened further than the neutral look's (the smoke test's `theme pictures`
  step measures all of it with the test world's theme). Keep the grain soft: a texture whose darkest and
  lightest pixels are far apart fails these.
- **Under a raised control's line.** What is raised on a panel keeps its line of `--border` and has no border
  picture: its fill (color and texture) goes under that line, so a translucent `--border` shows the fill, not the
  panel. A panel's fill stops inside its border, where its border picture goes.
- **On a phone.** Keep the pictures small (a texture of a few hundred bytes to a few KiB, 64 x 32 or so): they
  are decoded once and repeated by the browser; nothing is drawn again while playing but a HUD piece whose
  figures change.

The test world's theme (`test-world/game/theme.css`, pictures drawn by `test-world/generate.py`) is an example:
light wood in horizontal planks, the same texture on the panels and the HUD, a lighter one raised, a border
picture of 18 x 18 cut at 6 for the panels and one of 9 x 9 cut at 3, drawn at its own size, for the HUD.

**To try by hand on a device** (the smoke test's headless Chromium cannot show these):

- Safari on an iPhone or an iPad, and on a Mac: the textures and border pictures drawn with their pixels sharp
  (`image-rendering: pixelated` on `background-image` and on `border-image`; Safari has had it for a long time
  on images, and a smoothed or blurred texture means it is not applied there), the border picture's corners and
  sides in place, and the pictures found at all (the theme's addresses made whole from the sheet's).
- A phone of a ratio that is not whole (an Android phone of 2.625 device pixels per CSS pixel): the texture's
  pixels may come out of unequal sizes; say whether it shows.
- A light theme's text over the textures, in daylight, on the phone's own screen.
