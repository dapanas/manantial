# The game file

manantial is an engine: the name, the texts, the icons and the colors of a game come from that game's own folder,
which the file server takes with `--game FOLDER`. This page describes `game.json`, the file the client reads from
it. An example is in [`test-world/game/`](../test-world/game/).

The client asks for `game.json` at startup (it is optional). The development server serves it with
`--game FOLDER`:

| Field | Used for |
|---|---|
| `name`, `shortName`, `description` | The page title, the login screen and the name of the installed app |
| `language` | `es` or `en` (`languages/*.js`); without it, the client speaks English. `?lang=en` in the address forces a language, for testing |
| `texts` | Any text of the client replaced by its key: `{"game.respawn": "Back to the village"}` |
| `themeColor`, `icons` | The browser bar color and the app icons (paths inside the game's folder) |
| `style` | The game's theme: a style sheet inside the game's folder (served under `game/`) that only redefines theme variables (see [Theme](theme.md)), with the pictures it names (textures and border pictures, `url("…")` relative to the sheet) beside it in that folder. The login screen waits for it, so it never shows the neutral look first; `?theme=none` in the address leaves it out, for testing |
| `soundFallback` | `m4a` or `mp3`: where a browser cannot play Ogg Vorbis (Safari before 18.4, on iPhone, iPad and Mac), the client asks for the same sound files with this extension instead, which the game must then serve beside the `.ogg` ones (same path, other extension). The client decides by asking the browser: `canPlayType()` for Ogg Vorbis and for this format, and then the decoding itself (a browser that says it plays Ogg Vorbis but fails to decode one that arrived asks for that one with this extension, and switches to it for good once a second, different one fails too: one bad file is no proof). Without it, or where the browser plays neither, the client stays silent and the settings window says so |
| `news` | The game's news file: a path inside the game's folder (served under `game/`), plain text (`text/plain`, UTF-8) in the Mana client's `news.txt` format: a row per line, [text codes](features.md) for colors, bold and links (`@@https://example.org/|label@@`), a line with only a space for an empty row, `---` for a separator. It is shown between the login and the character selection whenever its text changed since the browser's player last saw it, and from the "News" link afterwards; at most 64 KiB, 400 rows. Without it the client looks for `news.txt` at the update host the login server announces, if any, which must allow other sites to read it (see [Deploying](deploying.md#news)) |
| `updateHostNews` | `false`: the news is never read from the update host a server announces (see [Deploying](deploying.md#news)); only a news file named here or in `/config.json` is. Without it, the update host is asked when no news file is named |
| `sourceUrl` | The public address of the client's source as the game runs it (a repository, a page), shown in the license notice; only `http://` or `https://`. Without it the notice links to manantial's own repository, which is right only for an unmodified client (see [Deploying](deploying.md#license)) |
| `credits` | The game's own credit lines for the license notice, in its order: each a text, or `{"text": …, "url": …}` with an `http(s)` address (the attribution its map data or its art needs, the license of the game's content, …) |
| `chatMaxLine` | The server's `chat_maxline` (its `battle_athena.conf`), a whole number from 30 to 512, so that chat lines as long as the server takes can be sent: with 255, a map line holds 227 bytes and a whisper or a party line 253; with 512, 484 each (see [features](features.md), "Line length"). Without it, 255, tmwAthena's default and safe on any server: a line the server would drop and report to its administrators is never sent |
| `viewRange` | The server's `area_size` (its `battle_athena.conf`): how many tiles from a player, each way, the server tells it of beings and floor items. A whole number from 5 to 40; without it, or if it does not meet that, 14, tmwAthena's default. The server never tells the client, which needs it to know how far the player may zoom out: no further than half the screen's long side showing that many tiles around the player (see [features](features.md), "Zoom"). With 20, a phone of 1170 x 2532 real pixels zooms out a step. A server of the deployment with another one says it in its entry of `/config.json` (see [Deploying](deploying.md)), which wins. **A larger range costs memory**: the canvases of the map kept follow the view, about 32 MiB on that phone at its automatic zoom, 48 MiB at a zoom of 2 (a range of 20), 88 MiB at a zoom of 1 (a range of 40), never over 128 MiB |
| `landmarks` | The named places of the game's maps, shown on the minimap (their sign) and on the enlarged minimap (their sign and name; a touch on one says its name and how many tiles away it is): `{"map name": [{"x": 442, "y": 414, "name": "Main square", "icon": "icons/square.png"}, …], …}`, by the map's name as the server knows it (its file name without `.tmx`). `x` and `y` are a tile of that map (whole numbers from 0), `name` the text shown (in the game's language), and `icon`, optional, a picture inside the game's folder (served under `game/`; `.png`, `.webp`, `.gif` or `.svg`), drawn 7 and 14 CSS pixels wide; without it the sign is a rounded square in `--minimap-landmark`. An entry without a name, or without whole `x` and `y`, is left out, and so is one outside its map once that map is played, and an icon that is no such path, each with a warning in the console. Names are laid out in this order: where two would cover each other, the first keeps its room |
| `startingStats` | The stats a new character starts with, in the server's order (strength, agility, vitality, intelligence, dexterity, luck): six whole numbers from 1 to 9 that add up to 30. Without it, or if it does not meet that, `[9, 5, 5, 1, 9, 1]` |

Every text the player sees comes from `languages/es.js` or `languages/en.js` through `t('key')` (`js/texts.js`);
in the page, through the attributes `data-t`, `data-t-aria` and `data-t-placeholder`. A new text is added in both
languages. The client's Spanish is neutral (it addresses the player as "tú"); a game that wants a regional
form replaces those texts from its game file.

The client says death plainly, the same in both languages ("You died.", "Respawn"). A game that tells it another
way (a faint, a return to the village) rewords these keys in `texts`: `game.dead`, `game.respawn`,
`game.respawnAsk`, `game.respawnConfirm`, `game.deadCannot`, `bag.dead`, `party.dead`, `trade.declinedDead`,
`trade.cancelledDead` and `storage.closedDead`.
