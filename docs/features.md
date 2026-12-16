# What the client does

Every feature of the client, with what it follows of the Mana client, what the server sends for it and what was
measured. What is still missing is in the [roadmap](../ROADMAP.md); the comparison with the Mana client, feature
by feature, in [mana-comparison.md](mana-comparison.md).

Contents: [Narrow phones and wide screens](#narrow-phones-and-wide-screens), [Losing the connection](#losing-the-connection), [What it does](#what-it-does), [Keys](#keys).

## Narrow phones and wide screens

A design rule: what cannot be placed well and usably on a narrow phone (a phone held upright, narrower than the
700 CSS pixels at which the page's layout changes: `style.css`'s `min-width: 700px`, `WIDE_SCREEN` in
`js/main.js`) is left to wide screens (a computer, a tablet, a phone held sideways), never squeezed in. What a
narrow phone does without:

- The shortcut bar's places 6 to 12: it shows the first five, and the other seven keep their shortcuts for a
  wide screen. The place choice offers only the places on screen.
- The bag beside the equipment window or the outfits window: on a narrow phone, and on a phone held sideways
  (too low for both, unless it has a mouse), each takes the other's place.
- Dragging: with a finger only where the bag has room beside the equipment window (a tablet); there is nothing
  to drag onto on a phone, where taps do all of it and a finger that moves scrolls.

What is basic stays on the phone, laid out to fit: the equipment window is a compact grid beside the local player
there, smaller still on the narrowest phones (under 360 px: boxes of 44 px and a column of 72 px for it, so it fits 320 px).
The character creation screen keeps its preview pinned at the top while the choices scroll under it, and its hair
style samples in two rows that scroll sideways; a wide screen puts the preview beside the choices and the samples
in a grid.
Whatever changes the screen (a phone turned, a window resized) decides again what shows: the bar's places, the
bag beside a window.


## Losing the connection

What the client has to deal with: a connection to the map server may close, and it may also go silent without
closing (a phone that changed network, a proxy that stalled), which a browser takes minutes to notice. The
server keeps that character in the game for up to 5 minutes (`STALL_TIMEOUT`) and refuses the account meanwhile.

What the client does (`js/reconnection.js`, `World.probe()`, "lost connection and reconnection" in `js/main.js`):

- **Noticing.** A close that the client did not ask for, an `SMSG_CONNECTION_PROBLEM` during play, or a
  connection that does not answer: the client pings every 10 s, and after 25 s without a byte, or at once when
  the page comes back (`visibilitychange`, `pageshow`, the browser's `online`), it pings and gives the server 5 s
  to answer.
- **Telling.** An overlay over the game says the connection was lost; the game takes no action (keys, touches,
  chat) and the dialog, the shop, the attack and any walk under way are dropped, since the server forgot them.
- **Coming back.** The client logs in again by itself with the account of the session, which it keeps only in
  memory (never in the browser's storage nor in the address; forgotten on going to the login screen), and
  enters with the same character where the server puts it. Going to the login screen also stops any login of
  the session under way (this one, a change of character's, the character selection's, the login form's): its
  waits end at once and nothing more is sent (`leaving` in `js/main.js`, `Cancelled` in `js/session.js`). Five attempts, after about 1, 3, 6, 12 and 24 s (about
  45 s; each wait varies at random by up to 30 % either way, as the "server busy" wait of the login does, so
  that after a server restart the clients do not all knock at once); the overlay counts them, says what each is doing and offers "Try now". When they run out it says why
  and offers "Try again" (a new round) and "Go to login". Coming back to the page while it waits tries at once.
  The chat history and the shortcut bar survive; the map, beings and inventory come again from the server
  (the inventory is emptied first: the server sends no list when it would be empty). A character that was
  dead comes back alive at its save point, as the server saves it on leaving (`pc_makesavestatus`).
- **Held connections.** A connection to the login, char or map server (a login from the login screen, a
  reconnection, a change of character) that is still opening 3.5 s after it was asked for is closed and opened
  again by the client, once, within the same 12 s a connection always had to open: the fresh one gets all that
  is left (8.5 s), so a handshake that is only slow still gets through if it takes up to about 8.5 s; only then
  does the login say that the server did not answer in time. One that takes between about 8.5 and 12 s, which
  opened before, now fails: the price, accepted, of not losing a login to a held handshake. A server check opens one connection only, in its own 5 s.
  Seen from a phone now and then: a handshake that reached the bridge only at the moment the client gave the
  connection up, while the servers answered at once whatever reached them, cost a login 12 s and an error, and
  some seconds of "entering" when it ended sooner. Nothing travels on a connection before it opens, so the fresh
  one carries the same login ids: each server spends them only when a connection presents them. The char server
  keeps the login server's ids until a connection sends `0x0065` (`tmwa/src/char/char.cpp`, its `auth_fifo`
  entry is spent there); for the map server the char server's entry is spent when the map server asks about a
  connection (`0x2afc`), which it does only after that connection sent `0x0072`, and the map server's own
  `auth_fifo` entry is spent on `0x0072` too (`tmwa/src/map/clif.cpp`, `clif_parse_WantToConnection`). Each one
  opened again goes to the diagnostics log ("char: open held 3502 ms, opening again"), and the file server's
  pass-through log says when each handshake reached it ([Deploying](deploying.md#what-the-file-server-passes-on-and-to-whom)).
- **Earlier session.** If the server still holds the account in the game, it refuses the entry with
  `SMSG_CONNECTION_PROBLEM` code 2 and lets go of the earlier session 5 s later; each entry before that starts
  the 5 s over. The client waits 7 to 9 s and goes in again (up to 3 times per attempt), saying only that the earlier
  session is closing. The first login from the login screen does the same.
- **Refusal.** A login error of the account (wrong password, banned, expired; not "server full") stops the
  attempts and goes to the login screen with the reason.
- **Another session took the account** (code 2 or 8 during play: someone entered with it elsewhere): no attempt
  by itself, or the two would keep throwing each other out; the overlay says so and offers "Enter again" and
  "Go to login".

The smoke test's `connection lost` step drops the first player's connection both ways (closed underneath, and
silent with the page coming back from the background) and checks all of the above but the refusal and the
other session, which need a second login of the same account.

Why everything goes through the page's own port: a device that reaches the page through a VPN or a forwarded
port may not reach a second port for the bridge at all (seen with a tablet whose connections to the bridge's port
were lost on the way while the page loaded).

## A new version

What the client has to deal with: a page that stays open (a phone's tab, an app on the home screen brought back
after hours) keeps the client it loaded, and some browsers keep the client's files without asking again even when
the page loads anew. The file server gives every version of the client new addresses
([Deploying](deploying.md#updates-and-the-browsers-cache)); the page itself (`js/version.js`, "the client version"
in `js/main.js`) does the rest:

- **The version check.** The page knows the client version it was served with and asks the file server which one
  it serves now: once at the start, whenever the page shows again (`visibilitychange`, a page brought back by
  `pageshow`) and every 5 minutes while it shows; one question at a time, never kept by the browser. A page
  served without a version, or by a server that does not know `version`, never asks.
- **On the login screen with no session** another version reloads the page by itself, as long as nothing there
  would be lost: the user, the password and "I'm new" as the page filled them when the screen showed (whether
  the field has the focus or not), nothing on its status line (a refusal, the reason a session ended), no login
  under way, neither the news notice, the license notice nor the install steps open, nor the browser's install
  prompt out. Otherwise it tries again 10 s later. The game
  world choice, the character selection and the character creation never reload by themselves: the account's
  session is there; the next login screen, or the game's card, takes the new version. It reloads only once
  per version (kept in the tab's `sessionStorage`): if the reload brings back the page it left, as a browser
  that keeps the page itself would, it does not try again, and with that storage blocked it does not reload at all.
- **In the game** it never reloads by itself. The new version card shows, after the other cards: "There is a new
  version. Reload to use it; you will log in again." with "Reload", which loads the page anew (the
  session ends as closing the page would), and "Later", which puts it away until yet another version comes.
  Its buttons take no tap for 500 ms after it shows, since it comes without the player's doing, under a finger
  that may be about to tap the map. When the file server serves the page's own version again (an update taken
  back), the card goes. Play goes on under it, and the windows, the chat and the enlarged minimap cover it as they cover the other cards.
  It is the one card the overlay does not cover: a page back from the background may find, at the same moment,
  another version and the connection lost. While both show, the card is the overlay's first part, over its
  lines and buttons, and the other cards stay under the overlay. "Reload" mends both (the new version, and a
  login from the login screen); "Later" puts the card away and the reconnection goes on behind it as before.
  The card going in or out moves the overlay's lines, so its buttons take no tap for 500 ms then, as the card's
  own. The overlay is centred while it fits and scrolls from its top when it does not, clear of a phone's safe
  areas; the card keeps the keyboard's focus as it moves.
- **Saying which.** The diagnostics' start line carries `client version <version>` (or `none`), and the log
  notes the version a check found and each reload.

The Mana client has nothing like it: it is installed, and its updater downloads only the game's data.

## What it does

- Login and creation of an account. The login form asks only for the user and the password; "I'm new" creates
  the account, whose password needs 8 characters or more (`NEW_PASSWORD_MIN` in `js/session.js`; a shorter one is
  refused on the screen before anything is sent). Logging in to an account that exists takes 4 or more, as the
  server does: older accounts have short passwords. No password field cuts what is typed or filled in: one of
  more than 23 bytes (the server's limit) is refused in words before anything is sent, with the new-password
  rules for a new account and a password change, and with its own words at a login (a password manager may
  fill one saved for another place).
- Several servers of one game, when the deployment lists them (`servers` in `/config.json`; see
  [Deploying](deploying.md#several-servers)). The login screen then carries the server choice above the user
  and the password: one option per server with its name, the description of the chosen one under the list, and
  "Check again". It is a group of radio buttons: a tap picks one (each option is 48 px high), Tab reaches the
  chosen one and the arrows move the choice. The browser remembers the last server chosen, by its name
  (`localStorage`), and starts on the first of the list when that one is gone. The "Log in" button stays off
  until the server choice is there, so no password leaves for a server that was not shown. Everything after the login
  belongs to the server chosen: the login and the new account, the character screens, the password change,
  every reconnection, the client data and item index read (a server may have a data folder of its own; what
  was read from another one is dropped), the trade switch, the shortcut bar and the ignored players (kept per
  game host and port). The server changes only on the login screen, and not while a login is under way. Unlike
  the Mana client (`gui/serverdialog.cpp`) there is no downloaded public list and no server typed by the player.
  With one server none of this shows and nothing is asked.
- Whether each server answers. With several servers, each one gets a server check when the login screen appears
  (the page loaded, or a session ended) and when the person presses "Check again": the client opens a connection
  to its login server through its bridge, sends the version request every login starts with
  (`CMSG_SERVER_VERSION_REQUEST`, `0x7530`, which tmwAthena's login server answers to anyone:
  `tmwa/src/login/login.cpp`), waits up to 5 s for `SMSG_SERVER_VERSION_RESPONSE` and closes
  (`checkServer` in `js/session.js`). Beside each name the server state shows as words and a dot: "checking…",
  "online" or "not answering". At most four checks are out at once, a round is never started while one is out,
  and nothing repeats on a timer. A server that does not answer can still be chosen: the login then fails with
  the usual words of a connection that failed ("The server closed the connection (login).", or that it could
  not connect, or did not answer in time).
- Several game worlds. When the login server lists more than one char server for the account it accepted
  (`SMSG_LOGIN_DATA` carries each one's name, address and number of players), the game world choice shows them,
  as the Mana client's world selection does (`gui/worldselectdialog.cpp`): a button per game world with its name
  and how many players are on it; a tap enters it, the arrows move between them and Enter enters, and "Back"
  (or Escape) returns to the login screen and forgets the account. A session asks once: a reconnection, a login
  the character selection makes by itself and a change of character go to the game world of that name without
  a question; if the login server no longer lists it, the attempt fails with words and a reconnection tries
  again (a char server that restarts is back on the list shortly). With one game world there is no question,
  whatever its name.
- News. The Mana client shows `news.txt` of the server's update host in its updater window, after the login and
  the choice of a game world and before the character selection (`gui/updaterwindow.cpp`), at every login.
  Here the news is read at every login from the login screen and shown in the news notice at that same point,
  before the char server is asked for the characters (so also for an account with one character, which goes
  past the character selection), only when its text is not the one the browser's player last went on from:
  the browser's storage keeps a mark of that text per server (where storage is blocked, the page does). The
  notice has one button, "Continue", with the focus; Enter and Escape press it; the text scrolls inside the
  notice and the button stays in sight on a phone, sideways and on a computer. Once a session has news, a
  "News" link in the character selection and in the settings shows it again, asking for the file anew (what it
  says by then is shown; if nothing comes, the session's news stays). A reconnection, a login the character
  selection makes by itself and a change of character never read or show news.
  Where it is read from, the first that is named: the news file of the server chosen (`news` of its entry in
  `/config.json`, a path of the page's server), the game's news file (`news` in the
  [game file](game-file.md)), and else `news.txt` at the update host the login server announced
  (`SMSG_UPDATE_HOST`, sent before its answer when its configuration has `update_host`; the host without its
  last slashes, then `/news.txt`, as the Mana client builds it). A news file that is named is the only one
  asked for: if it is not there, there is no news. The game's file is asked for when the login is sent, so it
  is there by the time the login server has answered; the update host's is only known then. The update host is
  another site: its file arrives only if that site lets other pages read it (`Access-Control-Allow-Origin`)
  and, for a page served over `https`, is itself served over `https`. The request carries no credential and no
  referrer.
  The update host's address is the server's choice, and it is the player's browser that asks for it, from the
  player's network: whoever serves it sees the player's own address, which the game server behind its bridge
  does not, and a hostile server could aim the request at a device of the player's network. So the client asks
  only an address that is a plain place on the public web: `http://` or `https://` (`https` when the page is
  served so), with no user, password, query or fragment, and no host of the machine itself or of a private
  network (`localhost`, a name without a dot or under `.local`, `.localhost`, `.internal`, `.lan` or
  `.home.arpa`, and loopback, private, shared, link-local and other non-public addresses written out, in any
  spelling), unless the page itself is served from such a host (a development machine, a game inside a home
  network). A public name that resolves to a private address is not caught: a page cannot know what a name
  resolves to. Redirections are not followed there. And how long the login takes to go on tells the server
  nothing of what the address did: a login waits 1.5 s at most for an update host's news and, when no news
  came of it, exactly 1.5 s whatever the reason (refused at once, silent, another kind of answer), with no
  notice meanwhile; the browser then remembers that the server's update host gave nothing, and the following
  logins do not wait at all: the file is asked for behind the login, and if it gives news after all the "News"
  link shows it and the login after that waits for it again (so news of an update host that takes longer than
  1.5 s is never shown by itself). A deployment that wants none of this turns it off: `"updateHostNews": false`
  in the game file, or in `/config.json` for a server or for all.
  The file is not trusted. No news, without a word and without holding the login: a status that is no success, a
  `Content-Type` that is not `text/plain`, or none (a server that answers every path with its front page), more than
  64 KiB (the read stops there), and a file not whole within 4 s. A news file of the game that takes more than
  400 ms shows the notice meanwhile ("Loading the news…"), whose button gives the read up at once. Of the text, 400 rows are
  shown and 2,000 characters of each. A row is painted by its text codes as a dialog's line (colors, bold, a
  separator; a line of only spaces is an empty row), through text nodes and the client's own elements only:
  markup in the file shows as the text it is.
  Links (`@@address|label@@`): one whose address starts with `http://` or `https://`, that the browser reads
  as such and that has no user or password before its site (`https://bank.example@other.example/` reads as
  the first and leads to the second) is a button; any other (an item's or a monster's id, which shows its name as in a dialog, the
  client data being loaded first when a link needs a name; `javascript:`, `data:`, `ftp:`, a path) shows as
  its label and cannot be tapped. A tap asks first (the link question): the whole address as the browser will
  ask for it, never the label, which may say anything, and the name of its site on a line of its own, with
  "Open" and "Cancel" (the focus on "Cancel"; Escape takes the question back). "Open" opens a new tab with
  `noopener` and `noreferrer`. The Mana client asks the same way ("Open URL?",
  `gui/widgets/itemlinkhandler.cpp`), also for `ftp://`, and shows an item's card for an item's link. "Continue"
  and "Open" take no tap for 500 ms after they come under the finger; on the notice that comes by itself, no
  key either (the Enter that sent the login, pressed again, does not go on from news nobody saw).
  Of the updater window nothing else is kept: its label, progress bar and "Cancel" are about the files it
  downloads, and this client downloads none before playing; its "News could not be downloaded" line is left
  out, since a browser cannot tell a missing file from one it is not allowed to read.
- Several characters per account, as in the Mana client (`gui/charselectdialog.cpp`): the server keeps up to 9
  (`char_slots`). An account with exactly one character goes straight into the game with it; one with several
  gets the character selection: a card per character with its name, level and look (a preview drawn by the same
  code as the beings of the map, with what it wears, whole and sharp: a preview holds 64 map pixels square, more where a
  tall hat, tall hair or a wide piece reaches farther in any frame of the being, so its size holds while it moves,
  enlarged by the most whole pixels of the screen that fit (a canvas pixel to each of the screen's), as in the
  character creation; a selection's preview is 128 CSS px), "Enter", "New character" (the character creation screen,
  in the lowest free character number; its "Back" returns to the selection) and "Delete". Deleting asks for the
  character's name, typed exactly as it is, before the button works. tmwAthena's `CMSG_CHAR_DELETE` carries an
  e-mail that the server no longer reads (`tmwa/src/char/char.cpp`, case `0x68`: it deletes any character of the
  account logged in and checks nothing else), so the client sends none and the typed name is the only
  safeguard, the client's own. The arrows go through the cards and Enter enters. "Change character" in the
  settings window brings the selection back, also with one character (to create another): the map server is
  asked to let the character go (`CMSG_PLAYER_REBOOT` 1, as the Mana client does) and the char server lists the
  characters again with the same login, without the password; if that fails, the client logs in again with
  the password of the session, kept in memory. A server with `prevent_logout` on lets
  nobody leave within 10 s of entering the map or of taking a hit (`canlog_tick`): a notice says so. Leaving
  from the selection, like every way to the login screen, forgets the account: its password, the typed lines,
  who it ignores. "Log out", beside it, goes back to the login screen. A reconnection comes
  back with the character that was being played, never through the selection; if that character was deleted
  meanwhile, it goes to the login screen and says so.
- Changing the password, from the character selection ("Change password"), as in the Mana client, which has it
  there too: tmwAthena takes `CMSG_CHAR_PASSWORD_CHANGE` only on a char server connection it let in (the screen
  keeps one; the game does not), and the char server asks the login server, which checks the current password
  (`tmwa/src/login/login.cpp`, `0x2740`). It asks for the current password and the new one twice; the new one
  follows a new account's rules (`NEW_PASSWORD_MIN` to 23 plain characters), checked on the screen before
  anything is sent, as are two new passwords that differ and a new one equal to the current. Each answer of the
  server is told: done, the current password is wrong, the account was not found, the new one too short for the
  server (which holds its own minimum). Once done, the session's password in memory is the new one: entering, a reconnection and a
  change of character use it. An account with one character reaches it through "Change character" in the
  settings. Escape closes it, from a field or from one of its buttons, and once it closes (also after a change)
  the focus is back on "Change password". The passwords are never logged. When no answer comes for the request (none within 10 s, or the
  connection closed), the server may or may not have changed it: the client closes that connection, so that a
  late answer never meets a later request (an answer already waiting is dropped before each request too: the
  char server sends it to the first connection of the account it finds, which may be another tab's), and
  logs in to find out, with the new password and, if it is refused, 6 s later with the session's own (the login
  server takes one login every 5 s from an address), and 6 s after that with the current one typed when it
  differs from the session's (a mistyped current password then gets a definite "not changed"). The one that
  works stays in memory and the words say whether the password was changed; if none can be checked (offline),
  they say it may or may not have changed and to try the new one, then the current one, at the next login.
- The other password of a change stays in memory as an **untested password** until a login shows which one
  works (`authenticateForm` in `js/session.js`): the previous one after "done", the new one after a refusal, after
  "not changed" (a request that arrives very late still heals) and after "not known". A later change adds its
  own without dropping the earlier one, newest first, up to two (`MAX_UNTESTED`: an answered change and then a
  refused one, either of whose answers may be another tab's; a third would need more doubtful answers in a row,
  and each one costs a refused login 6 s more); a login that shows which password works forgets the rest. Any
  later login of the session (an action on the character selection after the char server closed the
  connection, a reconnection, a change of character that needs a login) that finds the session's password
  refused waits 6 s and tries the untested ones in turn, 6 s apart, keeps the one that works, and says which it was, in words ("the new one", "the previous one",
  never the value): on the character selection's status line, or in a notice in the game when the login was
  the one that entered or came back. After "not known" it says so whichever of the two works. An answer that
  belongs to another tab's change is a known limit (see [Known limits](deploying.md#known-limits)).
- Character creation: an account that has no character (a new one, or one whose character was never created)
  gets the character creation screen after the login: a name, a hair style and a hair color, with a preview made
  of beings like those of the map, dressed and drawn by the same code, with the neutral body the game will draw,
  updated on every change.
  - **The preview**: the big view, the character large, and under it the four direction views (front, left,
    back, right), each whole and enlarged by the most whole pixels of the screen that fit, a canvas pixel to each of
    the screen's; the box they are drawn in holds every frame of standing and walking of every hair style offered
    (its painted pixels, a map pixel of room around), so the size holds while it walks, turns or changes hair: the
    views are drawn once the samples have given that box (it is kept for the next time the screen opens), never
    at one size and then another. Each hair style is measured once, whatever hair color its sample was dressed in,
    so hair colors changed one after another while the samples are dressed still get the box; where the samples
    paint nothing (broken data) the box is the look chosen's own. A sample counts as measured only once its
    dressing really gave it its drawing: one a new hair color took over while it loaded is measured by that one.
    Tapping a direction view turns the big view that way. **Walk** plays the walk in place in all of them, and
    stands them again; it is on when the screen opens, off where the device asks for reduced motion. On a narrow
    phone the preview stays pinned at the top of the screen while the choices scroll under it ("Back" and "Create
    and enter" stay at its foot), and both let go while the name is typed, so that the field stays clear of them
    over the keyboard; on a wide screen (a phone held sideways too) it stands on the left, pinned, and the choices on
    the right.
  - **Hair style samples**: each hair style drawn as the head and shoulders of the character in the hair color
    chosen, with its number; two rows that scroll sideways on a narrow phone, a grid on a wide screen. They are
    dressed a few at a time (6) with a pause between, the one chosen first and then those not measured yet, so the
    screen answers meanwhile whatever the number of hair styles; a new hair color starts them over, and leaving the
    screen or opening it again stops them. The one
    chosen is marked, and its name and place ("Pompadour · 7 of 20") show beside the title; a screen reader hears
    the name and the place of each. **Hair color swatches**: each hair color as the tones of its palette, darkest
    at the bottom; the one chosen is marked and its name shows beside the title. The arrows go from one sample or
    swatch to the next that way on the screen (left and right on to the next row at its end; Home and End to the
    first and the last) and choose it as they go, as radio buttons do; Tab reaches each group at the one chosen.
  - **Names**: a hair style is named as its item of `items/hairsprite` is, a hair color as `itemcolors.xml` names
    it; the language files carry them translated under `hairStyleName.<words>` and `hairColorName.<words>` (the
    name's words in camel case: `hairStyleName.longAndCurly`), and a name they lack shows as the data writes it.
    A hair color named as a placeholder (a name in parentheses: The Mana World's `(free slot)`, 13, the same
    palettes as 0) takes the name of the first color with its palettes.
  - **Surprise me** picks another hair style and another hair color at random.
  - **The name hint**, under the field, while it is typed: how long a name is (4 to 23), how many letters are
    missing, the first letter the server refuses (an accented one with the plain letter to write instead: "é" for
    "e", "ñ" for "n"), that a name has 23 at most, or that it can be used; a name too short is told as wrong only
    once the field was left with it. A screen reader is told the hint when its kind changes, or after a pause in
    the typing (0.9 s), never at every key. The name is read as it is sent, trimmed and with its spaces joined, against
    tmwAthena's rule (`char_name_letters`, `min_name_length`). "Create and enter" takes a tap only for a name the
    server can take; a name already taken is still told by the server on the status line.

  The hair styles and hair colors
  offered are the ones `charcreation.xml` allows (`<hairstyle>` and `<haircolor>`, `min` and `max`) among those
  the client data has; without that file, every hair style of `items/hairsprite` and the hair colors of
  `itemcolors.xml` that belong to the first race. The screen opens on a hair style and a hair color picked at
  random, as in the Mana client. The stats are not distributed: every character starts with the game file's
  `startingStats`. What the server refuses (a name that is taken or not valid, a hair it does not accept)
  shows on the screen, and the person tries again without logging in again.
- Map with layers, collision (free where the server's `.wlk` is, as tmwAthena's `tmx_converter.py` makes it from
  the collision layer: a gid of 0 or the first gid of any tileset; every other gid blocks, air and water as walls)
  and a camera that follows the character, at a whole zoom: the automatic zoom of the
  screen (about eleven tiles along its short side) plus the player's zoom step (see "Zoom" below).
  The camera never leaves the map, and a map smaller than the screen is centred. The smooth camera (a setting, on
  by default) catches up with the local player with a soft delay, as the Mana client's (`gui/viewport.cpp`,
  `Viewport::draw`): every 10 ms it covers a sixteenth of what is left (its `scrollLaziness` of 16, no dead zone),
  whatever the frames last, so while walking it trails by about a tile and ends exactly on the player some 0.8 s
  after it stops. It jumps, without the delay, on entering a map, on a map change (also within the map), after
  a reconnection, when the screen or the zoom changes, and when the player is farther from the middle of the
  screen than half of it. The camera drawn is on a whole pixel of the screen (no shimmering tiles, no seams),
  and everything that goes between the screen and the map (taps, the held finger, the hover card, the map
  effects near the screen, the ambient layers) uses that one. Camera shake: the local player's death swings the
  smooth camera for some 0.9 s, once per death, as the Mana client's `shakeScreen(100)` (same swing and decay; a
  tile and a half at most instead of 100 px, and it stops at the map's edges); a death that comes with a map
  change does not shake. With the setting off the camera is on the player in every frame and never shakes.
  The drawing follows the screen every frame, also when it changes without a resize event (a window taken to
  a screen of another density, the browser's zoom, a turned phone whose layout settles late), so the names, bars and markers over beings never keep an old screen density.
- Zoom: the player zooms the map in whole steps over the automatic zoom, so the art stays sharp, and only the map
  scales: names, bars, quest markers, speech bubbles, floating text and the HUD keep their size in points. Up to two
  steps in; out no further than the server's view range: tmwAthena tells a client of the beings and floor items
  within `area_size` tiles of its player each way (a square; `map.hpp` `AREA_SIZE`, `clif.cpp`), 14 unless its
  `battle_athena.conf` changes it. The server never tells the client: it takes 14, or what the game file says
  (`viewRange`, see [the game file](game-file.md)), or what the server's entry of `/config.json` says, which wins
  (see [Deploying](deploying.md)). The least zoom is the smallest whole one at which half the
  screen's long side shows no more than the view range and a half around the player's tile (the tile itself and
  the range on each side), and never under 1 nor over the automatic zoom. With 14, a phone held upright or sideways
  (390 x 844 points at density 3: automatic 3, least 3) and a 1920 x 1080 screen (automatic 3, least 3) cannot
  zoom out at all, a 1440 x 900 window (3, least 2) and a 4:3 tablet a step; with 20, that phone and that screen
  zoom out a step, to 2. Near a map's edge, where the camera stops, the
  far side of the screen may still show beyond the view range, as it does at the automatic zoom.
  - By a pinch: two fingers on the map (`pointerdown` of two touches on the canvas). While they move, the map
    follows them around the middle of the screen (the camera stays on the player), between whole zooms, giving a
    quarter of a step past a limit before it holds; when one is lifted the zoom settles on the nearest whole step
    within the limits. The second finger cancels what the first one started: a tap, or guiding the character, which
    stops where its step ends, also when the server has not answered the walk yet (a slow connection: the stop
    asks for the tile the character stands on, where it walks back if it had started). No finger of the pinch taps, walks, attacks, talks or opens anything, also one left
    down after it, until all are lifted. A third finger changes nothing; when one of the two is lifted the two left
    down pinch on from there, and a finger that lands beside the one left pinches anew. A finger whose capture the
    page loses (the browser takes it) and every finger down when the game is left are forgotten. Over a window or the HUD a pinch does nothing to the map. The page itself never zooms: `user-scalable=no`
    (which Chrome and Firefox follow), `touch-action: none` on the map, and Safari's `gesturestart`,
    `gesturechange` and `gestureend` cancelled on the whole page (Safari on an iPhone ignores `user-scalable=no`).
  - On a computer: `+` (Shift and `=` on many keyboards) a step in, `Shift` and `-` (the key that types `_`) a step
    out, and the number pad's `+` and `-` (by their place, `NumpadAdd` and `NumpadSubtract`; the number pad's `-`
    is no longer shortcut 11, which the Mana client's `-` is not either). `-` and `=` alone stay the shortcuts 11
    and 12. Ctrl and the wheel over the map come in bursts, which end 160 ms after their last turn: the map follows
    a burst a step every 100 CSS pixels of turns (a line counts 16, a page a screen), the same at any zoom, easing
    after it, and settles on the nearest step when it ends; a burst of 40 pixels or more is a step at least. So a
    mouse's notch is a step whatever its size (100 or 120 pixels in Chrome, 48 or three lines in Firefox, or
    several smaller turns with smooth scrolling) and a trackpad's pinch, the small turns Chrome and Firefox send for
    it, goes as far as it goes. Safari's gesture events over the map are a trackpad's pinch there (a Mac, an iPad
    with a trackpad). While playing, Ctrl and the wheel never zoom the page, over the map or over a window.
    **Ctrl (⌘ on a Mac) and `+`, `-` and `0` stay the browser's zoom of the page, on purpose, also while playing:**
    it is how a person who needs larger text makes the HUD and the windows larger (the map keeps its zoom, as when
    the screen density changes).
  - From the settings window (see below): `−` and `+`, the step shown ("Automatic" for 0, else `+1`, `−1`…), each
    button off at its limit, also when the limits change under it (a turned phone), and Reset. A button that goes off
    with the focus on it hands the focus to another of the row. Outside the game (the login, its notices) Safari's
    pinch zooms the page as always.
  Every change of step glides from the zoom shown to the new one in 220 ms (easing out), the camera on the player
  in every frame; where the device asks for reduced motion it jumps. The step is a setting kept on the device
  (`zoomStep`, -10 to 2), not the zoom: a turned phone, another window or another screen keeps it as near as it
  allows, showing a step it does not allow as the nearest one it does while keeping the one chosen. The Mana
  client's scale (its video settings: "Auto" or a whole 1x, 2x…; `video.cpp`, `VideoSettings::scale`) is whole too,
  but scales its interface with the map, keeps at least 640 x 400 logical pixels and has no pinch nor key.
  The layers under and over the beings are painted in chunks of 16 x 16 tiles, each with the part that reaches
  into it of the tall tiles of the three rows below and of the wide tiles of the columns to its left (so a tile wider than 32 px in a chunk's last column, such as a 64 px tile of the base map `099-7`, shows
  whole); the fringe layer, drawn every frame with the beings, takes the same from beside and below the
  view. Each chunk kept is a canvas of 512 x 512 pixels, 1 MiB; if none were ever freed, a walk
  over the whole of a map of 162 x 162 tiles would keep 122 of them, 122 MiB, which a phone's browser may
  answer by killing the tab. So a budget of chunks is kept (`js/map.js`): past it the least recently drawn are
  freed (their canvas set to no size, which gives its memory back at once), but never those within 8 tiles of the
  view (`NEAR_VIEW`; 1.2 s of walking at the usual 150 ms a tile), so walking back to where the player just was
  paints nothing again. The budget follows the size of the view, which the zoom changes: every place of chunks
  within that margin of a view of its size, however it sits on the grid, for the layers under and over the
  beings, and 8 more (`CHUNK_SPARE`), never under 32 (`CHUNK_BUDGET`) nor over 128 (`CHUNK_BUDGET_MOST`, 128 MiB)
  unless the view itself needs more to be drawn; past 128 only the chunks in the view are kept from being freed.
  A phone (390 x 844 at density 3) at its automatic zoom of 3: 32 chunks, 32 MiB; at a zoom of 2, which a server
  with a view range of 20 tiles allows it, 48; at a zoom of 1, 88; a 1440 x 900 window at 2: 32. A view that
  grows raises the budget at once; one that shrinks (zoomed in) lowers it only once it stayed smaller for 3 s
  (`BUDGET_SHRINKS_AFTER_MS`), and then frees what it no longer covers, so a pinch back and forth paints nothing
  again (dozens of chunks in one frame otherwise, a hitch of a few hundred ms on a slow machine). Measured on the base map `031-3` (320 x 320
  tiles) swept at a zoom of 1 on the phone, with a view range of 40 simulated: before, 43 chunks kept against a
  budget of 32 and 769 painted; now 88 at most against 88, 711 painted for 576 places. Painting a
  freed chunk again costs what its first paint did, 3 to 6.5 ms. A mask change and the animated tiles work on
  whatever chunks are kept. On leaving a map, its chunks and minimap are freed at once and the files and images
  only it used (its file, its tilesets', its tileset and ambient images) are let go; those the next map uses
  are not read again. Measured in the smoke test's headless Chromium on a Raspberry Pi 5, the view walked
  over the whole of a map of 162 x 162 tiles one tile a frame (about nine times a walk's speed, 1141 frames): without the budget
  122 chunks kept, 122 MiB, worst frame 12.8 to 36.4 ms (four runs); with it 32 chunks at most and at the end,
  32 MiB, 141 to 145 painted and 109 to 113 freed, worst frame 20.4 to 44.4 ms (seven runs): the worst frame is that machine's noise
  more than the budget's.
- A large map left for one of a quarter of its tiles or fewer (a town for a house) is kept, one map at most:
  its chunks and its minimap image are freed, its layers, collision, tileset pictures and files stay, and going
  back to it shows it at once, nothing read nor decoded again (a town of 875 x 806 tiles took 3 s on a Raspberry
  Pi and 11 s over a slow link; kept, half a second). What it holds is counted whole: its layers and collision
  and, decoded at four bytes a pixel, its tileset and ambient pictures the map entered does not use (that town,
  left for a café: 18.9 MB, of which 12 MB layers and collision and 6.9 MB pictures). It is kept whole within
  128 MiB, or 24 MiB on a phone or a device of little memory (`navigator.deviceMemory` of 4 GB or less; without
  it, as on iOS, a touch screen counts as a phone), where a browser closes a tab that holds much: an iPhone's at
  about 80 to 100 MB. Where its pictures do not fit but its layers and collision do, it is kept with those only:
  its pictures the map entered does not use are let go (forgotten, so the browser may free them) and read again
  on the way back, before it is drawn, from the browser (the data is kept for good: nothing goes over the link);
  near a portal to it they are read ahead as any map's. Measured on that town from the café, a phone-sized page,
  from the tap on the door to the town on screen: on the local network kept whole 0.37 s, layers only 0.38 to
  0.41 s, not kept 1.5 s; over a link of 300 ms and 2 MB/s, 0.56 to 0.68 s, 0.57 to 0.79 s and 1.8 s (the files
  in the browser's cache in all three). If its pictures do not come back, it is loaded anew. A map obtained for a
  map change that no longer applies when it arrives (the game left, the connection lost, a reconnection begun
  meanwhile) is let go, not shown; map changes themselves wait behind a pending one, as the server sent them.
  Another large map, or leaving the game, lets it go. A layer's tiles are kept in two bytes each where they fit (1.4 MB a layer of that town,
  not 2.8).
- Every data file is asked for with the data's version (`/config.json`'s `dataVersion`), so the browser keeps it
  for good and asks nothing more for it until the data changes (see [Deploying](deploying.md)). The version check
  that looks for a new client version (see [A new version](#a-new-version)) also reads `/config.json`: data of
  another version than the page's, changed while it was open, counts as a new version (the page's files kept for
  good would mix with the new ones: an old map with a new tileset).
- Near a portal (within 6 tiles) whose object names where it leads (`dest_map`, as The Mana World's maps write),
  that map is read ahead in the background: its file and its tilesets' files, not decoded, and their pictures,
  one map at a time and at most 40 files, not when the browser asks to save data. On a connection that may be
  paid by the byte (mobile data or a slow one, as `navigator.connection` tells; without it, as on iOS, a touch
  screen counts as such) the pictures, the bulk of it, wait until the player is within 3 tiles of the portal.
  Walking through then asks for nothing. Walked 12 tiles away from it, or on another map, what was read ahead is
  let go (what a map shown or kept uses stays). A portal without `dest_map` reads nothing ahead.
- Animated tiles, as the Mana client (`resources/mapreader.cpp` `readTileAnimation`, `map.cpp` `Map::update`): a
  tile whose tileset gives it an `<animation>` shows the frames it names in turn, each for its duration, every
  animated tile on its own clock from the moment the map loads (a frame of duration 0 holds for good). The map is
  still painted once in kept chunks: each chunk lists the animated tiles it paints and, when it is drawn and the
  frame of any of them changed since, paints again only those tiles, each inside a clip of its own rectangle
  with whatever every layer has over and under it there; past 96 of them at once it paints the whole chunk,
  which then costs less. A chunk out of view does nothing and catches up when it comes into view; the fringe
  layer, drawn every frame, shows the current frame by itself. In the base data, water, pumps and torches
  are animated (seven tilesets). Measured in the smoke test's headless Chromium
  on a Raspberry Pi 5, on the base map `023-1` in the middle of its water (phone viewport, three chunks in view with 796
  animated tiles): a tile painted alone 0.02 to 0.05 ms, a whole chunk 3 to 6.5 ms; each change of frame of
  the water costs a frame about 10 ms of the page's work there, a few times a second, and the mean of a frame
  went from 0.8 to 2.3 ms (three runs, the machine busy) to 2.1 to 4.8 ms. What it adds to memory: the list of
  animated tiles of each chunk kept (about 50 bytes a tile: 40 KB for those three chunks), nothing per frame.
- Layers by mask, as the Mana client (`map.cpp` `setMask`; `SMSG_MAP_MASK`, which a server script sends with
  `mapmask`, and the server again after every map change when the map has one): a layer shows while its mask
  (its `Mask` property, 1 without one) and the map's share a bit; the map's starts at 1 on every map change (also one
  within the same map, which the Mana client answers by reading the map again) and every new session. What the
  server sends after a map change (`clif_changemap`, after `SMSG_PLAYER_WARP`: the map's mask, and the death of a
  player moved while dead) waits while the new map loads and is handled once it is in place, in order, as the Mana
  client changes map within that packet's handler: handled at once, that mask would land on the map left and the new one would stay at 1. The beings
  around, the PvP map flag and the PvP channel come only after the client's `CMSG_MAP_LOADED`
  (`clif_parse_LoadEndAck`), so they never met that race. A change paints again, the next time each is drawn, only the kept chunks with a tile of a
  layer that came or went, and the minimap image where such a layer paints (see "Minimap"); the others stay as they are. The Mana client stops drawing
  the beings too when the fringe layer itself is masked out; here they are still drawn. A client
  that draws every layer shows what it should not: a layer the map keeps hidden for a script (`visible="0"` with mask 2 on the base
  map `003-1`) showed from the start. What it adds to memory: a name and a mask per layer.
- Covered beings: a being behind something drawn after it is drawn again over the map at 30 % opacity, as the
  Mana client does after its last layer (`map.cpp`, `Map::draw`), so the player does not lose it; under the
  particles and the ambient layers, as there. What counts as covering it: a tile of a layer over the fringe
  layer that shows (a roof, a treetop of an "Over" layer; not one a mask hides), and a fringe tile of a row
  below the being's own whose picture reaches up over it (a trunk, a wall), since those rows are drawn after
  it. Not counted: another being or a floor item standing in front, and a fringe tile of the being's own row
  or above, which are drawn before it. The Mana client draws again every being of a single sprite, whole,
  covered or not, and no player (its sprites would show through one another, `being.cpp` `drawnWhenBehind`).
  Here it is every being with a sprite, the local player and the other players too: one of several sprites is
  put together whole first, on a canvas kept for that, and that picture is drawn faint, so it looks as it does
  in the open. And it is drawn again only where a tile covers it (`GameMap.covering`, asked tile by tile over
  the box of the being's sprites, the second drawing cut to those tiles' pictures): beside a roof's edge the
  part in the open is not drawn twice, so a shadow does not get darker there, and the faint copy goes over
  what stands in front only where a tile covers. A tile's picture counts whole, its transparent parts too:
  under a roof tile with holes a translucent pixel of the being is still drawn twice. Names, HP bars, quest
  markers and speech bubbles are drawn over the map anyway; floor items are not drawn again, as there. There
  is no setting, as there. A map that can cover nothing (no layer over the beings shown and no fringe tile
  taller than a tile) costs nothing per being. Cost, in a headless Chromium on a Raspberry Pi 5 on the base
  map `009-1` under a roof (phone viewport, medians of 3): 0.23 ms a frame for the local player alone,
  0.77 ms with thirteen players under the roof and 2.7 ms with forty-one (two rows of them put together), of
  a frame of 10 to 13 ms. Put together one by one, each on a canvas then copied, thirteen cost 2.8 ms: the
  browser copies a canvas whole when it is drawn from right after being drawn on, so a frame's are put
  together side by side first (rows of at most 2048 px) and copied afterwards.
- Ambient layers, as the Mana client (`resources/ambientlayer.cpp`, `map.cpp` `initializeAmbientLayers`): the
  images a map names in its properties `overlayN…` or `foregroundN…` (over everything of the map, the particles
  included) and `backgroundN…` (under it), repeated across the screen, each sliding on its own (`scrollX`,
  `scrollY`, pixels per tick of 10 ms) and with the camera (`parallax`), shown while its mask (`…mask`, 1 without
  one) shares a bit with the map's; one with `keepratio` is stretched as if the screen were 800 x 600, as there,
  which on a phone held upright stretches it upwards. The Mana client's setting of how many to draw is not
  offered (it draws all of them by default). Its image is read only the first time it shows (a map such as
  `099-5` names nine, which a script shows by mask). 51 maps of the base data have them (clouds, fog, rain,
  snow, the darkness of caves). Measured in the smoke test's headless
  Chromium on a Raspberry Pi 5 at a phone's size (1170 x 2532 real pixels): 0.1 ms of the page's work per frame, but the
  painting of each layer over the whole screen took about 10.5 ms more when forced (that Chromium paints without
  a GPU; a phone's GPU draws it as one picture). What it adds to memory: each image shown, decoded (a
  1024 x 1024 one, 4 MB), kept while the map is shown; on leaving the map it is let go, unless the next map
  shows it too.
- Map effects and portal markers, as the Mana client (`resources/mapreader.cpp`, `map.cpp`
  `initializeParticleEffects`): every object of a map's object groups of type `PARTICLE_EFFECT` plays the effect
  file its name gives at its place, and every object of type `WARP` (a portal) plays the portal marker, the
  effect `paths.xml` names (`particles` and `portalEffectFile`; `graphics/particles/warparea.particle.xml` by
  default): stars rising over the portal. Where the effect file allows it (`size-adjustable`, only the marker in
  the base data) the object's size is the area its emitters spawn over, with as many particles per area as the
  file gives. The Mana client keeps that output in whole numbers, which leaves a portal of one tile (74 % of the
  base's portals) without a single star; here it keeps the fraction, so every portal shows its marker. They play
  while their map is shown and go at once on a map change. Unlike the Mana client, which keeps every one
  spawning, an effect farther than 4 tiles off screen spawns nothing until it comes near (what it spawned
  fades out): the cap of 500 live particles would otherwise go to fires nobody sees. There is no setting to
  turn them off (the Mana client has two, for map effects and for portals). Measured in the smoke
  test's headless Chromium on a Raspberry Pi 5, on the base map `009-4` beside a portal and two fires (42 effects, 6 of
  them portals; 3 near, the others idle): 120 to 150 particles alive, 0.37 to 0.44 ms of a frame for all the
  particles (0.01 without any); the whole frame took 9 to 10 ms there, nearly all of it the copies of the
  chunks under and over the beings onto the screen, which that Chromium paints without a GPU (about 5 ms each on
  that machine, measured with a forced paint; a phone's GPU does it). What it adds to memory: one root particle per effect of the map (42 there) and
  the particles alive, at most 500 for everything (a few hundred bytes each), and each effect file read once.
- After a stall (a slow phone, a tab in the background) the beings catch up at once with all the time that
  passed and are where the server has them; a frame is never
  counted as less time than passed, or after a stall monsters and players would lag behind until their next move
  and attacks would miss. Animations, particles
  and rising texts still move on 100 ms per frame at most.
- Players (body and head with dyes), NPCs and animated monsters; names. Names that would overlap (two NPCs side
  by side) are stacked, as the Mana client moves a text that would cover another (`textmanager.cpp`,
  `TextManager::place`): a name goes just below the names in its way, never sideways, so it stays under its own
  being; they are placed in the order of the beings' ids, so a name moves only when it starts or stops being in
  the way, never back and forth while beings walk (the smoke test's `name overlap` step). An NPC's name is shown
  up to its first `#`, as the Mana client's (`being.cpp`, `Being::setName`): `Guard#2` is Guard under it, in the
  hover card, as the target, in its chat lines, in its shop's title and in name completion, and `#Sign` has no name
  at all, no label and no hover card, and its lines no speaker. tmwAthena already sends it cut (`clif.cpp`, the
  name answer, and `battle_get_name`, which signs `npctalk`); a server that sends the whole name is cut by the
  client the same way. An NPC's line counts as signed (`name : `, which the server writes only for a name of 4
  letters or more) only by the name the server gave it, whole: a nameless NPC's line is never signed. Before its
  name arrives, any `x : ` of 4 letters or more counts, which tmwAthena's NPCs always are (the smoke test's `npc
  names` step, with `--unnamed-npc` and `--suffixed-npc`). An administrator's name shows in green,
  as in the Mana client: the player packets carry the GM level the server lets others see (`gm bits`; tmwAthena
  sends a client of version 8, as this one, the level itself, and an older one 0x80, the only value the Mana
  client tests). Green follows the rule by which the server gives an old client 0x80: a level of 60, or of 99
  and above; every other level it may show (1, and the multiples of 10 below 99 but 60:
  `GmLevel::get_public_word` in `tmwa/src/mmo/ids.hpp`) leaves the name white. An NPC or a monster whose class lists
  several sprites in the client data (body, hair and clothes; a monster and its shadow) is drawn with all of
  them, in that order, each with its dye and its `variant`.
- Gender, in three values as the server keeps it: 0 female, 1 male, anything else neutral, which is how every
  character is created. Each is drawn with its own body, its own drawing of the hair style and of every worn
  piece that has one, picked from the client data's `<sprite gender>`: `female`, `male`, and `other` (or
  `hidden`) for neutral; `unisex`, or no gender written, serves whoever has none of its own (in the base: three
  bodies, three drawings of every hair style, and a female drawing of some 630 pieces). The local player and
  the players in view are read the same way. The local player's gender is its character's, as the character
  list or the creation's answer gives it, so the cards of the character selection, the game, a reconnection
  and the next login all agree; the preview of a new character is neutral. A script of the game changes it
  (`set Sex`): the server then describes the player again to everyone in view, itself included, and the
  client draws the new body, hair and clothes at once; what the server takes off the character because the
  new gender may not wear it comes as any unequipping does. From those descriptions of itself the local
  player takes its look (gender, hair, the equipment shown, the administrator mark) and nothing about where
  it is. Where the server shows it with something the inventory does not say (the weapon of a spell that
  replaces its attack), that is what is drawn, and what its blows look and sound like, through the
  inventory's changes, until the server says otherwise or the inventory changes that very slot. After a
  reconnection the gender and the hair are the character list's again. Nothing asks for a gender: not the new account (the server ignores it for new characters), not the
  character creation (the protocol has no field).
- The catalogs of the client data, whichever way it splits them into files: every `<include>` is followed from
  `settings.xml` down as the Mana client does (`file` beside the file that has it, `name` a path of the data, to
  any depth, no file twice). What a `<monsters>` or an `<npcs>` file includes is left for later: The Mana
  World's data keeps a file per class (234 of monsters, 258 of NPCs), and a phone entering a game should not ask
  for five hundred files to draw the five classes of its map. A class nobody described is looked for when a
  being of it shows up: the lists are read once (two small files), then the one file named after the class
  (`monsters/monster1002_Maggot.xml`, about 1 kB, kept by the browser). The being is drawn and named when
  its file arrives, a moment after it came into view, with no name and no error before. A file that did not
  arrive (a phone between two networks) is asked for again when the server next tells of such a being, after
  a wait that doubles from 1 s to 30 s; a file the data does not have is asked for once. A text that links to
  a monster whose file is on its way (`@@m1002|@@`) waits for it, up to 1 s, and what the server sent after
  it waits behind it; a monster the data does not have reads "unnamed", never the link as written. Data with all its
  monsters in `monsters.xml`, and a game's own file named in `settings.xml` (`monsters.d/…`), are read at the
  start as before, and their classes are not replaced by those found later. An index made by the file server,
  as for the items, was the other way: one request instead of one per class seen, but a file of some 60 kB
  read by every phone at every login for the sake of a handful of classes, and one more thing a deployment
  without `serve.py` would lack.
- Clothing and equipment in view, on the local player and on the others: shoes, legs, torso, hat, gloves, cape,
  weapon and shield, each piece with its dye.
- Replacements between pieces, as in the Mana client (`being.cpp` `updatePlayerSprites`): a worn piece whose
  item has `<replace>` hides another or shows another in its place (in the base data, 284 hats that change the
  hair under them), also only facing one way or while dead, so the drawing changes as the player turns. On the
  local player, on the others, and on the previews of the character selection and creation (one code,
  `shownLook` in `js/world.js`). Not applied: a replacement of the body (`race`), of amulets and rings (they have
  no layer) and those that face a diagonal (beings here face four ways). The replacements reach the client in
  the item index (`"r"`).
- The pointer mode, touch HUD or mouse HUD, follows the pointer used last, at once and either way: a finger's or a
  pen's press gives the touch HUD (the thumb button, taps, holds), a mouse's press or a mouse that moves the mouse
  HUD (no thumb button, and no room kept for it: the chat button, the shortcut bar and the chat log keep the left
  corner whatever the thumb button's side; the left click as the Mana client's; the right click's action ring). The
  keyboard changes nothing. A browser tells a still mouse again where it rests when what lies under it changes:
  a mouse event where the mouse was last seen is no move, and nor is one within half a second of a touch, so a
  laptop with a touch screen used by finger keeps the touch HUD. The page starts with the HUD of the screen's
  main pointer (the mouse HUD where it is a mouse or a touchpad, or there is no touch pointer) and takes it again
  whenever the device's pointers change. The me ring offers the keys window in the mouse HUD, wherever there is a
  keyboard otherwise.
- Walking by tapping the ground, or by holding the finger (or the mouse button) down on it: the character goes
  toward where the finger is and follows it.
- Tap actions, on a touch screen (a finger or a pen), as the Mana client's click: one tap on a monster attacks it
  (it becomes the target; a monster not yet the target is attacked too, as in the Mana client, and one tapped while
  attacking another takes the attack at once, the one under way never stopped in between), on an NPC talks to
  it, on a floor item picks it up (it becomes the target), and on the local player (its tile or the one above;
  anyone else under the finger wins) opens the me ring. Another player has no tap action: a first tap makes it the
  target (marked on the map, nothing sent). A tap on the target (that player, the monster being attacked, the floor
  item asked for) opens its action ring: the way to "Look" and the rest that needs no hold, and so no timing. While
  an item or monster card shows, a finger's tap on the map only closes it.
- Keep fighting whoever attacks you (a setting, on unless turned off): when the monster the local player was
  attacking dies while other monsters are attacking it, the local player attacks the nearest of them at once, as
  a tap on it would (walking up to it where it is out of reach), and so on while there are any; only one that
  stands within the local player's attack range and 2 tiles more: never one it walked away from, and a walk the
  player asks for (a tap on the ground, a finger held, the keys) leaves behind every monster that hit it before. An attacker is a
  monster whose blow, a hit or a miss, reached the local player in the last 5 seconds (the slowest monster of The
  Mana World waits 4 between two): the server never says which monster chases whom, so one that comes and has not
  struck yet is not counted. Never another player, even one that hits. Only from an attack: a player standing idle
  and hit starts nothing by itself; walking, choosing another target or a dialog (also a shop, a trade, the
  storage) ends it as it ends any attack. Played against the server in the smoke test's `keep fighting for real`
  step (a monster hurt follows the player and hits it while the player kills another).
- The action ring, on a touch screen: a hold (the finger kept still half a second, 14 px of slack) on a monster, a
  floor item or another player opens its action ring around it, sends nothing, walks nowhere, and leaves the target
  and an attack under way as they were (a ring button that acts changes them); the finger lifted then does nothing
  more. A hold refused (a death, a dialog, its being gone) leaves the finger to guide or tap. On an NPC, whose only ring button would be "Talk", a hold talks
  to it, as a tap does. A finger that moves before the half second guides the character, as on the ground. The
  ring offers a monster's "Attack" and "Look" (its monster card), an NPC's "Talk", another
  player's "Whisper", "Trade" (where the server lets players trade), "Invite" (unless in the party already),
  "Attack" (only where PvP allows it), "Ignore" (or "Unignore") and "Look" (its player menu), a floor item's
  "Pick up" and "Look" (its item card), as the Mana client's menu of a being offers (`gui/popupmenu.cpp`). The
  me ring offers "Sit" (or "Stand"), "Emotes" (the chat's emote picker), "Bag", "Equipment", "Skills" (when the client data
  describes skills), "Status", "Quests", "Party" (the party window) and "Settings". Each ring button is a HUD icon over a short label (two lines at most), 80 x 84
  CSS px (72 px wide on a screen 480 px wide or less, a phone held upright); the ring goes around the middle of its
  target's drawing (halfway from its feet to its drawing top, the same point in every frame of a walk), on the
  tightest ellipse that holds its buttons spaced evenly along it without one meeting another, each kept the
  target's reach from that point: half the drawing's height at the zoom shown and 4 px, so the ring hugs a target
  drawn small at the farthest zoom and widens as the zoom draws it larger, laid out anew when the zoom changes while
  it is open (on a phone held upright the me ring's nine buttons lie about 150 px from the local player at every
  zoom: their number, not the reach, holds them there; a circle widened only as far as the screen allowed put them
  202 px away), and leaves its target clear in the middle (so the other half of a double tap presses nothing). The
  ellipse is worked out once per number of buttons, their size, the screen and the reach, trying 600 ellipses at
  most before falling back to a plain ring; a pinch closes an open ring. Where the whole ring does not fit around
  its target (a target off the middle of the screen, a camera that lags behind a walk), the same ring slides inside
  the screen when it still keeps the reach from the target, so a me ring opened while walking keeps its shape, and
  once slid it stays so while it keeps all but 8 px of the reach; near an edge of the screen, where that would
  bring a button nearer, the buttons go on an arc on the far side of the target (half a turn, or more where they
  need it), and an arc taken stays while it fits, also as the target walks back (never back and forth), and only where no arc fits does the whole ring slide
  inside the screen over it; a button that comes under the finger then takes no tap for 400 ms. A ring button counts
  only after a press of its own (or from the keyboard): the click a browser makes of the tap that opened the ring
  presses nothing, wherever it lands. It follows a target that walks, and may open over a window (another window coming
  afterwards closes it). A tap anywhere on the map while it shows only closes it (a tap on its target in the first
  400 ms leaves it), and so do Escape, a window opening, a touch on any other control (which then does its own thing), a dialog or a death, and its target
  leaving the sight. Each button shows where it stands from its first frame, its icon drawn (the game's HUD icons are
  read and decoded when the game file is), fading in and growing from 85% in 0.12 s; none moves, and it takes taps
  from its first frame; without the animation where the device asks for reduced motion. As a setting ("Actions on a target": "Around it" or "By the thumb"; the game
  file gives the default), the ring buttons go in an arc beside the thumb button instead, above the bottom row of
  buttons: the action fan. What a real device must show and a headless browser cannot: a double tap on a phone neither zooms the page nor presses a ring button, a hold shows no menu or magnifier of the system, and the animation is smooth there. Near a corner of the screen, where no arc of the least radius fits, the arc
  goes a quarter or half a turn towards the middle of the screen (or turned up to 45° from it), a little farther
  out at each try (up to 160 px more), before the whole ring slides over the point. A ring keeps the arc it took
  while it still fits, as its target walks: searched for again only when it does not, never at every frame.
- The left click, in the mouse HUD, as the Mana client's (`gui/viewport.cpp`, `Viewport::mousePressed`), at the
  press, however long the button stays down (on the ground, held, it guides the character): on a
  monster it attacks it (the monster becomes the target), on an NPC it talks to it, on a floor item it picks it up
  (the floor item becomes the target), on the ground (the local player's tile too) it walks there; on another
  player it makes it the target and does nothing else, as a first tap does: nothing sent, no player menu (its
  ring's "Look" opens that). The Mana client walks up to the player and attacks it, which tmwAthena refuses
  outside PvP.
- The right click, in the mouse HUD, opens the action ring of what lies under the pointer, as the Mana client's
  menu of a being (`gui/popupmenu.cpp`): a monster's, a floor item's, another player's, an NPC's (its one button,
  "Talk": a right click never acts by itself) and, on the local player, the me ring (also while dead), always as a
  ring around the point clicked, never the fan, with only the pointer clear in its middle. Nothing is sent, nobody
  walks, the target stays. Escape, a click elsewhere on the map (which does nothing else) or on any other control
  closes it; its buttons are clicked, or reached with Tab and pressed with Enter. The hover card goes while a ring
  shows. The browser's own menu is kept from showing over the map and over that ring, and only there: over the
  HUD, the windows and the chat it is the browser's (the shortcut bar's places keep theirs away, as before, for a
  phone's long touch). A pen's second button opens the ring as well. On a Mac, Ctrl and a click is the right
  click (the system's own) and attacks nothing: there Left Ctrl pressed alone waits 250 ms for a click before it
  attacks, held as everywhere, and a shorter tap with no click in it attacks at its release; on any other computer Left Ctrl with a click attacks, the Mana client's attack key.
  Nothing happens with a dialog, a shop, a trade or the storage open. A mouse that changes to the mouse HUD with
  the action fan open closes it, as the thumb button it goes by hides.
- The HUD, clean: the player card at the top left with the coins under it (the coins' HUD icon, in `--highlight`
  where it is the client's, and the figure as the shop writes it), the minimap in the top right corner as
  far from the screen's edge as the player card from the left one and level with it (8 px, or the safe area where
  a notch takes more), the party
  list under the coins while in a party, all clear of a notch on either side,
  the shortcut bar, the chat button and the thumb button. The map is drawn edge to edge, under a phone's status
  bar, notch and home indicator (`viewport-fit=cover`; in the installed app the status bar, of style `default`, over
  the map, which iOS blurs under it), while
  the HUD stays inside the safe area: the chat button and the thumb button 4 px above its bottom edge (10 px above the
  screen's where there is none), the shortcut bar and the chat log over them, every piece of the HUD and the
  windows clear of a notch on either side. The screens are as tall as the layout viewport (`100dvh`, after `100%`);
  no code makes a height up. The status bar style is `default`, not `black-translucent`: with that one an iPhone's
  installed app (iOS 26) lays the page out a status bar short and leaves the bottom of the screen bare, and draws
  nothing past it. An app installed with the old style keeps it until it is removed from the home screen and added
  again. The theme color (the browser's bars) is the game file's `themeColor` (when it is a color; a `var()`, `currentcolor` or a CSS-wide keyword such as `inherit` is not taken, since it would give the text's color), or else the
  page's background as the theme leaves it, as the color it comes to (`#rrggbb`), whatever the theme wrote (a `var()`, a `color-mix()`). What the me ring offers (sit, bag, equipment, quests,
  settings, skills, the party window) is not a button of the HUD, on a touch screen and on a computer alike: the
  thumb button and its me ring reach it by finger, a right click on the local player with a mouse, and the keys
  open each window. In the mouse HUD the me ring also offers the keys window. The face on the thumb
  button is drawn from a copy of the local player's look standing and facing the camera, whichever way it faces.
- The thumb button, in a bottom corner of the screen (the right one; the left one with the setting "Thumb button",
  whose default the game file gives), 64 px round, does the most likely thing now and shows its HUD icon and
  label: stand up while sitting; else act on the target (attack a monster, talk to an NPC, open a player's action
  ring, pick up a floor item); else attack the monster (or the player, where PvP allows it) that hit the local player
  in the last 8 s, before anything lying at its feet; else pick up the nearest floor item (4 tiles at most); else
  talk to an NPC next to the local player (2 tiles at most); else open the me ring (showing the local player's face, drawn from its sprites as it stands facing the camera: 32 map pixels square
  from just over its hair down to the shoulders; under a hat the picture moves up to show it, by 10 map pixels at
  most, and a taller hat is cut at its top, so the face always shows (where the head is, is told by what the local
  player paints without its hat: it was once cut from the drawing top, and a tall hat pushed the face out); unless the game
  gives a picture for "Me"). It looks again four
  times a second; pressed again while its me ring shows, it closes it. While the local player is dead it opens the
  me ring still (the windows stay within reach; its sit is refused). A being that leaves the sight, or another one the server tells of under its id, is no longer
  the target nor the one answered, and its ring closes. Pressed from the keyboard (Tab, then Enter or Space), the
  ring it opens takes the focus on its first button (the ring is a menu to a screen reader) and gives it back to
  the thumb button when it closes. One on a tablet too. Its edge takes `--action` while it attacks and `--action-pick-up` while it
  picks up. On the left, the chat button, the shortcut bar and the chat log move right to make room.
- The combat items button: a small round button (44 px, the thumb button is 64) that the HUD shows during combat,
  whenever the local player carries a usable item, so that a usable item is one press away while the thumb
  button says "Attack". Combat is the client's own reckoning, from what it already knows (`World.inCombat`): it
  starts when the local player's attack is asked for (on the way to the monster too) or a blow, a hit or a miss,
  reaches it or is given by it, and lasts while that attack is under way and for 5 s after the last blow, the time
  that makes a monster an attacker (more than the 4 s the slowest monster of The Mana World waits between two
  blows, so the button does not come and go under one monster); a death, a map change and a lost connection end
  it at once. No HP is looked at: the button is there for the whole of combat. In the touch HUD it goes beside
  the thumb button, on its inner side and level with its middle (at its nine o'clock with the thumb button on the
  right; on the other side with it on the left, where the chat button always leaves it that room); in the mouse
  HUD, which has no thumb button, in the bottom right corner. It fades in (0.18 s) and fades away when combat ends
  (0.4 s, in which it takes a press and does nothing with it, so that none falls to the map under it), and only
  shows and goes where the device asks for reduced motion; a window,
  a dialog or the chat takes it away at once with the rest of the bottom row. Without a usable item it does not
  show: a button that can do nothing would only draw a press in the middle of combat. The action fan keeps clear
  of its place, whether it shows or not. Its HUD icon is `combatItems` (a flask, unless the game gives its own
  picture); a screen reader is told "Use an item", that it opens a menu and whether it is open, and, as the button
  shows, that items to use are at hand (a quiet live region). Gone with the focus on it, the focus goes to the
  thumb button. An action ring keeps no clear of the HUD, the thumb button included: while one stands over the
  combat items button's place the button is not drawn, and comes back when that ring closes.
- The combat items: pressed, the button opens a strip over it with the usable items carried and nothing else (no
  equipment, no ammunition, nothing that is neither), each a button 48 px square with the item's icon and how
  many are carried, every slot of that item added up. The one used last is nearest the button, then the others
  used before it, then those never used, in the inventory's order; the order is the player's, kept in the browser's
  storage for one character of one server (the last 24 items used, whatever they were used from: the bag, the
  shortcut bar or the strip), and follows the use as it is asked for, not the server's answer: tmwAthena answers
  nothing for an item it keeps after its use (`ItemMode::KEEP_AFTER_USE`, `pc_useitem`), which would never enter
  the order, so a use the server refuses counts too. A press uses the item (as
  the bag's "Use": `CMSG_PLAYER_INVENTORY_USE`) and closes the strip; a tap or a click anywhere else closes it and
  does nothing else (on the map, no walk; on another control, that control's own thing), and so do Escape, the
  button pressed again (not within 0.4 s of the press that opened it: the other half of a double tap) and an action
  ring opening. A button counts only a press that began on it, and for 0.4 s after a use the map takes no tap nor
  click: the other half of a double tap, which finds the map where the button was, neither walks nor ends the
  attack. A finger kept on the ground guides nobody while the strip shows; lifted, it closes it. Enter or Space
  held on the button or on the strip presses nothing again. The strip is built once as it opens (a screen that
  turns closes it): the amounts and the marks change where they stand, an item that runs out keeps its place,
  dimmed, with a 0, and takes no press, and what is picked up meanwhile shows the next time. The strip goes up from the button in a column of
  four at most, then in a second column beside it (over the thumb button; on the inner side in the mouse HUD's
  corner), leaving out every place that would meet the rest of the HUD (the thumb button, the chat button, each
  place of the shortcut bar, the minimap, the player card, the coins, the party list) or leave the screen: eight
  at most, seven on a phone held upright and five on one held sideways. A place in the way under a column lifts
  the column; one over a place of it ends the column there, so none has a gap. Where the usable items do not all fit, the
  last button shows the bag and how many are left out ("+6"), and opens the bag. The chat log is not kept clear
  of: the strip, open for a moment, may cover the end of a long line of it, which takes no tap.
- Item healing: tmwAthena gives the HP of food little by little, and says while it lasts with a flag of the
  player's options (`Opt2::_heal`, 0x100 of `opt2` in `SMSG_PLAYER_STATUS_CHANGE`, set while HP is still owed and
  taken away when it ends or the player dies; the client data's status effect `item-healing` draws it). The
  client keeps it for the local player whatever the client data says of it (`World.itemHealing`). While it lasts
  the combat items that the client data says give HP (their item fact `hp`) are dimmed and marked with a plus in
  the HP bar's color, and say "healing under way" to a screen reader; they still take a press, since another one
  adds to the healing under way (the server keeps at most the HP the player lacks). The server does not say which
  item gave the healing, nor how much of it is left, and mana given the same way is not told at all: an item whose
  client data names no `hp` is never marked.
- A walk of the local player goes in legs of at most 40 steps of its path, each ending on a tile the server's own
  search finds its way to (`GameMap.legOf`, with `serverPath`): tmwAthena refuses, without a word, a walk its
  search finds no path for (one of more than 47 steps by its own path, which may take more steps than the
  client's shortest; or round more than its search looks at), so the leg is shortened along the client's path
  until the server takes it (looked for down by 8 steps and then up within those 8: some ten searches at most, and
  none for the same leg asked again). A leg the server does not answer is asked once more, then given up quietly
  (before, a walk of several legs asked for the same leg again every 800 ms for good): tmwAthena never answers a
  walk it refuses, but since the client asks only for legs the server's search takes, no answer means a slow
  link, not "no way". How long a leg waits follows the link: at least 800 ms, and three round trips and a diagonal
  step more (the round trip of the pings, `CMSG_MAP_PING` and `SMSG_SERVER_PING`, one when the game is entered and
  every 10 s, taken at once when it grows and eased when it shrinks; the server answers a new destination taken
  while walking when its step ends). One ping is out at a time (one not answered in 15 s is taken for lost), never
  closer than 150 ms to the one before (the server drops one within 100 ms, and a ping never answered would leave
  every later answer matched to the wrong ping); one
  sent before the page was hidden, or answered while it is, measures nothing (a phone that put the page away
  answers it minutes later), and no sample counts for more than 5 s. Coming back to the page asks the server only
  when no ping is already out. An answer that comes after all (within 15 s) brings the walk on, a long one to its
  end, and what was pending (talking, picking up, attacking) waits for it and goes once there; with no answer in
  those 15 s, it goes on from where the player is, as before.
- Where a tap (or a guiding finger) points at a tile no path leads to (a walled-in spot, the far side of a river
  beyond the 48 tiles the client looks), or one the server's search would refuse every leg to, the walk marker shows there
  crossed out, in `--walk-marker-refused`, for 0.7 s, with a short shake (none where the device asks for reduced
  motion); nothing is sent. No text: the marker says it where the finger is.
- Every being, the local player too, walks the path the server walks it along: tmwAthena's own path search
  (`path.cpp`, `path_search`, translated with its quirks in `js/path-search.js`), from the two tiles the walk's
  packet gives (`SMSG_WALK_RESPONSE`, `SMSG_BEING_MOVE`, `SMSG_PLAYER_MOVE`). Across open ground it goes
  diagonally first and then straight; a path of as many steps found another way (straight first) was tiles from
  the server's halfway, and the next answer of the server (to a guiding finger, to a tap or a key while walking)
  put the character right with a jump of up to several tiles. A being a few tiles from where the server starts it
  (its answer came after it moved on) first walks there; one more than 3 tiles off is put there at once. A path
  that comes back through the tile the being is on (a walk stopped once the server had stepped past it) is walked
  from there, without the step ahead and back.
- Key badges: the key that does what a button does, as the keys window lists it, shown over the button as a small
  badge of plain text in its own theme variables (`--key-badge-surface`, `--key-badge-text`, `--key-badge-border`),
  readable over any HUD piece and its texture: `F2` on the player card (at its bottom right, clear of the stat
  points badge), `F6` on the minimap (inside its corner, which clips what goes past its edge), `Enter` on the chat
  button and the send button, `F11` on the party list, on the me ring's buttons `S` (sit or stand), `F3`, `F4`,
  `F5`, `F2`, `F11`, `F9` and `F1`, and on the thumb button the key of what it does now (`X` attack, `T` talk,
  `Z` pick up, `S` stand up). None on the emotes, the quests, a being's ring (its keys act on the target, which a
  ring does not change) nor the shortcut bar, whose places keep showing their own numbers with a mouse. The
  setting "Keys over the icons": "On mouse hover" (the default), in the mouse HUD the badges show while the keys
  window is open (the HUD then stays beside it, but for the shortcut bar), on the button under the pointer and on
  one reached with Tab; "Never"; "Always", in either HUD. The game file gives its default (`hud.keyBadges`). A
  badge takes no press and moves nothing. It is hidden from screen readers, which hear the key from the button's
  `aria-keyshortcuts` (the shortcuts' places carry theirs too) whatever the setting.
- HUD tips, in the mouse HUD: the pointer resting a third of a second on a button of the HUD shows its name and
  its key beside it, above it in the lower half of the screen and below it in the upper half, inside the screen,
  never over the button (so never under the pointer, nor over its key badge): the player card ("Status", `F2`), the
  minimap ("Map", `F6`), the chat button ("Chat", `Enter`), the party list ("Party", `F11`) and a shortcut (its item
  or spell, and its place's key; a spell shortcut's browser title is gone). The send button keeps its browser title,
  "Send", and no HUD tip over it. A button with its tip showing is described by it (`aria-describedby`). The hover card's look, the key in a badge's. It goes with the pointer, a press or a key. None by finger.
- The hover card, on a computer, as the Mana client's being popup (`gui/beingpopup.cpp`, `Viewport::mouseMoved`):
  resting the mouse on a being or a floor item shows a small card by the pointer with its name; for a player,
  also its party (`SMSG_PLAYER_GUILD_PARTY_INFO`, which the server sends after the name of a player in a party)
  and its level when above 1 (the `base level` of the player packets; the server sends 0 for an account of GM
  level 1); for a floor item, its amount ("x3"). A being without a name yet shows nothing, and neither does the
  bare ground. It follows the beings that walk under a still pointer and goes as soon as the pointer leaves the
  map or a button is pressed; a touch or a pen anywhere (a laptop with a touch screen) puts it away until the
  mouse moves again. A phone has no resting pointer, so it has no hover card: the player menu says the
  same level and party under the player's name, a monster's name shows while it is the target and an NPC's
  always, and a floor item is named by the notice of its pick-up ("+1 name") or of the server's refusal (below).
  Where the game has lively floor items, the pick-up flight shows the item's icon instead of that notice (see
  [Lively floor items and ambient life](#lively-floor-items-and-ambient-life)).
- HP, level and coins in view; notices.
- What the server refuses, each reason in its own words, as notices: a floor item that could not be picked up
  says whether it is gone, too heavy, the bag is full, the stack would be too big or it is still another player's
  loot (`SMSG_PLAYER_INVENTORY_ADD`, `pickup fail` 1 to 6, as the Mana client's `localplayer.cpp` `pickedUp`;
  3, too far, tmwAthena never sends). The refusal carries no item
  (`clif_additem`), and the server sends the same one for what is no pick-up (a script's `getitem`, a monster's
  drop given straight to the player, storage). The client keeps the pick-ups it asked for in order, as the
  server answers them: one granted (the local player's pick-up action on that floor item) or whose floor item
  went is forgotten, and a refusal answers the oldest one waiting; the notice names that floor item, in
  brackets, only when the refusal can be tied to it with confidence (it was asked for within 5 s, and no pick-up
  of another floor item waits too, which the server might never answer). Otherwise it says the reason alone.
  A bow that attacks with no
  arrows equipped is told to equip arrows first, and the attack stops (the server would answer every blow the
  same way) and does not start again by itself while Left Ctrl stays down, only when it is pressed anew, once the equipment changes (another weapon) or once
  arrows are equipped; equipping arrows says so (`SMSG_PLAYER_ARROW_MESSAGE` 0 and 3; the Mana client tells only 0). When
  the weight carried reaches half of the maximum, a notice says that HP and MP no longer come back over time
  (the server stops the natural regeneration while weight × 2 ≥ maximum, `natural_heal_weight_rate` 50), once
  per crossing, not on every weight update. The server starts its status effect "weight 50%" (35) at the same
  moment: when the client data gives that effect a start message, that message is the one said and the
  client's own is not (one notice either way); the base data gives it none.
- Chat. What a being says in map chat (the local player, another player, an NPC that talks with `npctalk`)
  shows in a speech bubble over its head for 5 to 10 seconds, wrapped in short lines and cut with an ellipsis
  after 120 letters; a whisper never shows as a bubble. Over the map, the last 5 lines show for 15 seconds, of
  every kind. The "Chat" button opens the chat window: the chat tabs, the open tab's lines (with their time,
  scrolled by touch, each kind of line with its color), and the field. The history lasts until the page is
  reloaded, but for the kept whispers (below).
- Chat tabs, as the Mana client's (`gui/chatwindow.cpp`, `widgets/chattab.cpp`, `widgets/whispertab.cpp`,
  `net/tmwa/gui/partytab.cpp`): "General", "Party" while in a party, and one per player whispered with, named
  after that player, in a strip above the history that scrolls sideways when they do not fit (each tab at most
  180 points wide, its name cut with an ellipsis). A whisper tab carries a mark of its own before the name, a
  small speech bubble drawn by the page and not written, so a player named "General" or "Party" cannot pass for
  those tabs (it also has a ✕, which they lack). A whisper, received or sent, goes only to its partner's tab,
  and only a whisper opens one; the party chat only to the party tab; everything else (what is said nearby,
  announcements, the server's and the scripts' lines, the client's own notes such as what happens to the party)
  to the general tab. What a command answers (`/help`, `/ignore`) goes to the tab it was typed in, as the Mana
  client writes a command's answer there. Each tab keeps its
  last 256 lines. A tab with a line from someone else that the player has not seen, because another tab was open
  or the chat was closed, carries a dot; a marked tab scrolled out of the strip's view colors that edge of the
  strip. Arriving whispers sound as before. **The open tab decides the recipient**: the general tab speaks to
  everyone nearby, the party tab to the party, a whisper tab whispers to its player; `/w name text` and
  `/p text` send one line elsewhere from any tab, without changing it. `[` and `]` go to the tab before and
  after, going round, outside a text field (in the field they are typed); with the chat closed they open it on
  that tab, without the focus in the field. A whisper tab's ✕ closes it with its lines, and the next whisper
  with that player opens it again. A line being written when its whisper tab is closed is not said to whom the
  tab before speaks: the next send leaves it in the field once, with the chat note right above the field saying
  why, as for a line written for a party that ended. The chat note stays until the player types or sends again,
  or opens another tab; a notice at the top of the screen went by itself where nobody was looking. The general tab cannot be closed, and the party tab goes with the party (its
  lines too, as the Mana client deletes it), but stays through a lost connection while it is open, until the
  server tells the party again. The tab strip replaces the recipient buttons and the party button of earlier
  versions.
- Kept whispers (`js/whispers.js`), while the settings' "Keep whispers on this device" is on, which it is unless
  the person turns it off (turned off, the account's kept whispers are deleted from the device at once, and those
  of another account when it next logs in on that browser): the whisper tabs and their whispers (the last 256 of each) are kept in the
  browser's storage (`localStorage`, under the key `whispers:` + the server's host and port + the account's user
  name), and come back, unmarked, when the account logs in again on that browser, also after the page is loaded
  again. On a shared device another account never sees them: each account of each server has its own key, and
  going back to the login screen forgets the tabs from memory. A tab closed is taken out of the storage with its
  lines. Who uses the same browser with the same account sees them, as anyone with the browser's tools could
  read them: clearing the site's data removes them. When the storage is full the tabs whose last line is oldest
  are left out of it; without storage (blocked, private browsing) the tabs last for the session and the game
  goes on. Lines close together are written at once a second later (and when the page is hidden or goes): one
  write of 20 tabs of 256 lines takes about 6 ms on a Raspberry Pi 5. The Mana client keeps no tabs between sessions (it can write chat logs to files).
- Line length. tmwAthena drops a chat line of `chat_maxline` bytes or more (its `battle_athena.conf`; 255 unless
  the server sets it, up to 512), a map line (said nearby, a spell, a server command) of `chat_maxline` − 26 or
  more, and any line of 486 or more, and tells its administrators that the player tried a too long line
  (`clif_validate_chat`; the 486 holds for every kind because of how its condition is written). The Mana client
  sends whatever is typed and the server drops it. Here a line the player types is measured in UTF-8 bytes,
  after its item links are put in, against what the server takes, leaving a byte for the line's ending: with
  255, 227 bytes for a map line and 253 for a whisper or a party line; with 512, 484 for each. One longer is
  not sent, neither cut nor dropped: a notice says it is too long and it stays in the field. The field holds
  200 letters. A game whose server sets another `chat_maxline` says so in its game file (`chatMaxLine`, see
  [the game file](game-file.md)); the default is tmwAthena's own, 255, which is safe on any server.
- What the server tells every player. An announcement (`SMSG_GM_CHAT`: an administrator's `@broadcast`,
  `@localbroadcast` or `@kami`, a script's `announce` or `mapannounce`, a broadcast from `ladmin`) shows for 6 to
  12 seconds (longer the longer it is) as a small line of its own low on the screen, whether the chat is open or
  not: over the chat log (over the chat window while it is open, else over the shortcut bar and the chat button),
  the newest lowest, up to three, never over the local player (its drawing and its name) nor the HUD, the notices
  or the cards at the top. Where they would reach the local player they go beside it when that shows more of them
  (a phone held sideways); those with no room, the oldest first and the newest too when even it does not fit (a
  phone with the chat open), go out of sight, still read by a screen reader; the chat history keeps them all.
  Each counts with its own width (its lines start at the left), so a short one that ends short of the local
  player stays beside it; the player counts as its tile's width (or its name's) from its drawing top to its name.
  Their place is worked out again only when what it depends on changes (the screen, the chat window and its emote
  picker and height, the chat log, the shortcut bar and its height, the notices and cards, the party list, where
  the local player is on screen and whether it sits), not every frame. They sit away from the middle of the
  screen, where the fight is, and a screen reader reads each politely. With who announced it when the server says
  ("name : text", as an administrator's comes; the packet does not tell an administrator's from a script's,
  so the part before " : " counts as a name only if it can be a character's name, 4 to 23 of the letters the
  server allows: a script that writes "Fair : today at 3" is still shown as announced by "Fair"); in the chat history it is a line of its own look, and it is not
  repeated in the chat log over the map. The message of the day (tmwAthena's "This
  server is Free Software, for details type @source in chat", the first line signed "Server" that a connection
  brings) goes only to the chat history, once per session: a reconnection brings it again and it is not added
  twice. It is a licence notice: it stays reachable in the history (until `/clear`) without covering the game.
  The server has no shutdown countdown: tmwAthena stops on a signal without telling the players, and the
  players see a lost connection.
- Whispers. A player's tab opens, or comes to the front, from `/w name` alone, a tap on a line that player said
  (nearby or in the party chat), the player menu's "Whisper" and a tap on its name in the online list; from the
  keyboard, `/w name text` or `/w "name with spaces" text` whispers one line, which goes to that tab (opened if
  needed) without changing the open one. In a whisper tab or the party tab each line names who said it; over
  the map, a whisper still says "(private)" or "To name". A whisper that was not delivered (not online,
  ignored) gives a notice and is struck through in its tab; one that arrived gives none. The chat window closes
  after a line said to everyone and stays open after a whisper.
- Who is online: the "Online" button of the chat window, or `/who`, asks the server for the list
  (`CMSG_ONLINE_LIST`: every player on the server with its level, hidden GMs left out); tapping a name opens
  that player's tab.
- Chat commands: a line that starts with `/` is a command of the client and is never sent as chat: `/w`
  (also `/whisper`, `/msg`), `/who`, `/where` (the map played and the local player's tile, "test-1, coordinates: 16,
  28", as the Mana client's), `/me text` (sent as `*text*`, as the Mana client does), `/ignore`,
  `/unignore`, `/clear` (empties the open tab, as the Mana client's), `/help`;
  an unknown one answers with a notice. A line that starts with `@` is a command of the server and travels as
  it is.
- The send button beside the chat field is a paper plane (its HUD icon `send`: the client's line drawing, or the
  game's picture), at least 48 px wide, with "Send" as its label for screen readers and its title.
- In the chat field, as in the Mana client (`gui/widgets/textfield.cpp`): Up and Down bring back the typed lines
  of the session, lines and commands (the last 50, only in memory; Down past the newest gives back what was
  being typed), and Tab completes the word before the caret: after a `/` at the start, with the chat's
  commands; elsewhere with the names of the players and NPCs in sight and of whoever spoke or was whispered to
  in the chat history (in quotes after a command, when the name has spaces). A second Tab goes to the next
  match, in alphabetical order; the Mana client instead completes only what the matches share.
- Parties (`js/party.js`), tmwAthena's, as in the Mana client and with less to do by hand. **Inviting creates
  the party**: the player menu of another player has "Invite to party" (`/party name` does the same for a player
  in sight, the Mana client's command), and a player in no party gets one in that same gesture, named after the
  local player (printable ASCII and 23 bytes at most, which is what the server takes). A party lasts while it has
  a member, so that name may be taken, by a party the player started and left to others or by anyone: the
  client then tries it four more times with four digits picked at random after it, 2 s apart, and if the server
  takes none it asks the player for a name, in the party window (a notice with a button opens it). Once the
  server says the party exists, the client asks for experience sharing on and item sharing off, and sends the
  invitation. A creation the server never answers is said after 5 s; where the server wants a skill to create
  or join a party (`basic_skill_check`) it answers `SMSG_SKILL_FAILED`, which is said in words too. Any party
  member can invite: the server asks for no leader. The server takes one creation and one invitation every 2 s
  from a player and drops the rest in silence, so the client sends each kind at that pace.
  **The party invitation** shows to the other player as a trade request does, a card with who invites, the
  party's name, "Accept", "Decline" and "Decline and ignore"; it takes no key and no focus. The two cards go
  under the party's place of the HUD, wherever it ends (and under a notice with a button), so a tap meant for
  the party list never lands on a card. The server checks neither sight nor map before it relays an invitation,
  and the packet names only the account that invites: the client knows the name of a player in sight, and
  asks the server for the name of any other (`CMSG_NAME_REQUEST`, answered for any player online; 2 s at most,
  then the name that account had when last seen in the session, or none) before it shows anything. An
  ignored player's invitation is declined without showing it (the Mana client's rule), from out of sight too.
  After a decline, the same account's invitations are declined unseen for 5 s, and for twice as long after each
  further one, up to 10 minutes. A player holds one invitation at a time and the server keeps it until it is
  answered, refusing every other meanwhile: one left unanswered is declined after 30 s. The server would add a
  player who accepts to the new party without taking it out of its own cleanly (it tells the wrong party that
  the player left, and the clients end up apart from the server): so an invitation cannot be accepted while in
  a party or while one is being created (the card then has no "Accept"), and inviting without a party declines
  the invitation that waits first. Who invited is told the answer: not joined (declined, busy, or another
  character of that account is in the party), already in a party or with an invitation waiting, the party
  full (120 members).
  **The party list**: while in a party, the HUD's left column shows, under the settings button, the other party
  members (not the local player, whose bars are on the player card): each one's name and, when the server tells
  it, its HP as a bar. The server sends a member's HP only to the members who have it in sight, once a second
  when it changed: a member on this map but out of sight keeps its last bar, paler; one on another map or
  offline shows dimmed and without a bar. Those on this map come first, then those elsewhere, then those
  offline; four rows at most, then "+n more". It is 128 px wide, hides with the other buttons while a window is
  open, and touching it opens the party window. Without a party the same place has a "Party" button.
  **The party window** (`F11`, the Mana client's key for its social window): the party's name, every party
  member in the server's order (the leader marked, "Offline", or the map of one on another map), the two
  sharing switches and "Leave the party". The party leader has "Kick" on every other member, which asks first
  (the question goes with the window). The switches show what the server last said: a tap asks the server and
  its answer moves them; one packet sets both, so a second switch tapped before the first is answered carries
  the first too. Only the party leader can move them here, although the server would take the change from any
  member; in a party whose leader left (it goes on without one, and nobody can kick) any member can. The
  server refuses experience sharing, and turns it off when a member joins or changes map, while the levels of
  the members online are further apart than its `party_share_level` (10 by default): the client says so in
  words. Item sharing is kept and told by the server, which does nothing else with it (no code of tmwAthena's
  map server reads it). A leave the server does not answer within 5 s can be asked again.
  **Party chat**: while in a party, the chat's party tab sends the next lines to the party; `/p text` says one
  line from any tab, and `/p` alone opens the party tab. The server sends a line to every party member wherever
  they are, the one who said it included, so a line shows once it comes back; it has its own color, goes to the
  party tab and over the map, has no speech bubble, and an ignored player's is dropped. The open party tab
  lasts through a lost connection, after which the server tells the party again. A line written for the party
  is never said to everyone instead: when the player was kicked while writing (the party tab goes, the general
  tab opens) or the party is not there yet, the line stays in the field and the chat note says there is no party.
  What happens to the party (started, joined, a member joining, leaving or kicked, the sharing changed) is said
  in a notice and kept as a line of the chat history; the party the server tells on entering the game is no
  news. Leaving and kicking reach every member as the same packet: who is taken out without having asked reads
  "You are no longer in the party". A party member's name over the map is drawn in the Mana client's party
  color (an administrator's green wins), and the hover card and the player menu say the party of a member even
  when the server never sent it with the name. A party knows a member by its account: another character of
  that account, seen on the map under another name, is not taken for the member. The place the server sends for
  the members on the same map (`SMSG_PARTY_UPDATE_COORDS`) is their party dot on the minimap (see "Minimap"). A lost connection, a
  change of character or a log-out forgets the party; the server tells it again on entering, and after every
  map change of a member.
- Death. The local player dead sees the death card, not an overlay: a small card, where the trade request and
  the party invitation show (first of the three, under the party's place of the HUD), that says it died and
  offers "Respawn"; the map stays in view, with whoever comes near, and the camera shake still happens. With no
  party one tap respawns (`CMSG_PLAYER_REBOOT`; the button waits 3 s before it can ask again); in a party the
  card asks first, in itself, with "Wait" and "Respawn", since a party member may come to help. "Wait" comes
  exactly where "Respawn" was, under the finger that tapped it, and the "Respawn" that answers goes below it;
  and a button that respawns takes no tap for half a second after it comes under the finger without the
  player's doing (the card showing, the question showing, the question going because the party did), as the
  player menu does: a double tap, or a tap on its way to something else, never respawns. On a phone held
  sideways the cards go to the top of the screen, between the player card and the minimap, clear of the chat
  field (three cards at once do not fit there). Whatever the player opens is over the cards, however tall a
  game's texts and controls make it: a window, the bag, a dialog, a shop, the trade window, the storage window,
  the chat and the enlarged minimap; a card never takes a tap meant for them, and shows again when they close (a
  trade request or a party invitation that arrives behind a tall window waits there, and is declined by itself
  after its 30 s if never seen). The card takes no key, as the other cards: Enter writes in the chat as always
  and never respawns, a button reached with Tab is pressed with Enter or Space as on any page, and Escape, with
  nothing else to close, takes the question back. It goes when the server says the player is alive again: the
  map change of the respawn, a resurrection (`SMSG_BEING_RESURRECT`), or a reconnection, which the server
  answers with the player alive on its save point (the reconnection's overlay takes the card's place meanwhile).
  What the server refuses a dead player is not asked of it (tmwAthena answers each such packet by telling the
  death again; `clif.cpp`, the `pc_isdead` checks): walking, attacking, sitting, picking up, talking to an NPC,
  and using, equipping, unequipping or dropping an item. A tap on the map, on the sit button or on a shortcut
  says "You cannot do that while dead" (once in a while, not at every tap), the shortcuts and the sit button are
  dimmed, and the bag shows its items with their buttons unavailable and a line that says why; a shop open
  closes. A dialog open is covered, not ended: tmwAthena holds the NPC through a death (`pc_damage` leaves
  `npc_id` alone) and lets go of it only at the map change of the respawn (`clif_parse_LoadEndAck`); a player
  resurrected where it fell (an administrator's `@revive`, a script) finds the dialog again and answers it,
  where a dialog ended at the death would leave the server waiting and the player unable to walk until the
  next map change. A respawn ends it. What the server takes from a dead player works: the chat,
  whispers and the party chat (it relays each as anyone's), emotes, the online list, raising a stat, and
  everything of a party (inviting by `/party`, answering an invitation, leaving, kicking, the sharing); status,
  quests, settings, keys and the party window open as always. Trading is this client's own rule: the server
  would go on with a trade (`trade.cpp` asks nothing of a dead player), but a dead player trades with nobody
  here; a trade under way is cancelled at the death (said once: the server's cancel is no further news), a
  request sent is withdrawn and one waiting for an answer declined, and a trade request that arrives while dead
  is declined, with a notice that says so once per player and death. The storage follows the same rule: it
  closes at the death and stays closed while dead (see the storage). The player menu does not open while dead,
  and `/trade` says it cannot be done. Others see a dead player lying where it fell with its name under it, in
  its usual color, and its speech bubbles right above the body (20 map pixels over its feet line, not over a
  head that is no longer up there); a dead monster shows neither, as before. In the party list a dead member has
  the word "Dead" beside its name, both in the color of that, on the name's own line (the row is as tall as any,
  so nothing under the list moves); the party window says it under the name, for the local player too. A member
  in sight is dead by what is seen of it; one out of sight on the same map, when it was dead as it left the
  sight or by an HP of 0 last told (the server tells the HP of members in sight only, a dead one's within a
  second). Nobody tells that a member out of sight lives again, so the client takes it from what it learns: the
  member left the sight otherwise than by distance (the map change of its respawn, a log-out), the server told
  it at another place than the one known (the dead do not move), it went to another map or offline and came
  back, or the local player changed map. Then the mark goes, and the HP of 0 with it. A character cannot enter
  the game dead: tmwAthena saves a dead player alive on its save point when it leaves (`pc_makesavestatus`), and
  a death that comes with a map change is told after it and shows the card.
- Trade between players (`js/trade.js`), as in the Mana client against tmwAthena. Another player's action ring
  offers "Trade"; its "Look" (or a click on a computer) opens the player menu: under its name, its level, party and
  PvP channel when the server tells them (what the hover card says on a computer), then "Trade", "Invite to
  party", "Whisper" and "Ignore", and "Attack" where the server allows fighting between players (see below). For
  half a second after it opens the menu takes no tap: the second tap of a double tap would press the button it
  finds there. `/trade name` asks a
  player in sight (the Mana client has no such command). The client walks within 3 tiles first (the server
  takes 4, on the same map). The request shows to the other player as a card under the minimap with "Accept"
  and "Decline"; it takes no keys and no focus, so a dialog, a shop or the chat open goes on as it was. The one
  who asked sees "Waiting…" with "Cancel". A request not answered in 30 s is declined (or withdrawn) by itself:
  while it waits, the server holds both players as trading and lets neither use a shop, and a player who buys
  or sells, or turns to an NPC, with a request waiting declines it first. A request from an ignored player is
  declined without showing it, as the Mana client does; the other player is told it was declined.
  The trade window: the other's offer first, then one's own, each item with its icon, name and amount, and the
  coins; under them the bag (what is not worn and not offered yet) with an amount and "Offer N", and a field for
  coins. "Confirm my offer" freezes it (the server takes no change after that); once both are confirmed the
  window says in words what each side gives and gets, and "Agree to the trade" works after 1.5 s. tmwAthena
  does not undo a confirmation when the other offer changes, and neither does the Mana client: an offer can still
  change after the other player confirmed, until its own player confirms. So whatever the other adds or changes
  after the local player confirmed is marked "changed" and a warning says so, at the step where the player
  agrees. Items go in once and cannot be taken out (the protocol has no way; the server cancels the whole trade
  if one slot is sent twice: the client never does); coins can be changed to another amount, never back to
  none (the server ignores 0). An item offered leaves the bag until the trade ends; on a cancel the server gives
  it back. Every answer of the server is told: too far, not in the game, busy (talking to an NPC), declined, no
  answer, the other carries too much or has no room, an item that cannot be traded (the server's English line
  is replaced), cancelled by the other, the other left, done (with what was received), and what came back
  because it no longer fitted. A lost connection closes the trade (the server cancels it on its side). Escape
  cancels the trade, as closing the Mana client's window does; Enter presses its main button; neither does
  anything in the first half second after the window opens (an Enter meant for the chat) nor under an overlay.
  The game takes no action while the window shows, as with a shop.
  What the client does on its own, besides what the server enforces (`js/trade.js` lists each case):
  - The window opens only for the one who asked or for the one asked after tapping "Accept", whatever answer
    the server relays. A request that arrives while the client waits for its own answer, or has a window open,
    proves the server no longer holds that: the new request shows.
  - When the server ends a trade on an answer that does not belong to it, the client says the trade ended
    abnormally, puts its bag view back as the server has it, and clears its offer before its next trade: a
    request that arrives is answered with a cancel (the player is told to have it asked again), and its own
    request goes out, is cancelled at once and goes out again 2 s later. Any other answer while a window is
    open gets a real cancel.
  - The server drops, without a word, a second packet of a kind within 100 ms, or a second request within 2 s:
    the client sends its trade packets in order and spaced, says "wait a moment" to a request too soon, and
    gives an item back to the bag view if the server never answers its offer.
  - From the tap on "Confirm" the own offer is frozen; the other's changes from one second before that tap on
    are marked "changed".
  The server's configuration can turn trading off: `serve.py --no-trade` writes `"trade": false` in
  `config.json`, and then the player menu offers no trade, `/trade` says it is off and requests are declined.
- Storage (`js/storage.js`), as in the Mana client against tmwAthena: the items an account keeps on the server,
  shared by its characters. A script opens it (`openstorage`: a banker's dialog, a chest with no dialog), and so
  does an administrator's `@storage`. The server sends the stored items in two lists, neither when it would be
  empty, and then `SMSG_PLAYER_STORAGE_STATUS` (slots used and slots there are), which is what opens the storage
  window, as in the Mana client: the lists wait for it, and an empty storage opens on it alone. A list that
  comes while the storage is open is all there is of its kind, and replaces what was told.
  The storage window: what is stored, with "used / maximum" as the server tells it, over what the character
  carries (as the bag orders it), the same on a phone and on a computer; on a phone held sideways the two lists
  go side by side. A search field narrows both lists to the items whose name holds what is typed (the Mana
  client's storage window has one; a storage has 500 slots). A tap on an item there is one of moves it to the
  other list; of an item with an amount above one the amount is chosen first: `−`, `+`, "All", or written in its
  field (a numeric keyboard on a phone; whatever is typed is brought within what can be moved), then "Store N"
  or "Retrieve N". The place where the amount is chosen is always there, with a hint while nothing is picked, so
  that picking moves nothing under the finger. For 350 ms after a move is asked, and again after the lists flow
  anew (the server's answer came, however late), they take no tap: a double tap would move whatever came to
  stand there. While a move of a slot waits for its answer (up to 5 s) no other move of that slot is asked: the
  server would drop it without a word. What is equipped is listed with its mark and can be stored: the server
  unequips it. No notice is shown per item moved: the two lists show it.
  While the storage is open the server takes no walk, attack, sit or drop, and neither does the client ask
  (`canAct`); the HUD's buttons are hidden as under any window. A dialog whose script waits for the storage to
  close (a banker's that goes on afterwards) stays alive out of sight behind the window and shows again, with
  the script's next lines, when it closes; it takes no key meanwhile. The buttons of a dialog that come under
  the finger without the player's doing take no tap for 350 ms (a key is not held back): those of a dialog
  that shows when the storage window goes, of one a script opens by itself, of one back in sight after a
  resurrection; a tap on its way to what was there would pick an option. What follows the player's own answer
  ("Next", an option, a prompt's "Accept") within 2 s takes a tap at once. A script that closed its dialog first
  (`close2`), or had none, leaves nothing behind.
  Closing (the window's button, Escape) sends `CMSG_CLOSE_STORAGE` and closes at once; a field of the window
  that had the focus lets go of it. The server answers with `SMSG_PLAYER_STORAGE_CLOSE`; until that answer
  comes, a status the server sent before it heard the close (that of a move just asked) does not open the window
  again: it is held, and forgotten with the answer. With no answer in 3 s (the server held no storage open), a
  status held opens the storage after all. The server takes one close every 100 ms: each close waits its turn after the one
  before it, whether that one went out or still waits. A close the server never answers within those 3 s, with
  no status since, is told once more (the server answers every close of a storage it holds open), unless the
  player talked to an NPC meanwhile: a storage that opens then is one asked for. The server's `SMSG_PLAYER_STORAGE_CLOSE` also closes the window when it comes by itself: the
  server sends it when the player answers a trade request, accepting or declining (`trade.cpp`,
  `trade_tradeack`). The server closes the storage without a word on a map change, a respawn and the end of the
  session (`pc_setpos`, `map_quit`): the client then closes its window and sends nothing, at the map change's
  packet and on a lost connection (the Mana client keeps its window, whose moves the server then drops). A death
  alone closes nothing on the server, which would go on storing and retrieving for a dead player (as read in
  `pc_damage` and `storage.cpp`; not played against it). The client keeps no storage open while the local player
  is dead, as it trades with nobody then: at the death the window closes as if the player had closed it
  (`CMSG_CLOSE_STORAGE`, so a banker's script goes on and nothing is left waiting), with the notice "The storage
  was closed: you are dead."; a storage the server opens for a dead player (a script that opens it by itself: a
  dead player talks to no NPC) is closed the same way at once, never shown and with no notice. One case leaves the window open over a
  storage the server closed: a script that sends the player to a map the server does not have while the storage
  is open (`pc_setpos` closes it and then gives up, sending nothing); the moves then do nothing, and the script
  that opened the storage never goes on, in any client.
  What the server refuses without a word is not asked of it, and said instead: a new slot in a full storage,
  more than 30,000 of an item in a slot (the amount offered stops at what still fits; stackable items of the
  same id share a slot, equipment never does), and anything while a trade request waits, the player's own or
  another's, since the server drops both moves while it holds the player as trading. The server does not pace
  the two moves (their flood rate is off, unlike the trade's packets), so nothing is queued. An item that cannot
  be stored (mode 8 of the server's item table, which no client data tells) is refused by the server with a line
  in English: the client takes that line, says "… cannot be stored." in its own text, dims the item in the list
  and does not ask for it again in that session. Any other line of the server that comes while a store waits for
  its answer (a server that words its refusal otherwise) is shown as it is, as a notice over the window and in
  the chat, and marks nothing. A retrieve that the bag or the weight refuses comes as a refused pick-up
  (`SMSG_PLAYER_INVENTORY_ADD` with a failure): the notice gives the reason and names the item last asked for.
  `SMSG_PLAYER_STORAGE_ADD` carries the amount added, not the total, and no item type: amounts of the same item
  add up in the slot, another item takes the slot alone, and whether a new slot holds equipment is what the
  inventory said of the item just stored (the client data's type when nothing was). A list from the server is
  drawn as what holds of it: a slot told twice keeps the last, a slot outside the storage, without an item or
  without an amount is left out, and names and amounts are only ever text. The window is drawn again only when
  the storage, the inventory, the search or the pick changed (not at every change of HP), and a slot already
  drawn is kept as it is and where it is: a move in a storage of hundreds of slots makes anew only the slot it
  changed.
  Whoever asks a player for a trade while a script holds that player's storage open is told it is busy, by the
  server. A trade request or a party invitation that does arrive (a storage opened by `@storage`) shows as a
  card behind the window, as with any window.
- Fighting between players, only where tmwAthena allows it (`battle.cpp` `battle_check_target`, `pc.cpp`
  `pc_iskiller`): on a PvP map, which the server says on entering it (`SMSG_PVP_MAP_MODE` 1; it sends nothing on
  entering another map, so every map change starts without it), or between two players of the same PvP
  channel, which the server tells for every player in sight and for the local player (`SMSG_PVP_SET`): any
  player joins channel 1 with `@pvp` (GM level 0), an administrator sets a channel with `@charpvp`. The Mana
  client offers "Attack" on any player and ignores those packets; here the player menu offers it only there,
  and elsewhere it does not show. A player is attacked only by that option (of the player menu or of its action
  ring), by the thumb button while that player is the target or hit the local player, or by an explicit key, X or
  Left Ctrl with that player as the target picked with Q: a tap on a player only makes it a target for spells
  (marked as any target; X and Left Ctrl leave it alone and go for a monster). An attack on a player that stops being allowed (the map or a channel
  changes) stops, also one still on its way to the player (it is not sent on arrival, nor while following the
  player), and a notice says why: the local player is no longer in PvP, or the other is not in its channel.
  While the local player can fight other players (a PvP map, or its channel 1 or more), the PvP sign shows on
  the player card, after the name and before the status icons: "PvP" on the `--pvp-sign` color, its accessible
  name (and the card's) saying whether it is the map or the channel and which; the server's chat line was the
  only trace before. The server keeps the channel for the whole session (it survives death and map changes)
  and tells it again on every map entered (`clif_spawnpc`), so the sign comes back after a map change and a
  respawn; a reconnection is a new session on the server, which starts it at channel 0, and the sign goes. The
  player menu says another player's channel under its name ("PvP channel 2") when it is 1 or more, and so does
  the hover card. A player who leaves the sight takes its channel with it: the server tells it again when the
  player comes back into sight. Another player's blow on the local player shows as a hit on a player (red, the Mana client's
  color) and is told by name ("X attacks you!"), once every 10 s per attacker. Known limits: channel 1 is not
  allowed on a map with the `nopvp` flag, which the server does not tell (it refuses the blows without a word);
  a script's `setpvpchannel` sends nothing, so such a change shows only when the server announces the player
  again; a channel above 1 (set with `@charpvp` or `setpvpchannel`) the server drops back to 0 without a word
  the next time it recalculates the player's stats (`pc.cpp` `pc_calcstatus`, lines 1161-1162 and 1664-1665:
  equipping, a level, a status effect…), and the client keeps showing the old channel (sign, menu, Attack)
  until the server announces that player again. The map's flag was tested only with packets fed to the client (the smoke
  test's `fighting between players` step); the channels were tested also against the server, with two players
  typing `@pvp` (`pvp channel` step), whose blows the server dealt.
- Ignoring a player (`js/ignored.js`): `/ignore name` (or `"name with spaces"`), `/unignore name`, and `/ignore`
  alone lists who is ignored. Without typing: tapping a line of that player in the history (or its name in the
  online list) opens its tab, and the "⊘" button beside the tab strip, there on a whisper tab, ignores it, or
  stops ignoring it.
  What an ignored player says nearby (line and speech bubble), whispers and shows (emotes) is dropped; what is
  already in the history stays. tmwAthena has no ignore list (it delivers every whisper, so the sender sees its
  whisper delivered and is not told), and the Mana client keeps its own on the client too
  (`playerrelations.cpp`); here it is one degree, ignored or not, kept in the browser's storage per server and
  account, compared without regard to case.
- Emotes, as in the Mana client: the list of the client data's `emotes.xml` (43 in the base), each shown over
  the being as the effect it names (`graphics/emotes/*.xml`, played by the particle engine: about 1.5 s,
  rising and fading, as there). On a computer, Alt + `1` … `0`, `-`, `=` show the first twelve (the Mana
  client's factory emote shortcuts); on a phone, the "☺" button of the chat opens the emote picker, in place of
  the history, with all of them; tapping one shows it and closes the chat. Everyone near sees it: the server
  sends it back to the whole area, the local player included (`SMSG_BEING_EMOTION`), and the client shows it
  only then. The server takes one emote a second from a player and drops the rest; the client sends one every
  1.1 s at most and drops quicker presses. An ignored player's emotes are not shown. The emote images were
  already in the base's client data; nothing was added.
- Bag: a window with the icon and amount of each item. Tapping one shows its name and description, what it does
  and what can be done with it: use, equip, unequip or drop.
- Undroppable items, which the Mana client does not tell apart: the bag offers no "Drop" nor "Drop all" for
  them, and no drop of one is ever sent. tmwAthena has items it does not let go of (`ItemMode::NO_DROP` in its
  item table, unless the account's level is 60 or more) and never tells the client which: it answers the try
  with a line of chat in English, "This item can't be dropped." (`clif_parse_DropItem`), which the Mana client
  shows as it comes. Here a game can say it ahead in its client data, with `drop="false"` on the `<item>`, an
  attribute of this client's own that the Mana client reads as nothing (anything but `false`, or no attribute, is
  an item like any other); it reaches the client through the item index (`serve.py`, `"u": 1`) or from the file
  itself where there is no index:

  ```xml
  <item id="9102" name="Family ring" type="equip-ring" weight="1" drop="false"/>
  ```

  And the server's refusal teaches the rest. That line, written by the server to this player (the same words
  said by a player are chat like any other), never goes to the chat: a notice says it in the client's words
  (`bag.cannotDrop`, which a game's texts may change). The item's id is remembered until the session ends, so
  that its buttons go, only when the drops the client asked for that still wait for an answer are all of that
  one item. A drop stops waiting when the server removes the item from its slot (a drop that went through),
  when a refusal comes, or at a reconnection, and never by time alone: the refusal of a drop asked over a
  connection that hung may come after a drop of another item was asked. The server answers nothing to a drop
  while trading or with the storage open, of a slot it holds empty, or that comes within 50 ms of the one
  before, so with none waiting, with drops of several items waiting, or with more than 8, the refusal is said,
  nothing is remembered and whatever waited is forgotten: the next try tells which. The server's two other
  refusals of a drop ("Can't drop items here.", "Can't drop items right now.") stay lines of chat as they come.
  The client data's word hides the buttons for an administrator too, whom the server would let drop the item.
- What an item does (item facts), in the bag and in the shop, under the description: the same facts as the Mana
  client's item popup (`gui/itempopup.cpp`, from the `fields[]` table of `resources/itemdb.cpp`), in its order:
  attack, magic attack, critical chance, accuracy, evasion, attack speed, attack range (left out when it is 1),
  defence, magic defence, critical defence, HP, max HP, mana, max mana, the six stats, the level and the stats it
  needs; then the free text of its `effect` and its weight (the server's unit, as the status window shows it).
  Values that add are signed (+2), and one that takes away shows in another color. A usable item that gives HP
  or mana says it heals that much ("Heals 15 health"). The facts come from the client data's `<item>`
  attributes through the item index (`serve.py`, `"f"`, `"e"` and `"w"`); the effect text is in the data's
  language, like the names.
- Shortcut bar: a row of 12 numbered places over the bottom buttons, as the Mana client's, on a wide screen; on a
  narrow phone the first 5 (the others keep their shortcuts, and show on a wide screen). It shows only while it
  has a shortcut on screen and no window is open; a wide screen too narrow for twelve beside the action buttons
  gives it a second row, over the first, and the chat log goes over both. An item gets there from the bag: with
  an item that can be used or equipped selected, "Add shortcut" starts the place choice, and for an item that is
  on the bar the same button removes it.
  The place choice (where the Mana client has the player drag the item onto a place of its shortcut window): the
  windows step aside, the map dims, and the bar shows every place on screen, the empty ones too (with their
  number), under a line that names what is placed and a "Cancel". A tap on a place, or its number key, puts the
  item there, in place of whatever that place held (which leaves the bar); Cancel, Escape or a tap anywhere else
  puts nothing, and the tap does nothing else (no walk). Either way the windows come back as they were, the bag
  with its item selected, and the keyboard's focus goes back to the button it was on; at the start it goes to the
  first place, so Tab and Enter choose too (Enter and Space choose the place with the focus also when the choice
  began by a tap). While it shows, a filled place is heard as one whose shortcut would be replaced; a screen that
  turns (to a narrow phone) redraws the places it offers, and the keys of the places no longer shown choose none. A dialog, the chat or a window that opens meanwhile ends it, putting
  nothing. The same choice comes from the skills window's "To the bar" and its written spells; and an item
  dragged from the bag (or an equipment box) onto a place goes there in one gesture: on a wide screen the bar
  shows every place while an item is dragged, over the windows, above the highest one open.
  As in the Mana client, a shortcut belongs to its place: removing one leaves that place empty, and the
  others keep their place and their key. An empty place is drawn, as an outline that does nothing, only
  before a shortcut; the empty places after the last shortcut are not drawn. Tapping a
  shortcut does what the bag's main button would: use the item, equip it, or unequip it if it is worn; the
  keys `1` to `0`, `-` and `=` (shown on each place where there is a keyboard) do the same while no text field
  has the focus and no dialog, shop, trade or storage window shows. Each shortcut shows the icon, the amount (of
  what stacks) and a mark when equipped. As in the Mana client, a shortcut is set to an item, not to a slot,
  and stays when the character runs out of it: dimmed, with a 0. Tapping it then uses nothing and gives a
  notice that none is left, with a button that removes the shortcut (the bag no longer shows the item); that
  notice stays 7 seconds, under the minimap. Holding a shortcut is no gesture: it removes nothing. A bar
  stored before the places were fixed (a plain list of items) still loads. The bar is kept in the
  browser's storage, per server and character, and nothing of it goes to the server: another device, another
  browser, or the same page opened through another address starts with an empty bar; where storage is
  blocked, the bar lasts for the session. A place can also hold a spell shortcut (see the skills window): it
  shows the icon of the skill that gave it, or else its first word, and a tap or its key casts the spell.
- Equipment window (`F4`, and the HUD's "Equipment" button beside "Quests"), as the Mana client's: the local
  player drawn as it stands among a box per equipment slot, eleven by the Mana client's names (head, necklace,
  torso, gloves, weapon, shield, ring 1, ring 2, legs, feet, ammunition: `js/equipment.js`, by the bits of the
  server's positions; an item goes in the box of its lowest bit, as the Mana client's `getSlot`). On a narrow
  phone and a phone held sideways the boxes are a compact grid beside the local player; on a wide screen of some
  height they stand around it, where the Mana client places them. The local player takes all the room the boxes
  leave it (a column 96 px wide and three boxes high on a phone, 160 by 232 px on a wide screen) and is drawn there
  as large as whole pixels of the screen allow, sharp: sized for what it paints standing, walking or sitting, its
  hat and the weapon in its hand included, so the size holds while it moves and a tall hat makes it smaller, never
  cut (bare-headed with the base data, 2.3 CSS px per map pixel on a phone and 3 on a computer; under a top hat, 2
  and 3). What an attack swings farther has the rest of that room. A filled box shows the item's icon
  (the ammunition's with its amount); an empty one, a short name of its place on the body (`equipment.short.*`,
  which a game's texts may change for its language; the full name is what a screen reader hears). A two-handed weapon also shows, faded, in
  the shield's box, as there. Tapping any box, filled (the faded one too) or empty, opens its equipment choice
  under the boxes (beside them, held sideways), on every screen; tapping the box again closes it. First what the
  box holds, marked equipped, with its description and all its item facts (what it needs, its effect, its weight),
  all its item card showed; then every item carried and not worn that goes
  there, in the inventory's order, with its icon, its name and its **differences**: for each item fact that is a
  number (attack, magic attack, critical chance, accuracy, evasion, attack speed, attack range, defence, magic
  defence, critical defence, HP, maximum HP, mana, maximum mana, the six stats, and weight) and would change, a
  chip with ▲ when it is better or ▼ when it is worse, the fact's name and the signed difference ("▲ Defense +3",
  "▼ Weight +8"), in green and red besides (`--difference-better`, `--difference-worse`). More of a fact is
  better, more weight is worse; a fact that would not change shows nothing ("Changes nothing" when none would).
  The differences are against everything equipping the item would unequip, as tmwAthena's `pc_equipitem` decides
  it (`js/equipment.js`, `takenOff`): the item in that slot; both a weapon and a shield for a two-handed weapon (the
  row says what else comes off: "also takes off Wooden Shield"); nothing when nothing is there (an attack range
  of 1, a bare hand's). An attack range counts the longest of what is worn, the others their sum. A value in
  percent ("10%", as The Mana World's data gives some attack speeds and stats) is compared only with percents, a
  difference of its own ("▲ Attack speed +10%"); a value that is no number ("fast", "5+") is shown as it is, on a
  plain chip, when it is not what comes off ("without" it when the item has none), so a row never says it changes
  nothing while one differs. An item whose client data asks a level (`level`) above the local
  player's is dimmed, with "Needs level N", and its button is unavailable; the server's other refusal, the
  other gender's item, the client data does not tell, so that item is listed as any other and the server's
  refusal names it. A row tapped is selected and shows its button under it: "Put on" and the item's name, or for
  the one equipped "Take off" and its name (which also takes off the ammunition: the server answers
  `SMSG_PLAYER_UNEQUIP` with the ammunition's position); either closes the choice. The client never says which
  item is best. Each row's accessible name says its name, whether it is equipped, the level it lacks, each
  difference in words ("better: Attack +5") and what else comes off; the arrow keys go from row to row, Enter
  selects one and Tab reaches its button. The Mana client has no such list: there an item is dragged from the
  inventory, which a phone cannot do, and its item popup shows an item's facts without comparing them. On a
  computer, the pointer resting on an item of the bag for 350 ms shows its **item tip** beside it, never over it:
  its name and, for an item that can be equipped and is not, the same differences; for any other item, its item
  facts. A finger shows none. An item of the bag dragged onto the
  window is equipped (the server picks its slot), and an item dragged out of a box and let go outside the window
  is unequipped, as there; on a wide screen with room for both (taller than 500 px, or with a mouse) the bag
  stays open beside the window (the window on the left, the bag on the right) when either is opened while the
  other shows, and the window's "Bag" button (only there, and while the bag is closed) opens it beside: on a
  tablet nothing else does, since the HUD's buttons hide while a window is open. With a mouse a press that moves
  6 px drags. With a finger, only where the bag has that room: a hold (the finger still for 350 ms on an item of
  the bag or a filled box) lifts the item, which then follows the finger, and the page does not scroll under it;
  a finger that moves more than 10 px before that scrolls, as always, and lifts nothing, and a finger lifted where
  it was put down is a slow tap, which selects the item or opens its card as any tap. Only the bag's items and
  the equipment boxes hold a touch's moves back (once an item is lifted): scrolling anywhere else never waits for
  the page's script. A phone, upright or held sideways, has no dragging. Dead, nothing is equipped or unequipped (the dead-player notice). An equip or
  unequip of an inventory slot waits for the server's answer, and a moment (350 ms) after it, before another
  request of that slot goes: a double tap asks once, where the second tap would be refused, or would take off
  what the first put on once the bag's button turned into "Unequip". A refusal (the item's level, the
  character's gender) names the item. The choice goes with the window (its ✕, `F4`), and the window opens again
  with none.
- Outfits (`O`, and the equipment window's "Outfits"), as the Mana client's outfit window: 15 outfits, one shown
  at a time (◀ and ▶ go round), each a list of items without repeats and its "Unequip first" (on for a new
  one). "Put on" (or Right Ctrl with `1` to `0`, `-`, `=`, `Backspace`, `Insert` or `Home`, for the outfits 1 to
  15, from anywhere but a text field, a dialog, a shop, a trade or the storage window, as the shortcut keys) takes
  off first, when Unequip first is on, everything worn that is not in
  the outfit, and then equips each of its items the character carries and does not wear, in one burst (the
  server paces neither request). Of a kind of item (the client data's type) an outfit holds more of than can be
  worn at once (one; two rings), it puts on the next ones in line after those worn, as there. An outfit of which
  nothing is carried says so and sends nothing. Items come in by "Add" (the items carried that can be worn and
  are not in it, one tap each), by "Take what I wear" (the outfit becomes what is worn now) and by dragging from
  the bag onto the window (with a mouse, or a finger after a hold where the bag has room beside it; the window's
  "Bag" opens it there); one goes out from its item card ("Take out of the outfit"). Items not
  carried show dimmed, worn ones marked. The outfits are kept in the browser's storage for one account of one
  server (`js/outfits.js`, key `outfits:HOST:PORT:USER`), as the kept whispers are; an outfit with no items is
  not kept, as there. The Mana client's Right Alt with a number (copy that outfit into the one shown) is not
  here: Alt with a number is an emote. The window is comfortable on a narrow phone and stays there.
- Equipment glows, as the Mana client's sprite particles: an item worn whose client data gives it a
  `<particlefx>` (in the item index, `"p"`) shows that effect, travelling with the player, for the local player
  and every player in sight, by what each equipment slot holds (before a replacement hides it, as there); it
  goes when the item is unequipped or the player leaves the view. A glow of a player far off screen spawns
  nothing until it comes near, as a map effect, so what cannot be seen takes none of the 500 particles. In The Mana World's data: the Heart Necklace,
  the Dark Talisman, the Guardian Wings, the Mana Pearl and the four shroom hats.
- Skills window (`F5`, and a "Skills" button beside "Settings" only when the client data describes skills, as
  the Mana client's window menu): a tab per `<set>` of `skills.xml` (read by its name, as the Mana client does,
  and also when `settings.xml` names it, following its `<include>`s like any catalog), in one row that scrolls
  sideways when they do not fit (a game's longer names, a narrow phone), keeping the tab shown in view and fading
  a side with more tabs out of view; each skill the server
  lists (`SMSG_PLAYER_SKILLS`, records of 37 bytes) with its icon, name, "Lvl N" and the description of the
  highest `<skill level>` reached (or the first written). A skill the server stops listing goes at once (the
  Mana client keeps it until restarted). Below: the job level (the status window has it too), the skill points
  and "Raise" for the skill picked, which says what raising it costs ("Raise · 2 points") whenever the server
  says it can be raised, also while the points do not reach; it is on when they reach its level, which is what
  the server charges (`pc_skillup`; the Mana client asks only for one point): it sends `CMSG_SKILL_LEVELUP_REQUEST`, and the server's
  `SMSG_PLAYER_SKILL_UP`, points and list come back. No other raise is asked until that answer comes (or 1.5 s
  pass, since the server says nothing of a raise it refuses), and never within 0.5 s of the last: a double tap
  spends once, also on a near server that answers before the second tap. A `<set>` counts only in a file whose
  root is `<skills>`. A focus skill a script activated (flag 4 of its record:
  `poolskill`, `unpoolskill`) is marked "Active"; the Mana client skips that flag. Without `skills.xml`, the
  Mana client's single skill "basic" in a tab "Skills". The window keeps its points, raise and spells in view
  while the list scrolls; on a phone held sideways the list goes on the left.
- Spells: a spell is a chat line a script registered (`registercmd`), which the server swallows (no echo, no
  speech bubble) and answers with effects, MP, status effects and script messages, all already shown. Typed in
  the chat it goes as any line. Under the skills, the spell shortcuts: a skill of `skills.xml` with a line of its
  own (`invokeCmd`, as ManaPlus reads it; it always shows, without a level) has a "To the bar" button, and a
  field takes any line the player writes, except one that starts with `/`: that is a chat command, which the
  shortcut would send as a line for everyone around (refused with a notice, also from `skills.xml` or from a bar
  stored before). On the shortcut bar, a tap or the number key sends it with `<TARGET>` replaced by the target's
  name (a being picked with a key, a monster attacked, or the player whose player menu was opened while not
  attacking), or dropped without a target. The name goes in as it is written (the server's names may hold two
  spaces in a row, and one space less is another player); a line that would not fit in a chat line with it (200
  letters, 400 bytes) is not sent, with a notice, since the chat would cut the name. Never sooner than 350 ms
  after the last chat line, since the server drops a line within 300 ms (a tap too soon does nothing), and only
  by the player's tap or key. Spell shortcuts are not dimmed while the player is dead: a dead player may chat.
  An attack spell (`overrideattack`) shows the weapon the server tells (items 1700 to 1707, in any of the
  packets that describe the local player, a change of look among them), its status icon (2000, 2001), its reach
  (`SMSG_PLAYER_ATTACK_RANGE`), and the missile of that item; while attacking, the client follows a monster only as near as the weapon reaches. When the server says the
  target is in reach but out of its line of fire (`SMSG_PLAYER_MOVE_TO_ATTACK`: a wall between it and a bow), the
  player comes one tile nearer and attacks again from there; the Mana client ignores it and stands.
- Skill failures (`SMSG_SKILL_FAILED`): what failed (trade, emote, sit, chat room, party, shout) and why
  (skill level, MP, HP, memos, too soon, coins, weapon, gems, weight, other), composed as the Mana client
  composes them but in words of this client's own, in a notice and a server line of the chat history; warp,
  steal and envenom have their own words. The one the
  server sends for an attack too soon carries the trade's number: it says only why. A party being started or
  an invitation accepted take theirs from the party module (only the party's: any other failure meanwhile is said
  as such).
- A skill's blow (`SMSG_SKILL_DAMAGE`: a monster's poison or self-destruction, `skill.cpp`) is told as an
  attack's hit, as the Mana client does: the attack, the hit effect and the damage over the one struck.
- Shops: tapping a shopkeeper opens a window with two tabs (Buy and Sell, each with its HUD icon), what it sells
  and what it buys from the bag. Its top shows the shopkeeper's name (cut with an ellipsis when long), the bag
  count (slots taken of tmwAthena's 100) and the coins, written as the HUD writes them: the coins' icon and the
  figure in the language's way (`money()`), the same on the HUD, in the rows, under the amount and on the button.
  A row per item: its icon (48 px), its name, how many the character carries ("You have 3") and its price with
  the coin's icon; a row the coins cannot pay has its icon and name dimmed, its price whole in `--price-unaffordable`. The player picks an
  item and how many with the amount buttons (`−`, `+`, `×5`, `×10` and Max): Max gives the most, as many as the
  coins pay, the weight left allows, the free slots hold (one per unit of equipment, one for an item not carried
  yet, as the server's `npc_buylist` counts them) and a stack takes (30000 in all of an item), never more than 99
  at once; selling, what the slot has. Two of those rest on the client data, since the server tells neither: the
  weight is the item's in the client data (`items.xml`, as the Mana client's BuyDialog), so a game whose client
  data weighs an item otherwise than its server's item table may see Max offer more than the server takes, and
  get the code 2 (too heavy) back; and equipment is told by the client data's type, an item whose type begins with
  `equip-` but is not `equip-ammo` (ammunition stacks, as the server's `itemdb_isequip` has it), so a game whose
  client data types an item otherwise than its server may see the slots counted wrong, and get the code 3. Under them the total, the
  coins left after it (selling: the coins after it), and buying something that weighs, the weight after it. Where
  the most is 0 the button says why: how many coins are missing, too heavy, no room in the bag, or a stack already
  as full as it can be.
  A purchase or a sale is pending until the server answers it (it answers every one), and for 350 ms after: the
  button is off meanwhile and, until the answer, a coin turns on it beside "Buying…" or "Selling…"
  (`aria-busy`), so a double tap or a second Enter asks nothing more. It is the same button from one drawing to
  the next, marked off (`aria-disabled`) rather than disabled, so the focus a keyboard or a screen reader gave it
  stays. One never answered is given up after 5 s; closing the shop, a death and a lost connection end it too.
  The server answers in order, so an answer that comes after the 5 s is still matched to its own request: it
  releases neither a request asked after it nor a shop opened again.
  The server's answer is the **shop answer**, on the button itself. Done: green (`--success`), "Bought ×3!" or
  "Sold ×2!", for 1.1 s, and the amount back to 1, as in the Mana client's buy and sell dialogs. Refused: red
  (`--danger`), shaken once, saying why for 2.6 s, and the amount kept. The reasons are the server's codes
  (`SMSG_NPC_BUY_RESPONSE` and `SMSG_NPC_SELL_RESPONSE`, from `npc_buylist` and `npc_selllist` in
  `tmwa/src/map/npc.cpp`): buying, 1 not enough coins (with how many are missing when the client can tell), 2 too
  heavy, or, when what is carried of the item and the amount asked pass 30000, a stack already full ("You already
  carry as many as you can"), 3 no room in the bag, or, when the bag has room for it by the
  client's count, "not available now" (the same code says the shopkeeper is out of reach or does not sell that
  item), 4 while trading; selling, 1 the sale could not be done (a wrong slot or amount, out of reach), 2 while
  trading, 3 an item shopkeepers do not take; any other code, that the purchase or the sale could not be done. An
  answer to a shop closed meanwhile is said by a notice instead. A screen reader is told the answer through two
  live regions of the shop, politely when it went through and at once (`assertive`) when refused, besides the
  button's label; the shake comes once the button says why. A sale's coins are said by the shop, without
  the "+N coins" notice, and a purchase's items without the "+N name" notice.
  The **flight** of an answer that went through, where the player looks: buying, the item's icon flies whole
  (32 px) from the button to the bag count in an arc 60 px over the higher of the two, growing to 1.25 at its top and
  landing at half its size on the bag count's middle (0.56 s), one icon per unit bought up to five, 70 ms apart; the
  bag count bumps as the last lands and counts to its new figure; coins fly from the coins to the button (one per
  unit, up to three), the coins bump and count down, and the coins paid float up 30 px under them ("−24",
  `--danger`); ten sparks, 4 px squares in `--shop-spark` and `--shop-spark-light` in turn, burst 26 px from the
  button. Selling, coins fly from the button to the coins, which bump and count up as the last lands, and what was
  paid floats under them ("+15", `--success`), with the same sparks. The figures
  of the top wait while the request is pending, so they move with the answer. Every part lasts under a second,
  in a layer of its own over the game screen and every window (the shop's title bar covered what landed on the
  bag count and the coins while the layer was the shop's) that takes no tap, and none moves where the device asks for reduced motion (the figures then change
  at once, the colors and the words stay). A **tone** goes with each answer: a few square notes the client makes
  itself (Web Audio), rising for a purchase, a coin's ring for a sale, falling for a refusal, at the volume of the
  sound effects and not at all with the sound off.
  On a phone held upright the window is at the bottom, as the others; on a wider screen (a phone held sideways,
  a tablet, a computer) it stands at the left, half the screen at most and as tall as the screen, so the local
  player in the middle stays in view; held sideways the list takes the height left and the description is left
  out. The icons (coin, coins, buy, sell, weight, success, failure, bag) are HUD icons: the game's pictures where
  its game file gives them (`hud.icons`), the client's line drawings elsewhere. Tested against the server with a
  test shopkeeper (buy, sell, a double tap on Buy and on Sell asking once, the server's answer lost, the rows,
  the amount buttons, the flight and the tone of a purchase and a sale), and also a shop opened from a dialog with
  the `shop` command; the refusals and a few coins or a heavy load are simulated (the request kept from the
  server and an answer given, the coins or the weight told for a moment), and so is each cap of Max with its
  figure known beforehand (a bag told nearly full, then full, with the code 3; a stack told of 29997, then 30000,
  with the code 2).
- Text codes in an NPC's lines, painted as the Mana client's `BrowserBox` paints them (`js/text-codes.js`,
  from `gui/widgets/browserbox.cpp`): `##0` to `##9` color what follows until the next code, each from a theme
  variable of its own (`--text-code-0` to `--text-code-9`: the Mana client's black, red, green, blue, orange,
  yellow, pink, purple, gray and brown, darkened in the neutral look to keep 4.5:1 on the dialog's surface);
  `##B` and `##b` turn bold on and off; any other character after `##` ends the color, as an unknown code does
  there; every line starts plain again; a line that begins with `---` is a separator. A link, `@@id|label@@`,
  shows its label, or without one the name of the item (or, with `m` before the id, of the monster) it stands
  for, underlined in the link's color (`--text-link`; the Mana client's `##<`) unless its label sets a color of
  its own; tapped, it opens the item card or the monster card (see "Item links"). Any other link (an address)
  is text, in the color around it, unless it is a companion link (below). `###keyTalk;` shows the key this
  client has for that action of the Mana client (the arrows, `T`, `N`, `F3`…); for an action it has no key for,
  the action's name without the marks, where the Mana client would leave `keyName;`. The marks themselves
  never show. What a script or a player wrote reaches the page only as text nodes and as spans the client
  makes, never as markup: a code or a tag inside a prompt's answer that a script says back is painted or shown
  as text. What follows a link has the color around it again, whatever the label set, as there. A code is one character whole (an emoji after `##` goes with it). Each
  line a script sends is painted once and added under those drawn. A quest's text in the quests window is
  painted the same way, but for the names of keys, which the Mana client does not put in there either. Where
  codes are not painted they are taken out: a speech bubble (as the Mana client's `Being::setSpeech`), an
  announcement over the map, a notice, the options of a choice (the Mana client's list shows them as written).
  **Chat lines are painted too**, in the history and over the map, as the Mana client's chat window paints
  every line (its `BrowserBox` reads links and colors in them, not the names of keys): each color from a theme
  variable of the chat's own (`--chat-text-code-0` to `9`, the same hues lightened to read on the dark panel;
  `##0`, black there, is the panel's text color), links in `--chat-link`, tappable in the history (over the
  map the lines take no tap). What a player typed (said nearby, whispered, said in the party chat) is read with
  less than a script's text: only `##` and a digit or a letter is a code and only a link to an item or a
  monster by its number is a link, so "what does ## mean?" stays whole (`typed` in `js/text-codes.js`); a
  speech bubble shows the same without the codes. The client's own lines show as written. Not done: the Mana
  client's chat colors by letter (`##H`, `##C`, `##G`…), which no script of the base data uses; each ends the
  color.
- <a id="companion-pages"></a>Companion pages: pages of the game's own, outside the client (a notice board, a
  form), that the client shows inside the game. The Mana client has nothing like them. The game file declares
  its companion prefixes (`"companionPages": ["/board/"]`, see [the game file](game-file.md)); a game that
  declares none has none. In an NPC's lines, a link whose target is a path under one of them is a companion
  link, `@@/board/write?topic=3#r=123-456-789|the notice board@@`: a path of the client's own address that
  starts with one `/`, with its query and its fragment if any, shown by its label, underlined in the link's color
  as an item link. The path must be a plain one below the prefix (`js/companion.js`): printable ASCII, no
  backslash, and each of its segments, decoded once, a name (none empty but the last, no `.` or `..`, no encoded
  slash, backslash or percent sign), at most 2,000 characters in all. Anything else (a path under no companion
  prefix, another site's `//host/…`, an `http` address, a path that climbs out) is no link: its label shows as
  text. Always give the link a label: one without shows its address, and the panel then gets the title "Page".
  The address is written as it is asked for: a character outside printable ASCII, a space, a `|` (which ends the
  address in a link) or an `@@` goes percent-encoded (`%7C`). Only a dialog's lines are read for companion
  links: the chat (a line said, a whisper, a party line, an announcement, an NPC's line said around it), a
  quest's text and the news show the same text by its label alone, so nothing a player types reaches anyone as a
  companion link by itself. **A script can still make one of a player's text**: a `mes` that says back what a
  player wrote (a prompt's answer, a name, a note left for others) is a dialog's line, and an `@@/board/…|…@@`
  inside it becomes a link for whoever reads it. A script that says a player's text takes `@@` out of it first;
  and a companion service never takes the address a page was opened with as proof of who opened it, or that an
  NPC sent them (see [Deploying](deploying.md#companion-pages)). A tap opens the companion panel: a modal
  `<dialog>` element over the game, with the link's label as its title (one line, cut with an ellipsis) and a ✕;
  nearly the whole screen on a phone, upright or sideways, and a window of 720 x 760 CSS px at most in the
  middle of a screen at least 760 px wide and 600 high. The game goes on under it, dimmed, and takes no tap and
  no key while it shows; the NPC's dialog it was opened from waits as it was, and takes the focus back on its
  link when the panel closes: by the ✕, by Escape, or by a phone's back where the browser gives it to a
  `<dialog>` (Chromium on Android). The ✕ has the focus when the panel opens, and shows the focus ring only
  when a key opened it: opened by a tap or a click, it has the focus without the ring until a key is pressed,
  and so has the link when the panel closes. The same holds for every control the client itself gives the
  focus to in its other modal panels (the license notice, the news notice, the install steps); a browser left
  to decide shows the ring after a tap once any key was pressed before, as after a line typed in the chat.
  Leaving the game (logging out, the character selection, a session that
  ends on the login screen) closes it too. The page lives in a page frame (an `<iframe>`) with
  `sandbox="allow-scripts allow-forms"` and `referrerpolicy="no-referrer"`: it runs its scripts and sends its
  forms in an origin of its own, so it cannot read the client's storage (where a kept password lives), its
  cookies, or the page around it, nor open windows, nor take the whole tab elsewhere. Its `allow=""` hands the
  page frame none of the permissions the client's page could pass on (the camera, the microphone, the place,
  full screen): what a browser gives every page without asking stays. The client's own page is served with
  `Content-Security-Policy: frame-src 'self'` (and says so in a `<meta>` too): whatever the companion page
  does, its page frame shows only pages of the client's address, so it cannot put another site inside the
  game. The client tells the page nothing, not even who plays: what the page must know, a script writes into
  the link (a fragment never reaches a server's log). The page may tell the client one thing, that its panel
  can close: `parent.postMessage({type: "companion-close"}, "*")`, as after its form went. The client takes
  that message from the panel's own page frame alone and reads nothing else of it. While the focus is inside
  the page no key reaches the client, Escape neither: a page that wants Escape to close the panel listens for
  it and sends that message. A page frame never says that its page failed, so the client asks for the address
  first (without credentials; the fragment is not sent): while it waits the panel says "Loading the page…", and
  when no answer comes in 12 s, the answer is not a 2xx one, a redirect leaves the companion prefixes, or the
  page frame has not loaded 20 s later, "The page did not load." with "Try again" (after which the focus is on
  the ✕). The page is asked for twice at each opening (once by the client, once by the page frame), so a `GET`
  of a companion page must change nothing. How a page gets under the client's address, and what its server
  must and must not do, is in [Deploying](deploying.md#companion-pages).
- Item links, as the Mana client's (`gui/widgets/itemlinkhandler.cpp`, `chattab.cpp`). Tapping a link to an
  item, in a chat line of the history, a dialog or a quest's text, opens the **item card**: the item's icon,
  name, description and facts, as the bag shows them, with nothing to do with the item (the Mana client's item
  popup); it shows over everything but the overlay, at the top of the screen, and closes with its ✕ or Escape.
  A link to a monster (`@@m1002|@@`) opens the **monster card**: the monster standing, facing down, drawn twice
  its size, and its name (the Mana client's monster popup). The line around a link does not take that tap.
  **Sending one**: an item's name between square brackets in a line sent, `[Insect Leg]`, becomes
  `[@@518|Insect Leg@@]` before the line goes, as the Mana client's `ChatTab::chatInput` makes it
  (`js/item-links.js`): the brackets stay, the label is the name as typed, the name is matched trimmed and
  without regard to case (here also beyond ASCII letters), among several items with one name the first read
  (the lowest id of the item index), and a name no item has stays as written. Its rules too: of brackets inside
  brackets the innermost is taken, `[]` is skipped, and a `[` followed by `@` ends the search. It applies to
  every line sent, commands included (`/w name [Item]`, `/p`, `/me`). The bag's "Show in chat" closes the bag,
  opens the chat and writes `[Name] ` at the field's caret (the Mana client's `addItemText`); for an item whose
  name finds another item first, or holds a bracket, it writes the link itself, `@@id|Name@@`. A line too long
  for the chat once its links are in is not sent: a notice says so and it stays in the field (see "Line
  length").
  An ignored player's lines stay dropped, links and all. Not done: following a link to an address from a dialog
  or the chat (the Mana client asks first and opens it; the news notice does here).
- Dialogs that ask for a value: a number or a text (`input` command), and leaving a choice without picking
  ("Leave it"). By keyboard (see "Keys"): the arrows move a highlight through the options of a choice, Enter
  or Space picks it and the number keys pick an option directly; on a screen at least 700 points wide used
  with a mouse, each option shows its number. The highlight shows where the screen is used with a mouse
  (its main pointer is fine, or it has no touch pointer: the class `keyboard-first` of the page), or once an
  arrow was pressed. A prompt's field takes the focus on such a screen, with its content selected, so the
  answer is typed and Enter sends it; on a touch screen it does not, since the focus would raise the
  on-screen keyboard before the player chose to answer. The loose messages of scripts (`smsg`) appear in the chat. When attacking, the weapon's range is
  respected.
- Fonts by role (see [Theme](theme.md#fonts)): the body, the titles of windows and sections, the buttons and the
  first screens' titles each take a theme variable, and a game may bring its own fonts in its folder, named in its
  game file and loaded before the first screen shows. The settings window is in sections (sound and music, on the
  map, controls, this device), its names of rows as labels and its help under them.
- Loading a map: its tileset files are asked for all at once (one after another, a town of 23 tilesets took 23
  round trips: about 7 s over a tunnel of 300 ms, 1.5 s on a busy Raspberry Pi), taken in the map's order. A map
  change that takes more than 300 ms shows the map loading notice ("Loading the map…") over the old map, where the
  notices go, with a dot that breathes (still where the device asks for reduced motion), until the new map shows.
- A window never scrolls sideways: what is wider than it wraps, anywhere if it must (a long name, a word of a
  game's text); the keys window keeps the keys to half a row, their caps wrapping between them.
- A window taller than the screen scrolls up and down under its title bar (its name, its ✕ and what a window keeps
  beside them: the shop's bag count and coins, the storage's search), which stays at its top on the window's own
  background, so the ✕ is always in reach: every window that opens over the map (bag, equipment, outfits, status,
  skills, quests, keys, settings, party, player menu, shop, trade, storage, item card). The bag too, which grew
  past the top of a short screen before, and the skills window, which keeps its points, raise and spells in view
  and scrolls as a whole only where even that does not fit. What is scrolled into view (a field that takes the
  focus) comes under the title bar, never behind it. The dialog has no title bar: its text scrolls inside it.
- Minimap: at the top right it shows the surroundings, with one dot per being (the local player in white, NPCs in
  yellow, monsters in red, other players in blue), a portal sign on every portal (a diamond, `--minimap-portal`:
  the map's objects of type `WARP`) and a landmark sign on every landmark the game file names for the map (its
  icon, or a rounded square in `--minimap-landmark`), without names. Tapping it (or `F6`) opens the enlarged
  minimap, a window over the map:
  - It opens on the local player at 3 CSS pixels a tile, where a town's streets can be told apart; a map whose
    whole fits the window at that size or larger opens whole (`js/minimap-view.js`).
  - Its own minimap zoom, from the whole map to 8 CSS pixels a tile (a small map, two steps of 1.5 closer than
    its whole): − and + (a step of 1.5, off at each end), a pinch, Ctrl and the wheel (also a trackpad's pinch,
    which comes so; around the pointer), Safari's gesture events, and the zoom's keys of the map played (+,
    Shift and - (_), the number pad's + and -; = and - alone stay the shortcut bar's 11 and 12). Each step glides
    in 220 ms, as the zoom of the map, at once where the device asks for reduced motion.
  - Dragging it (a finger or the mouse) moves it; so does the wheel alone (a trackpad's two fingers, a mouse's
    notch: down the map, as a page scrolls, since the wheel alone does nothing to the map played either); it
    stops at the map's edges (a map narrower than the window stays centred). The arrows move it 48 pixels a
    press while it is open (an arrow held as it opens stops walking). "Centre on me" puts the local player back
    in its middle, as far as the edges allow. Another map entered while it shows (a map change) shows on the
    local player there.
  - A window among the windows: it takes the place of the one open and another takes its place; H closes it
    with them, a dialog or a shop the server opens closes it, and so does leaving the game. Opened, the focus
    goes into it; closed, back to the minimap that opened it, or nowhere when a key did (so Enter opens the chat).
  - None of it walks the character nor changes the zoom of the map played: its touches, wheel and keys stay its
    own.
  - The landmarks' names, beside their signs: to the right, else left, under or over, wherever a name covers no
    other name nor sign, the game file's order deciding who keeps the room; one with no room is not written,
    nor one whose sign is out of view.
    They are laid out again only when the minimap zoom it goes to, the map or its landmarks change, never as the
    view moves: once for a glide (at the zoom it ends on), at most every 150 ms while a finger moves it. Only the
    part of the minimap image in view is scaled into it (a town's whole image at 8 pixels a tile would be
    millions of pixels a frame). A touch on a sign (22 pixels around it) says what it is and how far it is from the local player, in
    tiles (the steps of a walk across open ground: the larger of the two distances): "Fountain · 17 tiles away".
  - ✕, Escape and `F6` close it; it closes on a lost connection. On a phone, sideways and on a computer it
    fits the screen, its buttons a finger's size.
  The terrain
  is the real map in miniature, one pixel per tile (`GameMap.minimapImage()`): the average color of what is painted
  on each tile. It is built a part per frame, at most 3 ms of one (`GameMap.buildMinimap`), so a map as large as a
  whole town (880 x 810 tiles, six layers: about 70 ms of work on a Raspberry Pi 5) stalls no frame; while the first
  build goes on (some twenty frames on that map) its rows show as they end, the minimap's background below them. Each tile of a tileset is read once for the map,
  alone; a mask change builds it again only where a layer that came or went paints, showing the last image
  meanwhile. What it keeps: four bytes per tile, and its canvas. What is kept by gid (the average colors, the
  tilesets used) stops 65536 gids past the last tileset's first one: a gid beyond is of no tileset and draws
  nothing, so a damaged map naming an absurd gid costs no memory for it.
  Party members have a party dot, in the party color of their names (`--minimap-party`), a little larger than
  another player's, on the minimap and on the enlarged one: every other member on the map played, wherever it
  is on it. One in sight is drawn where its being is, as it walks, dead or alive (that is where to go and
  help); one out of sight, where the server last told (`SMSG_PARTY_UPDATE_COORDS`). tmwAthena looks at every
  member once a second and tells the place of one that moved, to the other members on the same map
  (`party_send_xyhp_timer`, `clif_party_xy`): a walking member's dot is at most a second behind, and one that
  stands still is not told again, so its place holds. After any member's map change, log-in or log-out the
  server tells every place again (`party_send_xy_clear`), also to who just arrived. Nothing ever says that a
  place no longer holds, so the client forgets it by what it learns otherwise: the member's map or its online
  mark changed (the party as the server tells it), it left the party, the local player changed map (every
  place told was of the map left), or the member was seen leaving the sight otherwise than by distance (a map
  change, a respawn, a log-out). A member that walks out of sight stays where it was last seen until the
  server tells more. A lost connection forgets the party and its dots. The Mana client's minimap colors a
  party member in sight and knows nothing of those out of sight.
- Quest log ("Quests" button): the quests in progress and the finished ones, with their steps, who gives
  them and the reward, read from `quests.d/*.xml`. A "!" appears over an NPC that has something new and a "?" if
  it is waiting (the `<effect>` elements of the same file). It gives a notice when a quest starts, advances and
  is completed.
- HP, MP and experience always in view, on the player card, as the Mana client's mini status
  (`gui/ministatuswindow.cpp`): the HP bar with its numbers and, under it, two thin bars, MP (`--mp`) and
  experience towards the next level (`--experience`). The two thin bars carry no number, on a phone or on a
  computer, nor under a resting pointer (the Mana client writes each bar's numbers on it and in a text under
  the pointer): the numbers are the status window's. Each bar is a `progressbar` with its name from the texts
  (`hud.hp`, `hud.mp`, `hud.experience`) and its value for a screen reader (`aria-valuenow`, the share, and
  `aria-valuetext`, the numbers). They follow the server's stat updates (`SMSG_PLAYER_STAT_UPDATE_1` and
  `_2`: MP 7, maximum MP 8, experience 1, what the next level needs 22), as the status window does. The edges
  are the Mana client's (`gui/statuswindow.cpp`): more than the maximum is a full bar; a maximum MP of 0 is a
  full bar; a next level of 0, the last level, is a full bar; a level-up starts the experience over, since the
  server counts it within the level. Until the server tells a maximum, its bar is empty (tmwAthena tells
  both on entering the game, and again after a reconnection). The status window shows the MP row always too. The MP bar is always
  there, whatever the game: the Mana client shows it for every tmwAthena server (`canUseMagicBar`), and the
  server tells nothing that would say a game has no magic (its maximum MP comes from the level and
  intelligence and is never 0 by itself; the Mana client's gray bar for a magic attack of 0 never shows
  either, since intelligence is at least 1). Job level and job experience, as in the Mana client, are only in
  the status window. The card is 7 px taller for the MP bar (160 x 67 px on a phone).
- Character status (by tapping the player card at the top): HP, MP, experience, job level and job experience
  (`SMSG_PLAYER_STAT_UPDATE_1` 55, `_2` 2 and 23; the job level the character list said until the server tells
  it, which it does not at login), skill points (12), weight, the six stats with
  their button to spend stat points, and the combat values. A "+" on the card shows that there are stat points
  to spend.
- Combat in view: a ring under the monster being attacked and an HP bar on wounded monsters (the server sends
  the HP when it announces the monster; between announcements the hits seen are subtracted). The monster HP
  bar sits 2 points over the monster's drawing top: the highest pixel any of its sprites paints in any frame
  of their actions but dead, so a small monster and a tall one with empty rows over its drawing get it right
  on top, and so does a monster whose shadow comes first in the client data. One height per sprite, so the bar
  holds still while the monster stands, walks, attacks or turns. Each frame's first painted row is read once
  from its image; an image whose pixels cannot be read (another origin that does not allow it) counts its
  frames' tops, and the diagnostics log says so once. The quest marker sits over an NPC's drawing top the
  same way. The speech bubble keeps to the
  top of a being's frames, all its sprites counted, and a tap finds a being in the box all its sprites take.
  The floating text of every blow rises over the being struck for 1.1 s, with the Mana client's colors
  (`being.cpp` `takeDamage`, `userpalette.cpp`): the local player's hit on a monster in green, another player's
  in blue, a hit on a player in red, the local player's miss in aqua and anyone else's in yellow, a critical
  cycling through the hues, and a dodge (`SMSG_BEING_ACTION` type 11, the struck player's lucky dodge) with its
  own word, drawn like a critical as there. Mana's text bounces and lasts about 2 s; here it keeps rising straight.
- Sitting and standing (while sitting, HP recovers twice as fast; walking or taking a hit makes the character
  stand up), from the me ring, the thumb button (standing up) and the key S. Other players are seen sitting.
- Particles (`js/particles.js`): an engine that reads the same effect files as the Mana client
  (`graphics/particles/*.xml`, 225 in the base) and moves them with their rules. Today it is used on level up, on
  every hit and critical hit (the hit effect the attacker's weapon or the monster's attack names, `hit-effect-id`
  and `critical-hit-effect-id`, else 26 and 28, as the Mana client's `takeDamage`), with the effects that a
  script starts with `misceffect` (a number from `effects.xml` or, for the game's own, from a file of its own
  under `effects.d/`), for status effects and for missiles.
  `particles.html` is a gallery to see them all. The engine has the particles that chase a target (the
  `acceleration` and `die-distance` of an emitter: what it spawns turns towards its parent and dies on reaching
  it; the death effect's `on-impact`) and rotation particles (a `<rotation>` shows the frame that points where it
  flies). They are always drawn on top of the beings; cap of 500 live particles. What blows start (a missile and
  its target, a hit effect, an attack effect) is capped apart, at 200 live root particles: past it a blow starts
  none; and each of those root particles lives 5 s at most (a missile, its own 9 s), so an effect file without a
  lifetime started by a blow does not stay for ever. While
  frames do not run (a tab in the background, where the connection still delivers every blow) they would pile
  up, so none starts either once the engine has not run for a second; back on the tab, the engine runs at most
  10 ticks a frame, never a burst to catch up. On a map change (and a reconnection) what belonged to the old map
  goes at once: missiles in flight, hit effects, effects on beings that are gone, a death effect left on the
  ground; the local player's own effects (status effects, a level up) stay, and the new map's effects start.
  Not measured on a phone.
- Missiles, as the Mana client (`being.cpp` `fireMissile`, `handleAttack`): every blow of an attacker whose
  weapon (a player's: the item's `missile-particle`, through the item index's `"m"`) or attack (a monster's
  `<attack id="1" missile-particle>` of `monsters.xml`; 42 of the base's monsters have one, 4 of them arrows) names
  a missile fires it from the attacker towards a target particle 32 pixels above the victim, which the victim
  carries while it walks; it flies 7 pixels a tick and ends 8 pixels from it, or after 9 s. A miss fires one
  too. Only the missile file's last root particle flies; any other root of it plays where it starts, on its own,
  as there (`fireMissile` keeps only the last particle `addEffect` returns). The hit effect plays when the blow lands, as there: the server tells the blow and the damage at once, so
  the effect does not wait for the missile. In the base data, 17 items name a missile, 4 bows and 4 monsters
  shoot `arrow.particle.xml`, a rotation particle. Measured in the smoke test's headless Chromium on a Raspberry Pi 5, with about
  ten arrows in flight and a miss's floating text per arrow: 3.5 ms of the page's work per frame, 0.12 of it the
  particles, against 0.9 and 0.03 with none. The item index carries a weapon's missile as `"m"` and its hit effects as
  `"h"` and `"c"`.
- Monster attacks, as the Mana client (`resources/monsterdb.cpp` reads each `<attack>` of a monster; `being.cpp`
  `handleAttack`, `setAction` and `takeDamage` play it): tmwAthena's blow (`SMSG_BEING_ACTION`, and a skill's
  `SMSG_SKILL_DAMAGE`) never says which attack it was, so every blow is attack 1, the last `<attack id="1">` of
  the monster, but for a distance attack (below); an attack of another id and one without an id (attack 0) are
  otherwise never played (the base data's 51
  attacks are all attack 1). Attack 1 gives the attack action its sprites play
  (`action`, else `attack`: in the base data `attack_bow` for the V0id Soldier, Koyntety and the Enchanter, drawn
  with a player's sprites, and `attack_2hand` for Flashmob; Mister Prickel's sprite has an `attack_distance` its
  attack does not name, so it is never seen), its missile (`missile-particle`), its hit effect and critical hit
  effect on the one struck (`hit-effect-id`, `critical-hit-effect-id`, else 26 and 28) and its attack effect
  (`effect-id`: the Fire Goblins' and the Fire Lizard's fire breath), played on the attacker at every blow, a miss
  too, turned to where it faces: 0 degrees down, 90 left, 180 up, 270 right, added to the horizontal angle of
  every emitter of the effect and of what they spawn. The attack action plays to its end (one pass of an
  animation that repeats; 3 s at most; 350 ms, the Mana client's attack speed, for one that never moves on by
  itself), whatever its name, and then the monster stands, facing wherever it was told meanwhile. A sprite
  without the action asked draws its `attack`, whatever the action's name (the Mana client leaves such a sprite
  as it was); one with neither stands, and the attack is over at once. The Mana client turns the attack effect to where the monster faced before the blow and
  faces the victim after it; here the monster faces the victim first, so the effect goes towards it. Mana turns
  it in 8 directions; this client draws 4. `miss-effect-id` (the Ball Lightning's) is read by neither.
- Distance attacks, which the Mana client does not have: a monster attack of an id other than 1 and 0 that has
  `min-distance` (a whole number of tiles, 1 or more) is drawn instead of attack 1 for a blow whose attacker
  stands at least that many tiles from the one struck, so that a monster with a blow up close and a throw from
  afar shows each as it is, though the server never says which one a blow was. The distance is the larger of the
  two distances between their tiles, the way tmwAthena measures attack range (`battle_check_range`; `distance`
  in `mob.cpp`), as the client sees it when the blow is told: on the tiles it has the two beings on then, not the
  server's (a being walking is on the tile its step started from, and the local player's walk runs ahead of the
  server's, so a blow while either walks may be measured one tile off, and drawn as the other attack when it
  stands right at a `min-distance`; a game keeps its attacks' distances apart by more than a tile). Of several that fit, the one
  with the largest `min-distance` (of two alike, the one written later); none fits, attack 1. A hit and a miss
  alike, and a skill's blow too: the distance attack gives the blow its attack action, missile, attack effect
  and hit effects, with the same defaults as attack 1; the monster's sounds stay its own. One attack per id, the
  last written, as the Mana client keeps them; one without an id is attack 0, which the Mana client never plays,
  and is never a distance attack, whatever its `min-distance`. The Mana client reads
  the attribute as nothing and keeps drawing attack 1, so data written for both stays right in each:

  ```xml
  <monster id="1200" name="Thrower">
      <sprite>monsters/thrower.xml</sprite>
      <attack id="1" action="attack"/>
      <attack id="2" min-distance="2" action="attack_throw" missile-particle="graphics/particles/stone.particle.xml" hit-effect-id="30"/>
  </monster>
  ```

  A monster whose attacks are told apart by something else than distance still needs two monster classes,
  each with its own attack 1, which the game's scripts put in the fight in turn.
- Status effects, as the Mana client (`beinghandler.cpp` `applyStatusEffects`, `resources/statuseffectdb.cpp`,
  `gui/ministatuswindow.cpp`), from the data's `status-effects.xml` (read through `settings.xml`; 34 effects in
  the base). They come from `SMSG_BEING_STATUS_CHANGE` (an effect by number starting or ending) and from the
  option flags of `SMSG_PLAYER_STATUS_CHANGE` and of the being packets (`option`, `opt1`, `opt2` and, in those
  that carry it, `opt3`; an effect the data ties to a flag goes on and off with it). On any being, the effect's
  particles while it lasts (its `particle` or `start-particle`) and its `end-particle` when it ends; for the local
  player also a status icon after its name on the player card (the effect's animated sprite, as tall as that
  line), the effect's start and end message as a notice and its start and end sound. An effect the data does not
  know draws and says nothing. What tmwAthena really sends, all handled: poison (132; a monster's poison skill or
  a script's `sc_start`, with the `opt2` flag 1, which other players see too), slow poison (14), the two
  overweight states (35 at half the maximum weight, 36 at nine tenths: an icon each, sent on every crossing; the
  server starts 35 again on coming down from nine tenths, and then its start message is not said again),
  the speed, strength and magic attack potions (37, 185, 186, from an item's `sc_start`), the glow of a healing
  potion while it heals (`opt2` 0x100, effect 70, on every `itemheal`), a GM's `@invisible` (0x1000, with its
  start and end messages) and `@hide` (option 64, effect 194), and the magic system's effects (cooldowns,
  shields, haste, 71 to 80 and 193 to 199) and spell icons (2000 to 2003) should a game use magic. A death
  clears them (the server ends each one); a reconnection starts with none.
- Losing the connection and coming back by itself (see "Losing the connection").
- Sound, as in the Mana client (`js/audio.js`; `sound.cpp` there): the map's music (its `music` property, a
  file of the data's `music/` folder, looped; a map change to other music fades the old one out in 1 s, a map
  without music fades it out), and the sound effects of the data's `sfx/` folder for the same events: a player's
  blow (its weapon's `<sound event="hit">`, or `strike`/`miss` for a miss; without a weapon, the body's, item
  -100), a monster's blow (`hit`, `miss`), a monster hurt (`hurt`, where the attacker is) and dying (`die`), the
  `audio` of an effect (level up, critical hit, an emote, a script's `misceffect`, a quest that starts or is done:
  effects 47 and 48 of `paths.xml`, which the client now plays too), and a whisper that arrives while the person
  is not typing in the chat (`system/newmessage.ogg`, which the base's data does not have). A monster's `move`,
  `sit` and `spawn` sounds are ignored, as there. A sound of a being is quieter the farther it is: one step of
  128 less every 4 pixels, silent at 15 tiles; an effect's plays at 120 of 128. Nothing sounds before the first
  touch or key of the page (browsers forbid it); the page hidden pauses everything; one sound starts at most once
  every 80 ms, 3 copies at once, 16 sounds in all. The data's sounds are Ogg Vorbis (365 files, 6.7 MB, all in
  the base's `sfx/`; the base's `music/` folder is empty). Safari plays Ogg Vorbis
  only from 18.4 (iOS, iPadOS and macOS 15.4, March 2025); for older ones the game names another format in
  `soundFallback` and serves the same sounds converted to it, which the client asks for when the browser says it
  cannot play Ogg Vorbis; a sound in Ogg it said it could play that fails to decode is asked for again in that
  format, and from a second, different such file on every sound is. Where the browser plays neither,
  the client stays silent and the settings window says so (the client's own tones too, which need only Web
  Audio: they come with the same unlock). Tones: a shop answer's few square notes, made by the client itself (see
  "Shops"), through the sound effects' volume. Not measured on a real device.
- Settings window (`F9`, the Mana client's key, or the "Settings" button under "Quests"): sound on or off, the
  volume of the music and of the sound effects, whether names and speech bubbles show over the map (with
  names off, only the target's shows; with bubbles off, the chat keeps the lines), the smooth camera, the zoom
  (see "Zoom"), where the action ring opens and the thumb button's side, "Keep fighting whoever attacks you" (see
  "Keep fighting", on by default), "Keys over the icons" (see "Key badges") and "Keep whispers on this device"
  (see "Kept whispers"). A setting's choices go onto another row rather than cut a word in two. It
  takes effect at once and is kept in the browser's storage (`js/settings.js`), for whoever uses that browser;
  where storage is blocked it lasts for the page. A gesture of two fingers or more over the window (a pinch)
  changes no setting: a volume's slider takes a single finger where it lands, so once a second finger lands the
  settings come back to what they were when the first one did (or as they were, for fingers that land together),
  and the window's controls take nothing more until every finger is lifted, the page loses the focus or is hidden,
  or a mouse or a pen is pressed (a gesture whose end the system never tells blocks nothing after). The smooth camera, while the person has not touched its
  switch, follows the device: off where it asks for reduced motion (`prefers-reduced-motion: reduce`).
- Turning without walking, on a computer: Alt + an arrow, as in the Mana client; the others see the turn. A phone
  has no control for it (the character faces where it walks).
- Keys, on a computer: the Mana client's factory keys (`keyboardconfig.cpp`) for the actions this client has; see
  "Keys" below. `F1` or `?` opens the keys window, which lists them, and the mouse's left and right clicks.
- It can be "installed" on the phone: the manifest and the icons come from the game's folder (`--game`), where
  the game builds its icons with a tool of its own.
- The install card, at the foot of the login form (in its flow, under the login's status line: it never covers a
  field), offers to install the game as an app on the device, with "Install the game" and "Not now". It shows only
  where the page is not the installed app already (the display mode `standalone`, `minimal-ui` or
  `window-controls-overlay`, or an iPhone's `navigator.standalone`) and the browser has a way to install it
  (`js/install.js`):
  - A Chromium browser (Android, a computer) offers its install prompt (`beforeinstallprompt`) when the deployment
    can be installed (its manifest with the game's icons, `https`); the card shows once it comes, keeping the
    browser's own banner away, and its button asks the prompt, once per offer (the button is off while the
    prompt is out). Accepted, the card goes; declined in the browser's question, it counts as "Not now". The app
    installed (`appinstalled`) takes it away; a new offer, after the app was removed, brings it back. Where the
    offer never comes, the card never shows.
  - Safari on an iPhone or an iPad (which says it is a Mac's, and is told apart by its touch screen) has no install
    prompt: the button opens the install steps, a dialog of three numbered steps, each with the picture of the
    button as Safari draws it: Share (the square with an arrow pointing up; `•••` first where Safari hides it, and
    on an iPad at the top beside the address), "Add to Home Screen" (it may be under "View More"), and Add. Chrome
    on an iPhone or an iPad has its own first step (Share by the address bar); any other browser there (Firefox,
    Edge, the browser inside another app) begins with "Open this page in Safari". A page opened in Safari cannot
    tell that the app is already on the Home Screen, so whoever installed it and still opens the page in Safari
    gets the card again every 14 days, after "Not now"; the install steps end saying so: "If you already
    installed it, open it from your Home Screen".
  - Everywhere else nothing shows: Firefox, which has no install prompt and whose menus change their words, and a
    Mac's Safari, whose "Add to Dock" depends on a macOS version the page cannot know.
  "Not now" puts the card away on that device for 14 days, kept in the browser's storage (where storage is blocked,
  for the page). The install steps take the focus (on OK), keep Tab inside, close with Escape, ✕ or OK and give the
  focus back to the card's button; their steps scroll inside them when they are taller than the screen, with OK in
  sight. While they show, or while the browser's install prompt is out, the page does not reload by itself for
  a new version.

## Night, lights and weather

Neither tmwAthena nor the Mana client has a time of day or weather: the client draws them alone, where the game
file asks for them (`dayNight` and `weather`, see [the game file](game-file.md)). Nothing of it reaches the server.

- **The night.** Every outdoor map darkens by the game clock, the device's clock read in the game's time zone, so
  every player of a game has the same night wherever they are. Day until the dusk; the night eases in over the
  twilight after it (a smooth curve, 20 minutes by default); full night; it eases out over the twilight before
  the dawn. With the defaults: day until 18:00, half dark at 18:10, full night from 18:20 to 05:40, half dark at
  05:50, day from 06:00. Two states and the twilights between them, no hour by hour sky. It is one layer in the
  theme's `--night` (a translucent color) over the map, its beings, particles, weather and ambient layers, under
  the names, bars, speech bubbles and the HUD; the minimap and the enlarged minimap darken as much, never their
  signs and dots. A map whose property `indoor` is `true` (a house, a cave), or one the game file's `indoorMaps`
  names (The Mana World's maps have no such property), never darkens and never has weather. A dusk equal to the
  dawn is warned about in the console, and so is a `--night` the drawing cannot read (a color space other than
  sRGB), which would otherwise leave the night silently clear.
  Reduced motion changes nothing of it (it does not move). A setting, "Night", shown only where the game has one.
- **Map lights.** A light takes the night away in a soft circle, with a faint tint at its middle (`--night-light`,
  or the light's own color), only at night. A map declares them in either of two ways, both read by Tiled and
  left alone by the server (tmwAthena's `tmx_converter.py` only warns of an object type it does not know):
  - **A tile property**, in the tileset (its `.tsx` file, or a tileset embedded in the map): `light`, the radius
    in tiles (more than 0; at most 8), and with it, optional, `lightColor` (`#rrggbb`) and `lightFlicker`
    (`true`: a fire's). Every tile of that kind on the map lights from its middle: a lamp, a lit window, a torch
    marked once in its tileset lights wherever it is placed. A tile on a layer the map's mask hides gives none.
  - **An object** of the type `light` (Tiled 1.9 writes the attribute `class`: both are read) in any object
    layer, lighting from its middle, with the properties `radius` (tiles, 3 without one; at most 8), `color`
    (`#rrggbb`), `flicker` (`true`) and `strength` (0 to 1, how much of the night it takes away; 1 without one).
    For a light where no tile says it (a window drawn in a house's tiles, a campfire made of several tiles).
  Fires flicker: a little weaker and smaller now and then, slowly, never off; none under reduced motion.
- **Light items.** The items `dayNight.lightItems` names (by item id, with a radius and a color) light around
  every player that wears one, the local player and any other in sight, as soon as the server shows the item on
  them (any equipment slot: a lantern held as a weapon, an amulet); the largest if several.
- **The weather.** Rain, heavy rain and fog, by the **weather bits** of the map's mask: the game file names
  three bits (by default 4096 rain, 8192 heavy rain, 16384 fog, clear of the 1 to 512 that The Mana World's maps
  give their layers), and a server script sets them with the rest of the mask (`mapmask`). Rain: thin streaks
  falling across the screen with a tiny splash where each lands, and the light a little darker (`--rain`,
  `--rain-shade`); heavy rain has twice the streaks and twice the darker light. Fog: a few banks of pale haze
  (`--fog`) drifting slowly over parts of the map, clear ground between them. Both ease in and out over 2.5 s
  as the mask changes; another map has its own at once. Under reduced motion no rain falls and the fog does
  not drift: the darker light and the still banks stay. A setting, "Rain and fog", shown only where the game
  has weather.
- **What a server script must know of the mask** (`tmwa-fork/src/map/script-fun.cpp`, `builtin_mapmask`, and
  `clif.cpp`): `mapmask N` sends N to the player the script runs for, only; `mapmask N, 1` also keeps it as the
  map's, which the server sends to whoever enters the map afterwards (when it is more than 0), but not to the
  players already on it. A script that changes the weather of a map tells each player on it (`foreach` or
  `areatimer` over the map, running `mapmask` for each). Keep bit 1 and the layers' bits in every mask: a mask
  without bit 1 hides every layer that has no `Mask` of its own. Run by an NPC with no player attached,
  `mapmask N, 1` keeps N as the map of that NPC's and sends it to no one (a script of no map was not tried).
- **For testing.** `?time=HH:MM` and `?weather=rain,fog` (or `heavyRain`, `none`) in the address force the game
  clock and the weather for as long as the page lives; a value that is neither is ignored.
- **Cost.** The sky (the night, the rain's darker light and the fog) is one copy of the screen's size a frame,
  plain source-over, never a multiply blend: without lights in view or fog, one rectangle of the color the rain's
  light and the night make together; otherwise one layer of half the art's pixels: the night with the lights cut
  out of it and their tint, then the rain's darker light and the fog's banks over it (a light takes the night
  away, not the weather: the fog stays over a lamp and the rain dims it as everything else), stretched once
  without smoothing. A layer step is two pixels of the art, so at any zoom it falls on the art's own pixels and
  the fog's soft edges show no steps of their own (looked at at a zoom of 2 on a phone of 3 real pixels a
  point). With a clear `--night` (a theme without night) no light is looked for and only the weather is drawn. A player's light item is worked out again only when what it wears changes. The streaks are
  a copy of a small picture each. Measured in the smoke test's headless Chromium on a Raspberry Pi 5 at a
  phone's size (1170 x 2532 real pixels), the page's work per frame on the test field, medians of three: the
  night 0.06 ms; the night with heavy rain 0.5 ms (the streaks); with fog too 2.4 ms (the fog painted at the
  layer's size); on the lamp field at night with five lights 0.9 ms, with heavy rain and fog too 3.0 ms. Before
  the layers were merged (the fog drawn eight times smaller than the screen and stretched with smoothing, the
  night over it) the same took 0.5, 1.6 and 2.5 ms: merging saves a copy of the screen's size but paints more
  fog, and in that Chromium the whole frame stayed within its noise (10 to 13 ms against 1 ms by day and clear:
  each layer's painting over the whole screen is what costs there, as for an ambient layer, since it paints
  without a GPU; a phone's GPU draws each as one picture). Not yet measured on a phone.

## Lively floor items and ambient life

Two things a game may switch on in its game file for the look only (`livelyItems` and `ambientLife`, see
[the game file](game-file.md)); without them a game has neither, nor their settings. The client draws them alone:
nothing of them reaches the server, nothing can be targeted, and none takes a tap (they are drawn into the map's
canvas, or in a layer that takes none). Each has a setting, shown only where the game has it, which follows the
device's "reduce motion" until the person chooses: off on a device that asks for it, on elsewhere.

- **The drop arc.** A floor item the server says was just dropped (`SMSG_ITEM_DROPPED`: a monster's, a player's)
  hops to its tile: it starts a few pixels to one side, rises 10 pixels of the art over its shadow and lies after
  380 ms, with a small second hop. One that lay there already as the local player came near
  (`SMSG_ITEM_VISIBLE`) does not. The server does not say where an item came from (it lands on a free tile at
  most one away from the monster or the player, `map.cpp`, `map_addflooritem`), so the hop is on the item's own
  tile. What a tap or a click takes for the item is its tile, as before.
- **The item sparkle.** A floor item that lies twinkles now and then (a small four-pointed star in the theme's
  `--item-sparkle`, about half a second, every two to five seconds, each item at its own times), so it is not
  missed in the grass.
- **The pick-up flight.** When the server grants the local player's pick-up, the item's icon flies from where it
  lay to the HUD's **carried count**, in an arc, in a little over half a second; the carried count shows beside
  the coins for it: the item's icon, its name and how many of that item the local player carries in all its
  slots ("Acorn ×7"), as many as before while the icon flies and as many as now when it lands, with a bump, and
  how many came floats up beside it ("+3"); it goes a second and a half after the last icon landed. It counts
  the item and not the slots taken, as the shop's bag count does: an item that stacks takes no new slot, and a
  count of slots would stay as it was through its pick-up. Where the name leaves no room before the minimap
  (a narrow phone, many coins, a long name) the icon and the figure show without it. While an icon is on its
  way, a pick-up of another item leaves the count as it is until its own icon lands. That
  takes the place of the notice "+3 name"; a screen reader is told the notice's words, those of several
  pick-ups one after another. On a narrow screen the notices go under the carried count while it shows (wherever
  the theme's borders put its foot, and 10 px lower: a notice rises 8 as it goes), so neither covers the other. The notice shows as ever where there is no
  flight: the setting is off, the game has no lively floor items, or the carried count has no place in sight (a
  window covers that corner of the HUD, or the coins leave it and what floats beside it no room before the
  minimap or the screen's edge). What comes
  without a pick-up (a script's gift, a monster's drop given straight to the player) keeps its notice, and so
  does every refusal.
- **How the client knows a pick-up was granted.** The server tells what the pick-up brought
  (`SMSG_PLAYER_INVENTORY_ADD`, from `pc_additem`) just before its yes to the pick-up (`SMSG_BEING_ACTION` with
  the action 1, from `clif_takeitem`), and only then takes the item off the floor (`pc.cpp`, `pc_takeitem`). So
  the notice of what came into the bag is held when it is what a pick-up asked for and not answered yet would
  bring (the same item and amount as its floor item, still lying, asked for within the 5 s the server takes to
  answer at most): the yes turns it into the flight, and without a yes within 400 ms the notice shows after all.
  A gift of the same item that comes while that pick-up waits is told too: two things came, and one is said by
  the flight and one by its notice.
- **Another player's pick-up.** The server tells everyone in sight of a pick-up (`clif_takeitem` goes to the
  area): the item's icon makes a short flight (300 ms) to that player, growing smaller, and nothing more: no
  notice, no carried count.
- **Ambient life: butterflies.** `ambientLife` names, per map (or `*` for every outdoor map without an entry of
  its own), how many butterflies flutter near the view: each wanders slowly round a spot, wings beating, in one
  of two colors (`--butterfly`, `--butterfly-other`, with `--butterfly-body`), a few pixels of the art. They are
  in the map's coordinates (they stay where they are while the camera moves) and only near the view: one that
  strays from it comes back beside an edge (never in the middle of the screen: only the first ones of a map
  start anywhere in the view), and nothing is kept for the rest of the map. Twelve at most on a map,
  whatever the game file asks for. None in the rain (they go as it eases in) nor at night, and none on an indoor
  map unless the game file names that map. They are drawn over the map, its beings and its ambient layers, under
  the weather and the night.
- **Cost.** The butterflies are five small rectangles each, their update a few sums. Measured in the smoke
  test's headless Chromium on a Raspberry Pi 5 at a phone's size (1170 x 2532 real pixels) on the large test map
  (880 x 810 tiles), medians of five turns of 1.5 s each, taken in turn: without them 9.5 ms of the page's own
  work a frame at 51 frames a second; with twelve, 9.5 ms at 51, the ambient life's own part 0.05 ms a frame.
  The smoke test fails over 0.3 ms. The lively floor items cost a drawing of the icon they already had, plus two
  rectangles while one sparkles; the pick-up flight is three animations of the browser's own. Not yet measured
  on a phone.

## Keys

As in the Mana client, with its factory keys. No key plays while a text field has the focus (there, Escape only
leaves the chat); the game actions follow what touches allow (none while a dialog or a shop is open, or while
dead), and the windows open only when no dialog, shop or overlay shows, each one in place of the one open, and at its top whatever it was scrolled to before.
The death card is no overlay: while dead the chat and the windows open as always.

| Key | What it does |
|---|---|
| Arrows | Walk while held; two at once, diagonally. The only keys that walk. Held, they ask for the tile after the one being entered (a tile more for each whole walk step the middle of the last few round trips of the pings takes, so the walk does not break over a slow link); let go, the walk ends on that tile, never back: on a quick link nothing more is asked; over a slow one, where they asked further, the walk is asked to end on the tile being entered and the server's lead (a one-way trip at walking speed), never past the tile last asked for, and for a leg's wait only answers that lead to the stop's tile are followed, walked from where the player is drawn: tmwAthena answers in order but not every walk (one asked while a step is under way waits for its end, and another before that end is answered in its place, so the first never is: pc_walktoxy), so which answer is the stop's cannot be told, and the earlier ones that lead elsewhere (ahead, or the old way before a turn) would draw the player there and back; the step under way ends the walk meanwhile. Each stop and each answer then are written in the diagnostics log (where from, the stop's tile, the tile last asked for, the last answer, how many asked and unanswered; held, followed, over). The local player's walk asked for again as a step ends goes on with no stop shown, the wait made up over the next step (shortened to half at most), never in a jump. In a shop, they select another item (Up and Down by rows) and do not walk |
| Left Ctrl, `X` | Attack the target if it is a monster, or a player where the server allows fighting between players, or else the nearest monster (12 tiles). Left Ctrl held keeps attacking: when the target dies, or once the arrows walked away, it attacks the nearest monster again |
| `A`, `N`, `Q` | Make the nearest monster, NPC or player (12 tiles) the target, without attacking: a light ring under it (red while attacking) |
| `T` | Talk to the NPC that is the target, or else to the nearest NPC |
| `Z` | Pick up the nearest floor item |
| `S` | Sit down or stand up |
| Left Shift | Stop attacking, also on the way to a monster, and drop the target |
| `C` | The combat items: opens the strip of usable items over its button, in combat or out of it, with the focus on the first (the one used last); the arrows go from one to the next (Up and Right away from the button, Down and Left back; only in a strip a key opened, or with the focus in it: opened by finger or mouse, the arrows walk), Enter and Space use the one with the focus, Escape or `C` again closes the strip and gives the focus back. Not one of the Mana client's keys, which has none for it: a letter it leaves free. Not over a dialog, a shop, a trade or the storage, nor while dead; with nothing to use, a notice says so |
| `1` to `0`, `-`, `=` | The shortcuts of the shortcut bar, while they show (the first five on a narrow phone): an item used or worn, or a spell cast. Not over a dialog, a shop, a trade or the storage |
| `F4` | The equipment window |
| `O` | The outfits window |
| Right Ctrl + `1` to `0`, `-`, `=`, `Backspace`, `Insert`, `Home` | Put on the outfits 1 to 15. Not over a dialog, a shop, a trade or the storage. A Right Ctrl whose release the page missed is let go by the next key pressed without Ctrl. By the key's place, whatever the layout types there; a computer without a Right Ctrl (most laptops of one maker) has the outfits window's "Put on" |
| Enter | Open the chat with the focus in its field (Enter there sends the line). In a dialog, as Space; on a prompt, it sends the field (or puts the focus in it); in a shop, it presses the button that buys or sells what is selected |
| Space | Press the dialog's "Next" or "Close", or pick the highlighted option of a choice |
| Up, Down | In a choice, move the highlight through the options and "Leave" (going round) |
| `1` to `9` | In a choice, pick that option. While a dialog shows, the number keys do nothing else (no shortcut) |
| Escape | Close the item card, else the window on top (keys, bag, equipment, outfits, status, quests, settings, party, the enlarged minimap), else the chat, else the shop. In a dialog: "Leave" on a choice, "Close" on its last step |
| `H` | Close the windows (not the chat, a dialog or a shop) |
| `F1`, `?` | The keys window (in the mouse HUD the HUD stays beside it, its buttons showing their key badges; it also tells the left and the right click). `?` by the character typed, whatever keys type it (Shift and `/` on a US keyboard, Shift and the key beside `0` on a Spanish one; not on a layout that needs AltGr for it, where `F1` still opens it); its browser action (Firefox's quick find) is cancelled |
| `F2`, `F3` | The status, the bag (on a wide screen, beside the equipment or outfits window when one is open) |
| `F5` | The skills window (never the browser's reload while playing, also in a text field) |
| `F6` | Open or close the enlarged minimap. While it is open the arrows move it and + and Shift + `-` (or the number pad's) zoom it, not the map |
| `F9` | The settings |
| `F11` | The party window. A browser goes full screen with this key: while playing the client always cancels that, also from a text field or over a dialog, where the key does nothing (what a real browser then does is for a test by hand; `keys.html` asks for it) |
| `F7` | Open or close the chat |
| Alt + `1` to `0`, `-`, `=` | Show one of the first twelve emotes (also in a dialog or a shop, and while dead; not on an overlay) |
| `+`, Shift + `-` | Zoom the map a step in or out (see "Zoom"); also the number pad's `+` and `-`. Ctrl and the wheel over the map zoom too |
| Alt + arrows | Turn without walking (`CMSG_PLAYER_CHANGE_DIR`, as the Mana client's Alt + arrow); the players around see it (`SMSG_BEING_CHANGE_DIRECTION`). Not while walking, nor in a dialog, a shop or the trade window |
| Up, Down (in the chat field) | Bring back the lines typed before in the session |
| Tab (in the chat field) | Complete a name or a command; again, the next match |

The client cancels the browser's own action only for these keys, never while a text field has the focus, and
never for a chord with Cmd or Alt (but Alt with a number key, `-` or `=`, the emotes, read by the key's place so
that a Mac's Option works too, and Alt with an arrow, turning: browsers go back and forward in the history with
Alt + Left and Right, which a game in a page must not do by mistake; Chrome and Firefox let a page cancel it, which
the headless Chromium of the smoke test cannot show; `keys.html` asks for them), nor with Ctrl unless it is an arrow: Ctrl + R, Ctrl + L, Ctrl + 1 and the
rest stay the browser's. Enter and Space on a button reached with Tab press that button. Known limits: Chrome
never hands Ctrl + T, Ctrl + N or Ctrl + W to a page (it opens or closes a tab), so no key of the game may use
them; Chrome and Firefox on Linux, and Firefox on Windows, switch tabs with Alt + a number: the client cancels
that, which the headless Chromium of the smoke test cannot show it does in a real browser (it needs a test by hand; `keys.html`, which already asks for Alt + 1, 2, 0, - and =, and the four arrows with Alt); on a Mac, Ctrl + arrow belongs to the system (Mission Control, Spaces), so there walking while attacking
with Left Ctrl held does not reach the page.

In the trade window, Enter presses its main button (confirm, then agree) and Escape cancels the trade; the
arrows and number keys do nothing there.

In the storage window, Escape closes it and tells the server, and Enter presses the button that moves the
amount chosen; the arrows, the number keys and Space do nothing there, nor in a dialog that waits behind it.
In its search field Escape empties the field first. The Mana client has no key for the storage either.

Not yet, because the feature is not there: `R` (refuse trades), `O` and Right Ctrl, Right
Alt (outfits), `F4` (equipment window), `F8` (shortcut window), `F10` (debug),
`F12` (emote shortcuts), `P` (screenshot), Page Up and Page Down (scroll the chat), `[` and
`]` (chat tabs) and the number keys beyond 5 outside a dialog. The quests window has no
factory key in the Mana client either.
