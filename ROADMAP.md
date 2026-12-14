# Roadmap

What manantial still lacks to do everything the Mana client does against a tmwAthena server, by priority, and
the limits known today. The row-by-row comparison, with the Mana client's code and the packets of each feature,
is in [docs/mana-comparison.md](docs/mana-comparison.md); what the client already does, in
[docs/features.md](docs/features.md).

Each point says what it is and, where known, which packets it needs and where the Mana client does it (paths
under its `src/`). Nothing here has a date.

## 1. What games of The Mana World's kind use

Without these a game built on the base data cannot be played whole.

- **Servers beyond the deployment's own.** A deployment lists the servers of its game and the player chooses
  among them, and among a server's game worlds. Still missing, of what the Mana client has
  (`gui/serverdialog.cpp`): a downloaded public list and a server the player adds. Both meet the browser's
  condition, that every server needs a WebSocket bridge the page is allowed to reach, and a server of another
  game would also need its own game file, theme and client data, which a page loads once. Also missing: client
  data on another origin than the page's, and a real second char server in the test world (the smoke test
  feeds the login answer).
- **The bag's missing parts.** Bars of weight and of free slots, a search box, and dropping an amount in
  between one and all (`gui/itemamountwindow.cpp`).
- **Stats at character creation.** The Mana client lets the player distribute 30 points among the six stats;
  here every character starts with the game file's `startingStats` (`gui/charcreatedialog.cpp`,
  `CMSG_CHAR_CREATE`).
- **Item prompt in a dialog.** A script that asks for items (`requestitem`; two uses in the base data) gets no
  answer. `SMSG_NPC_COMMAND`, `CMSG_NPC_STR_RESPONSE`; `gui/npcdialog.cpp` `itemRequest`.

## 2. What makes playing more comfortable

- **Moving shortcuts on the bar.** The Mana client drags a shortcut from one place to another and off the bar;
  here a shortcut changes place by being put again where the player chooses (the place choice, or an item dragged
  from the bag), and leaves from the bag or the skills window (`gui/shortcutcontainer.cpp`,
  `itemshortcutcontainer.cpp` `mouseDragged`, `mouseReleased`).

- **Following another player.** Neither client has it; on a phone, where walking is tapping, a "follow" in the
  player menu would save many taps. It needs no packet beyond the walk.
- **Parties, the rest.** Passing the leadership on (tmwAthena has it only as an administrator's command); a
  sound or a mark for a party line that arrives with the chat closed; a party member on another map said on
  the enlarged minimap, or a map of the maps.
- **The enlarged minimap, the rest.** Where a portal leads (its `dest_map`, and that map's name, would need the
  other map's file); following the local player as it walks while it shows.
- **Death, the rest.** A dead player cannot be tapped (no player menu on it: whispering to it goes through the
  chat); the Mana client's 27 phrases are one here; nothing counts down or respawns by itself.
- **Chat.** Degrees of ignoring and friends (`playerrelations.cpp`), Page Up and Page Down to scroll, links to
  an address in a dialog or the chat (the Mana client asks before opening one, as the news notice does here), a
  whisper tab's own commands (`/close`, and `/ignore` alone for its player), and the commands not there yet:
  `/where`, `/query`, `/away`, `/present`, `/toggle`, `/record`. (Tabs, item and monster links and painted chat
  lines are done: features.md, "Chat tabs" and "Item links".)
- **Emote shortcuts that can be changed** (the Mana client's `F12` window, `emoteshortcut.cpp`), and keys that
  can be changed at all (`gui/setup_keyboard.cpp`).
- **Outfits, the rest.** The Mana client's Right Alt with a number, which copies that outfit into the one shown:
  Alt with a number is an emote here, so it would need another key.
- **A key to refuse every trade request** (`R` in the Mana client).
- **An amount that can be written in the trade window and the shop**, as in the storage window, whose field
  brings what is typed within what can be moved: those two have `−`, `+` and a button for all of it.
- **More settings.** A volume for notifications, how many ambient layers to draw, turning map effects and
  portal markers off (the Mana client has all of them).
- **The target's animated cursor** in three sizes and two colors (`actorsprite.cpp` `loadTargetCursor`).
- **Bouncing damage text**, and the damage a monster took added up beside its name.
- **The gender mark by a name.** The Mana client's "Show gender" setting adds ♀ or ♂ after a player's name
  (`being.cpp` `updateName`); here nothing marks it. Choosing a gender is not the client's to offer: the
  protocol has no field for it at character creation and the server ignores a new account's; a script of the
  game gives it.
- **The HUD, the next stages.** The mouse HUD is done (the pointer mode, the left and right clicks, key badges
  and HUD tips). Next the settings and the feedback items asked for. More for the rings: "Follow" a player (neither client has it), a friend list, "name
  to chat", a profile beyond the player menu. A joystick on screen, which would bring back the fan's sense.
- **Game controller** (`joystick.cpp`), to explore after the phone's ring and fan of shortcuts, which a
  controller would reuse (the right stick choosing in the ring). Browsers read it through the Gamepad API (Safari on
  iPhone and iPad with Xbox, PlayStation and MFi controllers, Chrome, Firefox), polled every frame. In stages:
  walking with the left stick or the pad (as the keys walk, with a dead zone) and the main actions (attack or talk
  to the target, cancel, pick up, sit, change target, zoom, the minimap, the shortcuts through a held shoulder
  button); then every window walked with the pad, a visible focus, one button to choose and one to go back (the
  bag, equipment, shop, trade, storage, skills, settings, a dialog's choices, the enlarged minimap); last, buttons
  that can be changed, the controller's own button marks in the texts, and vibration where the browser has it.
  Writing in the chat stays the device's keyboard. The tests can feed a controller's state; the feel of a real one
  is tried on a device.
- **Theme pictures, the rest.** A theme dresses three roles (panels, what is raised on them, HUD pieces) with a
  texture and two with a border picture; the Mana client's themes have a picture per kind of control and per state
  (hovered, pressed, disabled, focused: `resources/theme.cpp`), which a game might want for its buttons, tabs and
  bars. The action buttons (attack, pick up) and the chat keep their flat colors.
- **Deleting the account**, which the Mana client offers beside the password change.

## 3. What a browser client needs and the Mana client never had

- **Packed client data.** It asks for each file separately; it does not read the Mana client's `.zip` update
  files, and it has no service worker to keep the data for a later visit or for a poor network.
- **Install steps for more browsers.** The install card offers Chromium's install prompt and the steps of an
  iPhone's or an iPad's browsers; Firefox on Android (its menu's "Add app to Home screen", whose words change
  between versions) and a Mac's Safari ("Add to Dock", only from macOS Sonoma on, which the page cannot tell) get
  nothing until their steps can be said for sure.
- **Notifications.** They need `https://`, a service worker and a separate service that sends them, because
  tmwAthena generates none.
- **Translated base data.** The names and descriptions of the base's items, monsters and NPCs appear as they
  come, in English, whatever the language of the game file.
- **Chat history kept between visits.** Only the whisper tabs come back (the kept whispers); the general and
  party tabs are lost with the page.
- **Companion pages, what is left.** Done (features.md, "Companion pages"): a link of an NPC's line opens a page
  of the game's in the companion panel, apart from the client. Still to come: trying the panel on real phones
  (the phone's keyboard over a page's field, a phone's back); the game's look handed to the page; companion links in a quest's text and in the news; an `http` address in an NPC's line
  opened through the link question, as the news does.
- **Ambient sound per map**, if a game wants it: neither client has it.
- **Night, lights and weather, what is left.** Done (features.md, "Night, lights and weather"); still to come:
  trying them on real phones; lights for a map's fire effects and glowing particles; weather that does more than
  show (sound of rain, a script or NPC that reacts); snow and wind. After a measurement on real phones: the
  sky on a canvas of its own over the map's, so the browser's compositor lays it over the map instead of the
  page copying it into the map's canvas every frame.

- **Lively floor items and ambient life, what is left.** Done (features.md, "Lively floor items and ambient
  life"); still to come: trying them on real phones (the flight's pace, the carried count beside the coins on a
  narrow phone and whether its name is missed where it has no room, the butterflies' size); a drop arc that starts at the monster or the player the item came from
  (the server does not say it: it would be guessed from who stands a tile away); more kinds of ambient life, each
  measured before it is offered.
  Known and left as they are: with two pick-ups asked for two floor items of the same item and amount, when the
  server ignores the first and grants the second, what came is held under the first and the yes finds nothing
  held, so the notice says it 400 ms later, without a flight (nothing is lost or said twice; `world.js`,
  `_holdPickUpNotice` and `_pickUpGranted`); the carried count takes its corner for free when any piece of the HUD is
  under it, as the carried count itself takes no tap and the page looks through it (`main.js`, `showCarriedCount`: no
  other piece is in that row today); and `tools/validate.py --game` does not check a game file's `livelyItems`
  nor `ambientLife` (nor `dayNight`): what is wrong in them is only warned about in the console.

## 4. The repository itself

- **A quest in the test world.** The smoke test only opens the quests window; a quest needs client data of the
  test world's own (a quests file), which it avoids today.
- **Starting the test world with one command.** Today the three servers, the bridge and the file server are
  started by hand, as `test-world/README.md` describes; a script, or containers, would do it.
- **A sound converter.** `soundFallback` lets a game serve its sounds in a second format for browsers without
  Ogg Vorbis, but the conversion is left to the game.
- **Combat items, what is left.** Done (features.md, "The combat items button"); still to come: trying them on
  real phones (whether the button is found in the middle of a fight and its place beside the thumb button suits
  the thumb, the fade, a strip's buttons under a real finger), and with them whether 5 s after the last blow is
  the right time. Known and left as they are: the strip keeps clear of every piece of the HUD but the chat log,
  whose long lines it may cover at their end while it is open; item healing marks only the items whose client
  data names the HP they give, since the server tells that a healing is under way and not which item gave it, and
  mana given little by little is not told at all; on a phone 375 px wide the button stands 2 px under the fifth
  place of a full shortcut bar, without touching it; and `tools/validate.py --game` does not check the names of a
  game file's `hud.icons`: one the client does not know is only warned about in the console.

- **A shorter smoke test.** A full run takes about 39 minutes on a Raspberry Pi 5 (174 steps), about 30
  with `--quick`, and a group of steps (`--group`) one or two. What is left: the page's own work driven through
  DevTools (a question to a page in the game waits some 2 to 10 ms for its frame: some 50 000 of them, so asking
  once for what a step now asks in several questions would shorten it), the client's own waits (the 6 s it leaves
  between two logins of a password change, which a test API to shorten them where the login server does not pace
  would cut), and the settling pauses of a third of a second between taps, each of which wants its reason found
  before it goes.
- **A build step for other web servers.** `serve.py` gives the client versioned addresses as it serves it; a
  deployment behind another web server gets none, and a device that keeps files without asking again (an
  iPhone's home screen app) may keep running the old client. A tool that writes the versioned page, the
  `v/<version>/` folder and the `version` file once would give those the same ([Deploying](docs/deploying.md#updates-and-the-browsers-cache)).
- **Measures on real phones.** The memory the map chunks take, the sound fallback's decoding and the keys a
  browser keeps for itself were measured only in a headless Chromium.

## Known limits

They are described in [docs/deploying.md](docs/deploying.md): "[Known limits](docs/deploying.md#known-limits)"
(two tabs of one account changing the password at once, among others) and
"[Known server risks](docs/deploying.md#known-server-risks)", which whoever runs a game should know.

Where the client's map and the server's may still part (the client walks beings along the server's own path,
`js/path-search.js`, which needs the same free tiles on both):
- `SMSG_MAP_SET_TILES_TYPE` (tmwAthena's `sendcollision`, `clif_update_collision`; also its automod `autoblock`
  of a sitting player) is read and not applied. The server's own walking does not use it (the server keeps no
  such change: `map_setcell` has no caller), so applying it to the paths followed would part them from the
  server's; a client that should refuse to plan through such tiles, as ManaPlus does, would apply it only to the
  paths it asks for. The server stops a walk into an `autoblock`ed player and puts the walker back with a warp,
  which the client follows.
- The server's step check (`map_getcell`) takes the last column and the last row of a map for walls while its
  path search (`read_gatp`) does not: a path into them is planned and then refused tile by tile. Maps keep a wall
  there; the client follows the path search.
- The collision layer is the one named exactly `Collision` (any case); `tmx_converter.py` takes any layer whose
  name starts with it, and compares gids with their flip flags.

The character creation's name hint knows tmwAthena's default rule (`char_name_letters`, `min_name_length` of 4,
23 letters): a server that changes them in its `char_athena.conf` is not told to the client, which then hints by
the default and still shows the server's refusal.

Not checked: the attack animations specific to each weapon (bow, spear) on a player (a monster drawn with a
player's sprites plays its `attack_bow`) and the pieces of the `misc1` and `misc2` equipment positions. The equipment
choice's differences are checked against facts fed to the client, not against what the server adds (its tables, not
the client data, decide a stat); an item for the necklace or the second ring at once (positions 0x88) is followed by
reading the server, not played. On real devices: a screen reader on the rows of the equipment choice, the item tip
with a real mouse, and Right Ctrl with a number on a computer's browser (a page may take
it, but a browser or a system could keep it), dragging with a touchpad, and dragging by finger on a tablet (a hold
that lifts the item and a finger that scrolls are told apart in a headless browser's emulated touch only; a real
finger trembles, and one that wanders less than 10 px in its first 350 ms still lifts the item, which wants a
check by hand: that a scroll begun slowly is not taken for a hold, and that a hold is not lost to a tremor). The
safe areas on a real iPhone, in Safari and in the installed app: that the map reaches under the status bar and the
home indicator, and that with the status bar style `default` the installed app (iOS 26) fills the screen to its
bottom and takes taps there (simulated only: the safe areas and Safari's sign of the installed app; an app installed
with the old style must be removed from the home screen and added again). The blur iOS 26 lays under its status bar
over a page is the system's, out of the page's reach. The character creation screen on a real phone: the preview
pinned while the choices scroll, and the name field over the on-screen keyboard (where the preview lets go); the
walk in place on a slow phone; a screen reader on the hair style samples and hair color swatches.
