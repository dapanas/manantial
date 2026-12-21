# The test API

What a test, or a person at the browser's console, can ask the running client. The smoke test
([Testing](testing.md)) reads the game only through it.

`window.webClient` (at the end of `js/main.js`) describes the game in plain terms (`player()`, `beings()`,
`dialog()`, `shop()`, `chat()`, `windows()`) and says where each thing is on screen (`tilePoint`, `beingPoint`,
`controlPoint`), so that a test can read the state and touch like a player without knowing the internal names.
`controlPoint(name)` is the middle of the part of the control that shows: a control partly scrolled out of a row or
a list that scrolls (a tab of the skills window, with a game's longer names on a phone) is tapped on the part in view,
as a finger would; `controlBox(name)` stays its whole rectangle. `scrollToControl(name)` scrolls a control into view inside a long window, as a finger would before tapping it.
`gameScreen`, `gameCanvas` and `shortcutBar` name the game screen, the map's canvas and the shortcut bar.
`safeArea()` gives the phone's safe areas as the page has them (`top`, `right`, `bottom`, `left`, in CSS px; 0
where there is none).
For the chat: `chat()` gives the players ignored (`ignored`), the history of every tab (`lines`: kind, speaker, recipient, text, the
`tab` it belongs to, `{kind: general | party | whisper, name}`, its `links` to items and monsters, `{target, label}`, and, for a
whisper sent, whether it was delivered), who the next line goes to (`recipient`, `toParty`), the open `tab`, every tab of the
strip in the order of `chatTab:N` (`tabs`: `kind`, `name`, `unread`, `open`, `inView`, `mark`: the whisper tab's drawn mark), the strip's widths and whether its edges
carry an unread mark (`strip`: `scrollWidth`, `clientWidth`, `unreadLeft`, `unreadRight`), the open tab's lines as drawn in
the order of `chatLine:N` (`shown`: `text`, `color`, `runs` as `dialog()` gives them, `links`), the online list while it shows
and the lines over the map. The controls: `chatTabs` (the strip), `chatTab:N`, `chatTabClose:N` (the ✕ of the tab N, only on
a whisper tab), `chatLink:N` (the links of the open tab's lines), `dialogLink:N` and `questLink:N`; `dialog()` carries the
`links` of its text. `chat()` also gives the server's `chatMaxLine` the client follows and the bytes a line may have with it (`chatBytes`: `map`, `whisper`, `party`). `keptWhispers()` writes what waits to be kept and gives the whisper tabs this account keeps in the browser (`name`, `lines`: how many); `settings()` and `setSetting` know `keepWhispers`.
`itemCard()` describes the item card or the monster card (`open`, `kind`: item or monster, `id`, `name`, `description`,
`facts`, `buttons` besides its ✕, `icon`: the item's drawn, `drawn`: its picture drawn), whose controls are `itemCard` and
`closeItemCard`; `itemFacts(id)` gives an item's facts as the bag lists them, `setItemText(id, {name, description})` gives an
item longer texts (`null` puts the data's back), and `bagShowInChat` is the bag's "Show in chat". `themeColor(name)` gives the
color a theme variable resolves to, and `chatCodeColors()` those of `--chat-text-code-0` to `9`. The runs of `dialog()`,
`questsWindow()` and `shown` carry `link`, what the link they are the label of leads to, or `null`. `player()`
and `beings()` carry the `emote` each being shows (`{id, name}` or `null`) and the speech each being shows and where its bubble was drawn; `announcements()` gives the announcements on screen, oldest first (`text`, `from`, who announced it, or `null`,
whether it is `shown` (`false`: out of sight for want of room, still read by a screen reader) and the `box` each
takes on screen), and `announcementPlacements()` how many times their place was worked out since the page
loaded; `setAnnouncementTimes({base, perLetter, most})` shortens how long the announcements that come from then on stay
(ms: one of 40 letters or fewer, more for each letter beyond, the longest; `null` puts the client's own back), so that a
test sees them go without waiting their 6 to 12 s; the newest is the control `announcement`, all of them together the control
`announcements` (a live region: `controlAttribute('announcements', 'aria-live')`), and the chat log over the map
the control `chatLog`. `receivePacket(name, fields, tail)` feeds the client a packet as if the
map server had sent it, through the same reading as a real one: the smoke test uses it for what the server
cannot be asked for at will (a monster's miss at a known place, a line said by the local player while the
speech bubbles are off), and for the announcements while the announcer NPC is not loaded.
For the sound: `sound()` gives whether this browser can play the data's sounds (`supported`, `format`: `ogg` or
the game's `soundFallback` extension in use, and `playableFallback`: that extension if the browser says it can
play it), whether
the first touch started it (`unlocked`) and it runs (`running`; not while the page is hidden), the `volumes`
applied (`on`, `music`, `effects`), the `music` asked for, whether it plays (`musicPlaying`) or its file could not
be had (`musicError`), the sounds `playing` and the last ones `played` (`file`, `volume` from 0 to 1 before the
settings' volumes, `at` the page's clock in ms); `playMusic(file)` plays a file of the music folder as entering a
map that names it would, `playSound(file)` plays a file of the sfx folder at full volume (on the login screen
too, once the page was touched), and `state()` carries the map's `music`. For the settings: `settings()` gives `sound`,
`music`, `effects`, `names`, `bubbles`, `smoothCamera`, `keepWhispers`, `keepFighting` and `zoomStep`; `setSetting(name, value)`
moves a control as a person would (the zoom step as its buttons would, gliding, but to any step, kept as it is
also where the screen allows less); `forgetSetting('smoothCamera')` forgets that the person chose, so the setting
follows the device again; the controls are `settings` (the button), `settingsWindow` (the window), `closeSettings`,
`settingSound`, `settingMusic`, `settingEffects`, `settingNames`, `settingBubbles`, `settingCamera`, `settingKeepFighting`,
`settingZoomOut`, `settingZoomIn`, `settingZoomReset` and `settingZoomValue` (the step shown), and `windows()` says
whether `settings` is open. `controlDisabled(name)` says whether a control takes no tap (`null`: no such control).
For the zoom: `zoom()` gives the zoom of the last frame drawn: the one `shown` (between two whole ones while a
pinch lasts or a glide goes on), the whole `goal` it ends on, the screen's `automatic` zoom, the `least` and
`most` it allows, the `step` shown (`goal` minus `automatic`; the setting `zoomStep` keeps the one chosen, which
may be beyond what this screen allows), whether a pinch is under way (`gesture`) or a glide (`gliding`), the
`viewRange` in tiles, the page's own zoom as the browser has it (`pageScale`, 1 unless the page itself was
zoomed) and the `frame` it belongs to. `setViewRange(tiles)` simulates a server whose view range is that many
tiles (`null`: the server's `viewRange` in `/config.json`, the game file's, or 14, tmwAthena's unless a server
changes it).
For the camera: `camera()` gives the camera of the last frame drawn, in map pixels: the map pixel at the top left
of the screen (`x`, `y`), how much of the map the screen shows (`width`, `height`), where the camera is heading
(`goal`: `x`, `y` once at rest, the local player in the middle unless the map ends first), whether it is `smooth`
and whether it is `shaking`, the map's size (`mapWidth`, `mapHeight`) and the `frame` it belongs to. The camera
is at rest when `x`, `y` equal the `goal`'s; `tilePoint` and `beingPoint` answer for the camera drawn, so a test
that taps the map after the player moved waits for that first. `emotes()` describes the emote picker (`open`, and its `emotes`, `{id, name}`, in the order of `emote:N`);
its button is `chatEmotes`. `setChatInput(text)` writes in the chat field and `chatIgnore` is the button that ignores the player of the open whisper tab.
`missiles()` gives the missiles in flight (`flying`: `from` and `to`, the beings' ids, the `file`, where it is,
and the `frame` a rotation particle shows) and how many `arrived` at their victim or were `lost`; `state()`
carries `frameMs`, `particleMs` and `coveredMs`, the page's own work in a frame, its particles' part and its covered beings' part (finding them and drawing them again), with `coveredRows`, the rows of beings of several sprites the last frame put together (mean of the last 60
frames, in ms), `particleRoots`, the root particles alive, and `blowRoots`, those that blows started (missiles,
their targets and hit effects). The keys window is the control `keysWindow`.
`floatingTexts()` gives the floating texts rising (`text`, `kind`: `hitByLocalPlayer`, `hitByOther`,
`hitOnPlayer`, `critical`, `dodge`, `missByLocalPlayer` or `miss`, and `color`, `'rainbow'` for a cycle of hues);
`player()` carries `weight` and `maxWeight`; `player()` and every entry of `beings()` carry the
`statusEffects` it has (`{id, particle}`, particle: whether its particle shows now; ids the data does not know
included); `statusIcons()` gives the status icons on the player card (`id`, `name`, `drawn`), the control
`statusIcons` is their row, and `setStatusEffectData(id, {startMessage, endMessage, startAudio, endAudio})` gives
an effect of the data what a game's data could give it (`null` puts the data's own back), to test what is said
and heard; `player()` and, for players, `beings()` carry `dir` (where it
faces) and `shown` (what each equipment slot shows once replacements are applied: an item id, or a hair style
as its negative; slots that show nothing left out). `notices()` gives the notices
on screen and `packetsSent()` (how many packets of each name went to the map server) lets a test see that
something sent nothing; `packetTimes(name)` gives when the last few of a name went, in milliseconds of the page.
For the screens: `windows()` says which one shows (`login`, `characterCreation`, `game`) and which window is
open (`bag`, `status`, `quests`, `keys`, …); `login(user, password)` (with "new account" not ticked) and
`createAccount(user, password)` (ticked) submit the login form, and `loginStatus()` gives its status line; its
controls are `newAccount` (the box), `loginPassword` and `loginButton`, to type into the form as a keyboard would.
For the server list: `servers()` gives whether the login screen shows the server choice (`shown`), the name of
the server `chosen` and the `description` shown for it, whether it can be changed now (`canChange`: on the login
screen, no login under way), the `servers` in the order of `serverOption:N` (`name`, `description`, `gameHost`,
`gamePort`, `bridge`, `data`, `trade`, whether it is the `chosen` one and its server `state`: `checking`,
`online`, `notAnswering`, or `null` when it was never checked, as with one server), the option that has the
focus (`focused`, an index or `null`) and how many server `checks` went out since the page loaded;
`forgetServer()` forgets the server the browser remembers. Its controls are `serverOption:N` and `serverCheck`
("Check again"); `loginUser` is the user field. For the game worlds: `gameWorlds()` gives whether the game world
choice shows (`open`), the `worlds` it offers in the order of `gameWorld:N` (`name`, `players`), the one that
has the focus (`focused`), its `status` line (`text`, and `busy` once one was picked), the name of the game
world the session is on (`entered`, `null` before a login) and how many the login server `listed`; its way back
is the control `gameWorldBack`, and `windows()` says whether `gameWorldChoice` shows. `feedGameWorlds(worlds)`
has every later answer of the login server read as if it listed those game worlds (`[{name, players, ip,
port}]`; without `ip` or `port`, those of the first one it really lists), through the same reading as a real
answer; `feedGameWorlds(null)` ends it.

For the news: `login(user, password)` and `createAccount(user, password)` go on from whatever news there is
without showing the news notice, so that a test meets none it does not play; with `{news: true}` as a third
argument the login stops at the notice as a player's does. `news()` gives the notice (`open`, its `mode`: `new`
while a login waits for it, `again` when it was asked for; `loading`, the `status` it shows in place of a text,
its `text`, its `lines` as `dialog().lines`, the kinds of `elements` its text holds, the labels of the `links`
that can be tapped, in the order of `newsLink:N`, the link question as `asking`: the `href` and `site` it will
open and the `address` and `siteLine` it shows; whether its buttons take no tap yet, `deaf`; the id of the
element `focused`; the text of its `button`) and what the session knows (`known`: it has news, so the "News"
links show; `source`: `{kind, url}`, `kind` being `game` or `updateHost`; `updateHost` as the login server
announced it; `reads`, how many news files were asked for, and `lastRead`, `text` or `none`; `mark`, what the
browser remembers for the server). `setNewsFile(path)` stands for the game file's `news` (`null`: a game that
names none; `undefined`: the game's own again), `forgetNews()` forgets what the browser remembers for the
server, and `feedUpdateHost(address)` gives every login server that update host from then on (`null`: none;
`undefined`: what each announces). `news().waited` is how many milliseconds the last login waited for the news;
`newsFileAt(host, {protocol, hostname})` gives the address `news.txt` would be asked for at that update host by
a page served from there, or `null` when it is never asked; `newsSourceFor(host)` where the news would be read
from with that update host announced, and `setUpdateHostNews(false)` stands for the game file's switch.
Controls: `newsNotice`, `newsBody`, `newsContinue`, `newsLink:N`,
`newsOpen`, `newsCancel`, `newsAddress`, `selectionNews`, `settingsNews`; `windows().news` says whether the
notice shows.
`characterCreation()` describes the character creation screen: `open`, the `name` typed, the look chosen
(`hairStyle`, `hairColor`), what there is to choose from (`hairStyles` in the order of `creationStyle:N`,
`hairColors` in the order of `creationColor:N`, as the numbers of the client data), its `status` line (`text`,
`error`, `busy`) and the `preview` (`ready` once the views show the look chosen, a `checksum` of the big view's
pixels, which changes when the drawing does, the `gender` of the body it draws, as `player()` gives it, and that
`body`). `views` holds the `big` view (`direction` it faces, `checksum`, and how it fits, as a card's preview of
`characterSelection()`: `clipped`, `top`, `height`, `inCard` inside the preview, `scale` in screen pixels per sprite
pixel) and the four `directions` (each with its `direction`, its `label`, whether it is `pressed`, its `checksum`
and how it fits in its button). `walking` and `walkPressed` say whether Walk is on and its button says so.
`samples` are the hair style samples (`hairStyle`, `name`, `label` as a screen reader hears it, `role`, `checked`,
`checksum`), `samplesReady` once they are all drawn in the hair color chosen, and `swatches` the hair color
swatches (`hairColor`, `name`, `label`, `role`, `checked`, `tones`: how many bands); `styleShown` and `colorShown`
are what shows beside their titles, and `groups` the names of their groups (`styles`, `colors`, `directions`).
`nameHint` is the name hint (`text`, `kind`: `info`, `bad` or `good`), `nameSaid` what a screen reader was last
told of it, `canCreate` whether "Create and enter"
takes a tap, `focused` the control with the focus as `controlPoint` names it (`creationStyle:3`), and `layout`
whether it is `wide` and where the preview (`stage`), the `choices` and the buttons (`actions`) are, in CSS px.
Its controls are `creationName`, `creationWalk`, `creationSurprise`, `creationBigView`, `creationDirection:N`,
`creationStyle:N`, `creationColor:N`, `creationCreate` and `creationBack`; `setCreationName(name)` writes the name
as typing it would (the name hint follows), `scrollCreation(y)` scrolls the screen and says where it is, and
`holdCreationSamples(true)` holds the hair style samples undressed from then on (`false` lets them be dressed, a
number lets that many more batches be dressed and then holds them), to try the screen before they are all drawn;
`paintNothingInSamples(true)` has the samples count as painting nothing, as broken data would (`false` undoes it).
`measured` lists the hair styles whose samples were measured for the box the views are drawn in, `measuredBoxes`
the box each was measured with (`{left, top, right, bottom}` in map pixels from the feet, `null` for none),
`sampleBoxes` the box each sample's drawing takes up now, `figureBox` the box the views are drawn in once it is
fixed, `boxKnown` whether it is, and `batchesStarted` how many batches of samples began since the page loaded.
`slowDressing(ms)` has every dressing of a being take that much longer (the look's pieces come late; `0` undoes
it), so that a test can change the hair color while a batch is still being dressed. `preview.ready` is true once the views are dressed and the box of every
hair style is known, the views being drawn only then. `player()` and,
for players, `beings()` carry the look the server reports: `hairStyle`, `hairColor` and `gender` (`F`, `M`, or
`null` for neutral, `unset` when the being was given none), and what is drawn for it: `body`, the sprite of the client data drawn as its body, and `pieces`, `{slot: sprite}` for the equipment slots that show something (`head` is the hair), each as the data writes it, with its dye; the cards of `characterSelection()` carry the same. `dataFile(path)` gives the text of a file of the client data, or `null`. `player()` and every entry of `beings()` say whether the being was `covered` in the last frame (behind what a
layer over the beings draws, and so drawn again over it). Every entry of `beings()` has `nameColor` (the color its name was last drawn in, or `null`), players
have `gm` (an administrator), and every entry has `nameBox`, where its name was last drawn over the map (CSS pixels, measured
through the size the drawing really has on screen; `null` when no name shows), `hpBarBox`, where its monster HP bar was
last drawn, its backdrop included, measured the same way (`null` when none shows), and `sprites`: how many sprites the being is
drawn with at the moment (an NPC of body, hair and three pieces of clothing has 5 once they are loaded).
`beingDrawing(id)` draws a being alone, as the map draws it now, and gives the box of the pixels it paints, in CSS
pixels on screen, or `null`; `beingDrawing(id, true)`, the box of what its sprites paint in every frame of their
actions but dead, each frame drawn on its own (its `y` is the drawing top). `monsterSprites(species)` reads a
monster class from the data if it has not yet and gives its sprites as the data writes them, or `null` when the
data has no such class. `setMonsterSpriteOrder(species, order)` draws a monster
class with its sprites in another order, `order` being their places in the data's list (`[1, 0]` puts the second
first), for the beings it dresses from then on; `null` puts back the data's order; `false` when the class is not
known yet or `order` does not name each of its sprites.
For companion pages: a companion link of a dialog is a `dialogLink:N` as any other, its target in
`dialog().links` and in the `link` of its runs. `companion()` gives the companion panel: whether it shows
(`open`), its `title`, the `address` of its page (path, query and fragment), its `phase` (`loading`, `shown`,
`failed`; `null` when closed), how many `tries` the page took since the panel opened, what the panel says in the
page's place (`status`) and whether "Try again" shows (`retry`); where the panel, its title and its ✕ are
(`rect`, `titleRect`, `closeRect`: `left`, `top`, `right`, `bottom`, `width`, `height` in CSS px); its `frame`
(`sandbox`, `referrerPolicy` and `allow` as its attributes say, `src`, the address it was given, and its `rect`),
`null` while there is none (the page frame); and the companion `prefixes` the game file declares. `openCompanion(address, title)`
opens the panel as a tap on a companion link does and gives `false`, opening nothing, when the address is under
no companion prefix. The controls are `companionPanel`, `companionClose` and `companionRetry`, and
`windows().companion` says whether the panel shows. What the page itself can reach is not the test API's to
say: the frame's page is of another origin; the test world's companion page reports it to its own service
(`test-world/companion.py`).
For the dialog: `dialog()` gives whether it is `open`, whether it waits out of sight while the local player
is dead (`covered`), whether its buttons take no tap yet (`deaf`: for a moment after they come without the
player's doing), the `speaker`, the `text`, the `buttons` (their texts,
in the order of `dialogButton:N`), the `input` of a prompt (`number`, `text` or `null`) and whether it has the
focus (`inputFocused`), its `lines` as drawn (each a `separator` or its `text`, its own `color` and its `runs`:
`text`, the text `code` that colors it, 0 to 9 or `null`, the `color` it is drawn with and whether it is drawn
`bold`), every element its text holds (`elements`, their tag names), whether each line was made once and kept as others came (`linesKept`), the option `highlighted` in a choice (an index of `buttons`, or `null`) and the
number keys the options show (`optionKeys`, empty where they show none); `setDialogInput(value)` types into the
field. `shop()` gives its `mode`, the `items` of the current tab, the one `selected` (index or `null`), the
`amount` its detail says (`null` with nothing selected), the `most` Max gives, the `total` and the coins `left`
under the amount buttons as written, the figures of its top (`bag`, `coins`), the `icons` it shows by name
(`coin`, `coins`, `buy`, `sell`, `bag`, `weight`, `success`, `failure`: the address of the game's picture, or
`client`), its `confirm` button (`text`, the words it shows; `label`, what a screen reader is told; `disabled`,
also when only marked off with `aria-disabled`; `busy` while a purchase or a sale waits for the server's answer;
whether it is `focused`; whether its text `fits` it; `null` when there is none), the shop `answer` the button
shows (`kind`: `done` or `refused`, its `text`, and whether the button is in the `successColor` or the
`dangerColor`; `{}` without one), what a screen reader was told of the last one (`announced`: `{polite,
assertive}`, the texts of the shop's two live regions) and the `facts` its detail shows; each of its `items` also says how its row
shows it: `priceText`, `owned` (the figure it says, 0 when it says none), whether it is `dimmed` (its icon and name; the price stays whole) and its price
`priceUnaffordable` (`priceColor`), whether its icon shows (`iconShown`) and how wide (`iconSize`), and whether
its price has the coin's icon (`coinIcon`). `money(n)` writes an amount of coins as the client does (the HUD and
the shop alike, without the icon). `setShopWaits({answer})` shortens how long a purchase or a sale
waits for the server's answer before the shop gives it up (ms; `null` puts it back). `shopEffects()` lists the parts of the shop's flights shown lately, oldest
first: `n` (counted from the page's start), `kind` (`flight`, `bump`, `count`, `float`, `sparks`, `shake`), `to`
(`bag`, `coins`, `button`), the `text` that floated (or, for a shake, what the button said then), its `duration` in ms, when it began (`at`, as
`performance.now()`) and whether the layer it shows in takes taps (`blocks`). `shopLayer(at)` lists what the shop's answer shows over the
screen, each piece drawn at `at` of its animation (0 its first frame, 1 its last, `'now'` as it is; the animations
are put back where they were): `piece` (`item`, `coin`, `spark`, `float`), its middle `x`, `y` and `width`, `height`
in CSS px, and `onTop`, whether nothing covers it there. A shop answer's tone is in
`sound().played` as `tone:buy`, `tone:sell` or `tone:refused`. The shop's controls are `shopTitle`,
`shopBuyTab`, `shopSellTab`, `shopBag`, `shopCoins`, `shopItem:N`, `shopLess`, `shopMore`, `shopFive`,
`shopTen`, `shopMax`, `shopConfirm:0` and `closeShop`; in `bag()` the `selected` entry carries its `facts` too, each as `{name, value,
text}` (`name` the client data's attribute, or `effect`, or `weight`).
For the items: `inventory()` gives each entry's `slot`, `item`, `name`, `amount`, whether it is `equipped`,
whether its main button uses it (`usable`) or equips and unequips it (`equipment`); `bag()` describes the bag
window: `open`, its `items` in the order of `bagItem:N`, the entry `selected`, and what the `bagShortcut`
control offers for it (`shortcut`: `add`, `remove` or `null`). `shortcuts()` gives the shortcut bar as twelve
entries, one per place (on a narrow phone only the first five show, and `shortcut:N` of the others has no box), `null` for an empty place: per shortcut the `item`, its `name`, the `amount` the
character has (0 when it ran out), whether one is `equipped` and whether a tap uses it (`usable`) or equips
and unequips it. `shortcut:N` is the place N (from 0), wherever it is drawn, whether it holds a shortcut or is
drawn empty; a place that is not drawn has no box. `notices()` gives only their texts; the first notice on
screen is the control `notice`, and the button a notice may carry (the one that removes a shortcut whose item
ran out) is the control `noticeButton`. The items of `shop()` say whether each is `usable`.
`placeChoice()` describes the place choice: whether it shows (`open`; also while an item is dragged, and then
`dragging` is true), the `name` of what is placed, how many `places` it offers (those on screen) and its line
(`text`, `''` while dragging); while it shows, every place on screen is drawn, and `shortcut:N` taps one. Its
controls are `placeChoice` (the line with its button) and `placeChoiceCancel`.
For the equipment: `equipment()` gives whether the equipment window is `open`, its `boxes` in the order of
`equipmentBox:N` (`slot`: `head`, `necklace`, `torso`, `gloves`, `weapon`, `shield`, `ring1`, `ring2`, `legs`, `feet`
or `ammunition`; the `item` in it or 0, its `name`, the `amount` of the ammunition, and whether a two-handed weapon
`blocked` it), the equipment `choice` (`open`, its `slot`, its rows as `items` in the order of `equipmentChoice:N`:
`inventorySlot`, `item`, `name`, whether it is the one `equipped` (with its `description` and all its `facts`' texts),
`selected`, `dimmed` with the `reason` (a level not reached), its `differences` (`fact`, `unit`: `''` or `'%'`,
signed `difference`, `better`, `text`; a value that is no number has `difference` and `better` null), the
names of what else it takes off (`also`) and its accessible name (`label`); `none`, the line that says nothing (else)
fits, or `''`; and the selected row's button, `action`: `open`, its `row`, `text`, `disabled`), the `preview` (`drawn`:
its pixels are not an empty canvas's, and a `checksum` of them; while the window is open, how the local player is
drawn: `scale`, the screen's pixels a map pixel takes, the `box` of map pixels it is sized for, the `room` its
canvas has in the screen's pixels, whether it is `clipped` at the canvas's edges and whether it is `smoothed`) and whether the bag shows `beside` it. `outfits()`
gives whether the outfits window is `open`, the `number` shown, its `items` in the order of `outfitItem:N` (`item`,
`name`, whether it is `carried` and `worn`), its `unequipFirst`, the `adding` list (`open`, its `items` in the order of
`outfitAddItem:N`), the outfits `kept` in the browser's storage for this account (`number`, `items`,
`unequipFirst`) and the `server` they are kept under; `forgetOutfits()` takes them all away. The item card's
buttons are `itemCardAction:N` ("Take out of the outfit"). `itemTip()` gives the item tip: whether it is `open`, its
`item` and `name`, the `differences` it shows (as the choice's) and the `facts` (texts) of an item it does not
compare. `setItemFacts(id, {facts: [[attribute, value]…], weight})` gives an item other item facts and weight, as other
client data would (`null` puts the data's back). `useThemeColor(value)` gives the page another theme color, as a game
file's `themeColor` would, any text (`null`: the game file's again). Controls: `equipment` (the HUD's button),
`equipmentWindow`, `closeEquipment`, `equipmentChoiceAction` (the selected row's Put on or Take off), `itemTip`, `equipmentPreview`, `equipmentOutfits`, `equipmentBag` and `outfitsBag` (the
windows' "Bag", shown where the bag fits beside them), `outfitsWindow`, `closeOutfits`,
`outfitPrevious`, `outfitNext`, `outfitUnequipFirst`, `outfitPutOn`, `outfitAdd`, `outfitTakeWorn`; `windows()` says
whether `equipment` and `outfits` show. `player()` and, for players, `beings()` carry their `equipmentGlows`
(`slot`, `item`, the effect `file`, whether its particles are `shown`, and `paused` while the player is far off
screen); `effectsAlive(file)` counts the root particles alive of the effects started on beings from that file,
and `effectsStarted()` gives the last 32 effects started on beings, oldest first (`n`, how many were started
before it; `being`, its id; `file`; `rotation`, the degrees it was turned by: a monster's attack effect, to
where it faces). Every entry of
`beings()` carries `dir`, where it faces, `drawnDir`, the direction its body sprite draws, `action`, the action
asked of that sprite (`stand`, `walk`, an attack action…), and `actionShown`, the action it draws for it (`attack`
for an attack action it lacks, whatever its name; `stand` for anything else it lacks).
`setMonsterAttack(species, changes)` changes what a monster class's attack 1 says (`action`, `missile`,
`effect`, `hitEffect`, `criticalHitEffect`) as if its data said so, `null` putting back the data's own; `false`
when the class is not known yet. `setMonsterData(text)` reads a `<monsters>` file given as text (its `offset`,
its `<monster>` elements, with all their `<attack>`s) into the client data as a catalog file would, over the
classes it names, and returns their ids (`null` when the text is no such file); `setMonsterData(null)` puts
back what those classes had, only where the test's data is still there (a file of the data read since wins),
and forgets again a class that was not known, so that it is looked for anew.
The `adding` list's `equipment` is read from the inventory itself. `useLanguage(code)` shows the page in `es` or
`en` (`null` puts back the one it started in).
For the keys: each entry of `beings()` says whether it is the `target` and whether the local player is attacking
it (`attacked`); `chat()` says whether its field has the focus (`typing`) and what the chat note says (`note`,
`''` when it does not show; the control `chatNote`); `keys()` gives the rows of the keys
window (`keys`, as written there, and `action`), and `closeKeys` is its close control.
For the connection: `connection()` gives its `status` (`connected`, `waiting` for the next attempt, `trying`,
`given up`, or `kicked` when another session took the account), the `attempt` of `attempts` in the current
round, the overlay's `text` and `detail` and whether it shows them as an `error`, `comebacks` (reconnections
that succeeded) and `earlierSessions` (times an attempt met an earlier session and waited it out);
`dropConnection()` closes the socket underneath as the network would, and `dropConnection(true)` leaves it open
but lets nothing more arrive or leave, as a phone that lost the network. The overlay's buttons are
`overlayButton` and `overlaySecondButton`. `heldConnections()` lists the held connections the page opened again,
oldest first (at most 20): `connection` (`login`, `char` or `map`), `after` (ms it had been opening when it was
given up) and `at` (the page's clock, ms).
The client's own waits: `waits()` gives them as they are now, in ms: `passwordAnswer` (the answer to a password
change, 10000), `loginSpacing` (between two logins of the session, 6000), `earlierSession` (before entering again
an account the server still has in the game, 7000: the server lets go of it after 5 s, so never under that),
`open` and `heldOpen` (a connection opening: given up, 12000, and taken as a held connection, 3500), `probe` (the
answer of a connection asked whether it is there, 5000) and `combat` (how long combat lasts after the last blow,
and how long a monster's blow makes it an attacker, 5000). `setWaits({name: ms})` shortens those it names on
this page, until it is loaded again, so that a test sees them run out without sitting through them; those left
out are the client's own, and `setWaits(null)` puts all back. A test reads `waits()` before it shortens one, so
that the time a player gets stays checked. Nothing a player does reaches them.
For the characters: `characterSelection()` describes the character selection (`open`, its `characters` in the
order of `characterCard:N` with `name`, `level`, `number`, `selected` and `preview` {`ready`, `checksum`, `clipped` (something painted on
the canvas's outer rows or columns: the drawing goes on past them), `top` (its first painted row) of `height`, and
`inCard` (the canvas inside its card), `scale` (the screen's pixels per pixel of the sprite) and `side` (the canvas's
width)}, the
index `selected`, the name of the one being deleted (`deleting`) and whether the typed name lets it go
(`canDelete`), `free`, and `status`); `setDeleteName(text)` types that name. Its controls are `selectionEnter`,
`selectionNew`, `selectionDelete`, `selectionBack`, `deleteName`, `deleteConfirm`, `deleteCancel`; the password change: `characterSelection()`
gives `password` (`open`, and its `status` line: `text`, `error`, `busy`), `setPasswordFields(current, new,
again)` types its three fields and clears that line, and its controls are `selectionPassword`, `passwordCurrent`,
`passwordNew`, `passwordRepeat`, `passwordConfirm`, `passwordCancel`. Its char server connection can misbehave
on purpose: `receiveCharPacket(name, fields)` feeds it a packet as if the char server had sent it (an answer
nobody asked for), `loseCharPackets(sent, received)` loses the packets of those names on the way, each way,
until that connection closes, and `dropCharConnection()` closes its socket underneath (`loseMapPackets(sent,
received)` does the same on the map server's connection of the game played, until called again without them:
a map change fed without the server hearing `CMSG_MAP_LOADED`, which it would refuse by closing it); in the
settings window, `changeCharacter` and `logOut`; `windows()` says whether `characterSelection` shows.
For the trade: `trade()` gives `null` or the trade: `state` (`requested`, `asked`, `open`), `partner`, `mine` and
`theirs` (`items` with `item`, `name`, `amount`, `slot` of one's own and `late` of the other's; `coins`;
`confirmed`), `agreed`, `changedAfterConfirm`, `canAgree`, the window's `bag` in the order of `tradeBagItem:N`,
and the slot `picked` with its `amount`; `setTradeCoins(n)` writes in the coins field. `playerMenu()` gives
whether the player menu is `open`, its `name`, the `facts` under it (level, party and PvP channel, as one line; `''` when
none), whether its player is `ignored` and whether it offers `attack` (its control `playerMenuAttack`); `state()` carries `pvpMap` (the server
said this map is a PvP map) and `pvpSign` (`null`, or the PvP sign's `text` and accessible `label`), and `player()` and, for players, `beings()` carry their `pvpChannel` (0: none). `hoverCard()` gives whether the hover card is `open` and its `lines` (the name first). Controls: `playerMenuTrade`, `playerMenuWhisper`,
`playerMenuIgnore`, `closePlayerMenu`, `tradeAccept`, `tradeDecline`, `tradeRequestCancel`, `tradeLess`,
`tradeMore`, `tradeAll`, `tradeAdd`, `tradeCoins`, `tradeCoinsSet`, `tradeConfirm`, `tradeAgree`, `tradeCancel`,
`closeTrade`, `tradeRequestText`; `windows()` says whether `trade`, `tradeRequest` and `playerMenu` show.
For the storage: `storage()` gives whether the storage window is `open`, the slots `used` and the `max` there
are as the server told, `usedText` as the window writes them, what its `search` field holds, what it lists of
the storage (`stored`, in the order of `storageItem:N`: `slot`, `item`, `name`, `amount`) and of the inventory
(`bag`, in the order of `storageBagItem:N`: also `equipped`, and `refused` once the server refused to store it),
how many slots the storage holds whatever the search (`kept`), the item `picked` (`null`, or `from`: `stored` or
`bag`, `slot`, `amount` and `most`, how many can be moved), `emptyTexts` (what the lists that show nothing say,
the storage's first), `dialogBehind` (a dialog waits out of sight behind the window: `dialog()` still says
`open`, and the control `dialogWindow` does not show), `elements` (the kinds of element the two lists hold),
`scrolled` (how far down the storage's list is, in px) and what drawing it costs: `draws` (how many times the
window was drawn anew since the page loaded: not when nothing it shows changed), `made` (how many slots were
made for it) and `drawMs` (what the last drawing took). `setStorageSearch(text)` writes in the search field,
`setStorageAmount(text)` in the field of the amount, and `scrollStorageTo(n)` scrolls the storage's list until
`storageItem:n` is in sight. Controls: `storageWindow`, `closeStorage`, `storageSearch`, `storageUsed`,
`storagePick` (where the amount is chosen), `storageLess`, `storageCount` (the amount's field), `storageMore`,
`storageAll`, `storageMove`; `windows()` says whether `storage` shows. A storage is fed with
`receivePacket('SMSG_PLAYER_STORAGE_ITEMS', {}, bytes)` (18 bytes a record), `SMSG_PLAYER_STORAGE_EQUIP` (20)
and `SMSG_PLAYER_STORAGE_STATUS`. `setStorageWaits({close})` shortens how long the client waits for the server's
answer to a close of the storage (ms; `null` puts it back), so that a test sees that wait run out.
For the party: `party()` gives the local player's party: its `name` (`null` in no party), its `members` in the
server's order (`id`, `name`, `map`, whether each is `online`, `here` (online, on the map played), the `leader`
and the local player (`self`), its `hp` and `maxHp` and its place `x`, `y`, each `null` until the server tells
it), the `leader`'s name, whether the local player leads (`isLeader`), whether it asked to leave and waits
for the answer (`leaving`), whether the party window asks for a name (`naming`), the `sharing` (`experience`, `items`: true,
false, or `null` while not told), the party `invitation` that waits (`from`, `null` when who invites is out of
sight, and `party`), a party being created (`starting`: the `name` asked for, the `attempt` and who will be
invited, `invite`), the party `list` (`shown`, its `rows` in the order of `partyRow:N`: `name`, `hp` as a
percent or `null`, `state` (`here`, `elsewhere`, `offline`) and `stale`, and how many `more` members it leaves
out) and the party `window` (`open`, its `title`, its `members` in the order of `partyMember:N`: `name`,
`leader`, `state` (`online`, `elsewhere`, `offline`), `map` and whether it has a `kick` button, those in the
order of `partyKick:N`; the `sharing` its switches show and whether they can be moved, `canShare`; the name it
asks about `kicking`; the `text` it shows in no party). `chat()` says whether the next line goes to the party
(`toParty`), and a party line has the kind `party`. Controls: `party` (the HUD's button, in no party),
`partyList`, `closeParty`, `partyLeave`, `partyShareExperience`, `partyShareItems`, `partyKickConfirm`,
`partyKickCancel`, `partyAccept`, `partyDecline`, `partyDeclineIgnore`, `partyInvitationText`, `partyName` (the
name field, written with `setPartyName(text)`), `partyStart`, `playerMenuInvite` and the party tab (a `chatTab:N` whose kind is `party`);
`setPartyWaits({invitation, create, leave, name, quiet, share, pace})` shortens the client's own waits for a party
(ms; `null` puts them back) so that a test sees them run out (`pace`: what the client leaves between two
creations and between two invitations, the server's flood limit); `setTradeWaits({agree})` does the same for the wait
before the button to agree to a trade can be pressed, for a test that only needs a trade done; `sendPacket` takes a third argument, the text of
a variable-length packet;
`windows()` says whether `party` and `partyInvitation` show; `theme()` carries `nameParty`. A party larger than
the test's accounts is fed with `receivePacket('SMSG_PARTY_INFO', {'party name': …}, bytes)`, the members as
the bytes of the packet's repeated part (a list of numbers).
`fonts()` gives the game's fonts as its game file names them (`family`, `file`, `status`: `loading`, `loaded`, `error` when the file did not load, `refused` for an entry the client does not take, whose file is never asked for); `typography()` the text of each font role as drawn (`display`, `title`, `section`, `body`, `label`, `help`, `button`: its computed `family` list, `size`, `weight`, `lineHeight` and, for the button, `width`); `themeValue(name)` a theme variable's value as the page has it now. `portals()` gives every portal of the map shown, the tiles its object covers (`x0`, `y0`, `x1`, `y1`) and where it leads (`dest`, `null` where the object does not say); `prefetched()` gives the map read ahead near a portal (`[{map, status: reading | files | pictures | ready | failed, files, pictures}]`: `files` its files and pictures read, `pictures` how many of them are pictures; `[]` for none) and `setReadAhead(on, metered)` turns reading ahead on or off, `metered` taking the connection as paid by the byte (`true`), not (`false`) or as the browser tells (`null`); `keptMap()` gives the large map kept while a much smaller one is played (`name`, `mode`: `whole` or `layers` (its pictures let go), `bytes` it holds kept whole, `images`: those of its pictures the map played does not use, `allImages`, `held`: what it holds now, whether it holds its `minimap` image, and the `budget`) or `null`, and `setKeptMapBudget(bytes)` sets that budget (`null`: the device's own); `keptMap()` also lists the paths of the pictures it let go (`dropped`); `mapChanges()` counts the kept maps that could not be made ready again (`unparkFailed`) and the maps let go for a map change that no longer applied (`discarded`); `unparkGate(mode)` holds (`'hold'`) or fails (`'fail'`, the next) a kept map's pictures coming back, `null` lifting the hold, and `unparkHeld()` says how many it holds; `setOwnDataVersion(version)` makes the page take its data as of another version (`null`: its own), and `version()` carries `data`, the page's data version (`own`) and the one the last check found `served`; `mapLoading()` gives the map loading notice: whether it is `shown`, its `text` and whether its sign is `moving`. `keysRelease()` gives the arrows' last letting go: the tile being entered (`from`), the tile they last asked for (`before`), the stop's tile asked for (`stop`, `null` when nothing was asked and the walk ends on `before`), the `lead` and the tiles `ahead` it went by; `diagnostics()` gives the last hundred lines of the diagnostics log. `connection()` also carries the `roundTrip` the pings measured (ms, 0 before the first), `typicalRoundTrip` (the middle of the last five, which sets how far ahead the arrows ask) and `legWaitMs`, how long a leg waits for the server's answer; `ping()` sends a ping now (none while one is out); `forgetRoundTrip()` forgets the round trips measured, as on a connection just made: a ping out measures nothing and the answer to the next one measures the link anew; `delayMapPackets(names, ms)` holds the map server's packets of those names back that long (`delayMapPackets([], 0)` ends it); `goTo(x, y)` walks to a tile as a tap there would, however far. `walkMarker()` gives the walk marker (its tile `x`, `y`, whether it is crossed out, `refused`, its `age` in ms and its shake, `offset`, in map pixels) or `null`; `legFor(rows, x0, y0, x1, y1)` the leg the client would ask for on a map of walls given as rows (`#` a wall): `steps` of its path, `legSteps`, the `leg`'s last tile, and whether the server's search takes the leg (`legAccepted`) and the whole path (`wholeAccepted`); `theme()` carries `walkMarkerRefused`.
For the minimap: `minimap()` gives whether the enlarged minimap is open (`large`) and what the minimap showing
(the small one, or the enlarged one while open) last drew: its `dots`, each one's
`kind` (`localPlayer`, `npc`, `monster`, `player` or `party`), the being's or the party member's `id` and `name`, its
`color`, the tile it stands for (`x`, `y`, with fractions while a being walks), whether it falls inside what
the minimap shows (`shown`), where it is on screen (`at`, CSS pixels, or `null` when not shown) and, for a party dot, whether the member
is in sight (`seen`); its `signs`, each one's `kind` (`portal` or `landmark`), `name` (a landmark's), tile (`x`, `y`),
whether it is drawn (`shown`), where (`at`) and whether as its `icon`; the landmarks' names on the enlarged minimap
(`labels`: `name`, its `box` on screen, whether it is drawn, `shown`: one with no room is not), how many times they
were laid out (`layouts`), the enlarged minimap's `view` (`scale`: CSS pixels a tile; `least`, the whole map;
`most`; `opening`; the tile at its middle, `x` and `y`, with their limits `xLeast`, `xMost`, `yLeast`, `yMost`;
whether it is `gliding`; the map's `mapWidth` and `mapHeight`; `null` while closed) and the text of the card of
the sign touched (`info`, or `null`). Its controls: `minimap` (the small one), `minimapWindow`, `minimapMap` (the
enlarged one's canvas), `closeMinimap`, `minimapZoomIn`, `minimapZoomOut`, `minimapCentre` and `minimapInfo`;
`windows()` says whether `minimapLarge` shows; `theme()` carries `minimapParty`, `minimapPortal`,
`minimapLandmark` and `minimapName`. A member's place is fed with
`receivePacket('SMSG_PARTY_UPDATE_COORDS', {'account id': id, x, y})`.
`controlOnTop(name)` says whether a touch anywhere on a control would reach it (a grid of points over it, each
with the control or something inside it on top; `null` when it does not show); `stacksOver(name, other)` whether
the first control is drawn over the second where both are, shown or not; `stretchWindows(px)` makes every window
at least that tall, as a game's longer texts do (`null` puts their own height back); `lengthenWindows(px)` adds
that much to what every window holds (a spacer at its end), so that each one scrolls (`null` takes it away), and
`scrollControlTo(name, 'top' or 'bottom')` scrolls a control that scrolls (a window) to that end, as a finger
would, and says whether it moved; `focusControl(name)` puts the focus on a control as a keyboard's Tab would (the
browser scrolls it into view); the control `titleBar:<window>` is a window's title bar (`titleBar:settingsWindow`). The windows themselves are the controls `bagWindow`, `statusWindow`,
`questsWindow`, `settingsWindow`, `partyWindow`, `playerMenuWindow`, `chatWindow`, `dialogWindow`, `shopWindow`,
`tradeWindow` and `storageWindow`, and `cards` is what holds the death card, the
trade request and the party invitation.
`controlOpacity(name)` gives how opaque a control is drawn, with what holds it (1: fully; `null` when it does
not show): what the client dims cannot be used now, as the sit button and the shortcuts of a dead player.
For the death: `windows()` says whether the `deathCard` shows; `death()` gives whether it is `shown`, its
`text`, whether it is `asking` before respawning (in a party) and whether the respawn was asked of the server
and its answer is `waiting`; its controls are `deathCard`, `deathRespawn`, `deathConfirm` and `deathCancel`.
`player()` says whether the local player is `dead` (every entry of `beings()` already does, and a dead player's
entry keeps its `nameBox` and `speechBox`); `bag()` says whether its items are `available` (not while dead),
and its `selected` entry carries its `buttons` in the order of `bagButton:N` (`text`, `disabled`, and
`action`: it uses, equips, unequips or drops the item) and the `note` that says why they are unavailable (`''`
otherwise); every entry of `inventory()` and of `bag()` says whether it is `droppable` (`false` for an undroppable
item), `setItemDroppable(id, droppable)` says it of an item as other client data would with `drop="false"`
(`null` puts the data's word back), and `askDrop(slot, amount)` asks for a drop as anything of the page but the
bag's buttons would, and returns whether the server was asked; in `party()` every member, every row of the party `list` and every row of the party `window` says
whether that member is `dead`. A death is fed with `receivePacket('SMSG_BEING_REMOVE', {'block id': id, type:
1})`, the local player's or another being's, and ended with a map change fed (`SMSG_PLAYER_WARP`) or
`SMSG_BEING_RESURRECT`.
For the bars of the player card: `bars()` gives `hp`, `mp` and `experience` as drawn: the share of the bar its
fill takes (`percent`), the fill's `color`, any `text` in sight and what a resting pointer would show (`title`;
both empty for MP and experience), and what a screen reader is told (`role`, `label`, `now` and `valueText`);
their controls are `hpBar`, `mpBar` and `experienceBar`, inside `status`, the player card. `player()` carries
`mp`, `maxMp` and `nextExperience` (the last two `null` until the server tells them); `statusWindow()` gives
whether the status window is `open` and its first `rows` (`name` and `value` as written: HP, MP, experience,
weight). A stat is fed with `receivePacket('SMSG_PLAYER_STAT_UPDATE_1', {'sp type': n, value})`.
`tradeSafety()` gives whether an offer of a broken trade may be left on the server (`tainted`) and whether a
request is clearing it (`cleaning`); `sendPacket(name, fields)` sends the map server any packet as it is, to
play a client that does what this one never does;
`typedLines()` gives how many typed lines the chat field can bring back.
`view()` gives how the map is drawn: the real pixels of the drawing (`width`, `height`), the screen
`density` and the `zoom`. `viewMap(name, x, y)` draws another map of the client data in place of the one played,
with the local player put on that tile, without telling the server (to see what a map of the base data shows,
which the server does not have), and `viewMap(null)` brings back the map played and the player's place; both
resolve to the name of the map drawn (the map viewed asked for again is not read again: only the place changes,
so a test can walk the view over it). It is only a drawing test: while another map is viewed the client takes no
game action (`state().canAct` is false; a tap or a key sends no walk with that map's coordinates, and what it was
doing is dropped), and a real map change or a reconnection forgets the map viewed, so a later `viewMap(null)`
changes nothing; `dataHas(path)` says whether the client data has that file (`maps/x.tmx`),
so the steps that draw a base map say `SKIP` where the deployment serves only the game's own data. `mapDrawing()` gives the current map's `width` and `height` in tiles, its `animatedTiles` (tiles of
its tilesets that have an animation), its `animationStamp` (how many updates changed a frame), the `chunks` painted
and kept, the animated tiles in them (`animatedInChunks`), their pixels (`chunkPixels`), how many it painted
(`chunksPainted`), the places of chunks it painted at least once (`chunksDistinct`), how many it freed
(`chunksFreed`), the most kept at once (`chunksMost`), the `chunkBudget` (of the size of the last view drawn), how many
kept are near the view (`chunksNear`, which the budget never frees) and the slowest frame's work in ms
(`worstFrameMs`; `resetMapDrawing()` starts those two again, and the places of `chunksDistinct`), the map's `mask` and its drawn `layers` in order
(`name`, `mask`, and whether it is `shown`), and its `ambientLayers` (`kind`, `overlay` or `background`, the
`image`, its `mask`, whether it is `shown` and `loaded`, `keepRatio`, and how far it slid within its image, `x`
and `y`), and its `minimap` image's build: whether it is `ready`, how many tiles of the first build already show (`shownTiles`), how many `builds` ended, and of the last one (or the
one under way) its `slices` (frames), their `ms` of work, the largest (`worstSliceMs`) and the `tiles` it worked out;
`chunkMismatch(x0, y0, x1, y1)` gives how many pixels of that area of tiles the kept chunks draw
differently from its tiles painted one by one (`lower` and `upper`, the layers under and over the beings: 0 and
0 when the chunks are right); `minimapMismatch()`, how many pixels of the minimap image differ from one built at
once from every tile and layer shown (0 when it is right; null while a build goes on); `dataKept()` lists the files of the client data the page keeps read. `mapEffects()` gives the effects of the map shown
(its effect objects and the portal marker of each portal): the `file`, whether it is a `portal`, its `x`, `y`,
`width` and `height` in pixels, whether its emitters spawn now (`running`; not when far off screen) and how many
`particles` it spawned are alive. `theme()` gives the theme as the drawing uses it (colors by name of `js/theme.js`, as
`#rrggbb` or `rgb(r g b / a)`, `rainbow` for a damage kind that cycles, and `fontUi`); `setThemeVariable(name,
value)` sets a theme variable on the page (`null` removes it) and has the drawing read the theme again;
`questsWindow()` gives whether the quests window is `open` and its `quests` (`name`, the `lines` of its text as
`dialog().lines`, and their `elements`); `setQuestData(id, {name, text: [rows]})` gives the quest log a quest
the client data does not have, shown while the quest variable `id` is 1 (`null` takes it away).
`textCodeColors()` gives the ten colors of the text codes `##0` to `##9` as the page resolves their theme
variables now.
`install()` describes the install card: whether it is `shown`, its `way` (`prompt`, `steps` or `null`), the browser's install steps (`device`: `iphone` or `ipad`, `browser`: `safari`, `chrome` or `other`; `null` where it has none), whether the page is the `installed` app, whether the install prompt is `offered` or out (`asking`), until when "Not now" keeps it away (`notNowUntil`, ms since 1970, or `null`), and whether the install steps are open (`stepsOpen`) with each step as shown (`steps`: `text`, `icon`: `share`, `addToHomeScreen`, `safari` or `null`). `setInstallNotNow(until)` sets that time as "Not now" keeps it (`null` forgets it) and draws the card again. `windows()` says whether `installSteps` shows; the controls are `installCard`, `installButton`, `installNotNow`, `installSteps`, `installStepsClose`, `installStepsDone` and `installStepList` (its scrolling steps).
`license()` describes the license notice (`ready` once filled, its `text`, the `copyright`, the address of the full `license`, the addresses of the other licenses' texts it links to (`otherLicenses`), the game's `sourceUrl`, the titles of the `credits` boxes and the game's `gameCredits` as `{text, url}`); `windows()` says whether `license` shows, and its controls are `loginLicense`, `settingsLicense`, `closeLicense` and `licenseBody` (its scrolling text). `text(key, values)` gives a text as the page shows it now, in its language and with the game's changes. `walkable(x, y)` says whether a being can stand on a tile of the current map. `controlBox(name)` gives the rectangle a control takes on screen, to check that nothing covers anything, and
`catalogs(folder, monsters, npcs)` reads the catalogs of a set of client data kept in that folder of the data as entering a game with it would, then looks for those monster and NPC classes all at once: `start` (the `monsters`, `{class: name}`, the `npcs` and the `files` known before looking), `found` (`monsters`: `{class: name or null}`, `npcs`: `{class: how many sprites}`), the `effects`, every catalog file read, in order (`files`), and how many times each file was really asked of the server (`reads`); `null` when the data has no such folder. Its fourth argument: `failOnce`, files that do not arrive the first time they are asked for (`first` is then the look made at once and `found` the one made after the data's wait); `items`, ids whose worn sprite for each gender comes in `pieces` (`{id: {F, M, N}}`) and whether each may be dropped in `droppable` (`{id: false}` for an undroppable item); `links`, link targets whose names come in `links`, as read before looking; `skillSets`, the names of the skill sets read (`null` for one without a name), and
`skillsRead`, whether a file whose root is `<skills>` was. `feedReconnectionLook({gender, hairStyle, hairColor})` changes what the character list says of the character at the next reconnection; `showAmbientLayers(false)` draws the map without its ambient layers, for a test that compares pixels, and `true` puts them back.

The night and the weather: `night()` gives the game file's night (`configured`, `timeZone`, `dusk`, `dawn`, `twilight` in minutes, `lightItems` by item id as `{radius, color}`), the `minute` of the day the game clock reads, what forces it (`forced`, a minute, and `forcedBy`, `'address'` or `'test'`), whether the map drawn `darkens` and is `indoor` (its property or the game file's `indoorMaps`), the `setting`, how far into the night the last frame drew the map, the minimap and the enlarged minimap (`amount`, `minimapAmount`, `largeMinimapAmount`, 0 to 1), the map lights of the map drawn (`lights`: `{x, y}` in map pixels, `radius` in tiles, `color`, `flicker`, `strength`, `kind` `'tile'` or `'object'`), the lights the last frame drew (`lit`: `{x, y, radius, power, flicker, kind, being, color}`, `kind` `'item'` with the `being` that wears it), what the sky was drawn as (`sky`: `'none'`, `'fill'`, one rectangle, or `'layer'`, the one layer with lights or fog), the game file's `indoorMaps` as written, and the mean cost per frame of the sky (`ms`: the night, the rain's darker light and the fog; the weather's `ms` is its streaks and their update). `setGameClock("HH:MM")` puts the game clock at that time for the tab, kept through reloads unless the address forces one, and `setGameClock(null)` gives it back to the device's clock. `weather()` gives the game file's `bits`, the map's `mask`, the weather `wanted` now (`{rain, fog}`, 0 to 1: none indoors or with the setting off), the `rain` and `fog` drawn now (eased), the `drops` falling, how long the fog has `drift`ed (ms), how long it takes to come and go (`easeMs`), `forced`, `forcedBy`, the `setting` and its mean cost per frame (`ms`). `setWeatherEase(ms)` sets how long the weather takes to come and go, for a test that only needs it there (`null`: the client's own 2.5 s again). `setWeather("rain,fog")` (`rain`, `heavyRain`, `fog`, joined by commas, or `none`) forces the weather for the tab in the same way, and `setWeather(null)` follows the map's mask again. `skyPixel(x, y)` gives the sky's layer at a point of the map (map pixels) as the last frame drew it, `[r, g, b, a]` 0 to 255 (null when it drew no layer), and `mapPoint(x, y)` the screen point of a point of the map. `holdClearDay()` holds the game clock at noon and the weather clear for the tab, unless the address forces either: the smoke test calls it before every login, so no step that compares the screen meets the night of the real clock or a server's rain. `catalogFiles()` gives the catalog files read so far in the game played.
The lively floor items and the ambient life: `livelyItems()` gives whether the game file has them (`configured`), whether the tab holds them (`held`), their `setting`, whether they show now (`on`), how many drop `arcs` and `sparkles` the frames drew (each counted where it is drawn, not where it is decided) and pick-up `flights` started since the page loaded, the `highest` a frame drew an item over its tile (map pixels), the `shortFlights` under way (another player's pick-ups) and how many a frame drew (`shortFlightsDrawn`), and each floor item as `{id, dropped, arc}` (`dropped`: the server said it was just dropped; `arc`: `{dx, lift}` in map pixels as the last frame drew it, else `null`). `pickUpEffects()` lists the parts of the pick-up flights shown lately, oldest first, as `shopEffects()` does: `{n, kind, to, text, being, duration, at, blocks}`, `kind` `flight`, `bump` or `float` (`to`: `carriedCount`; `text`: what the carried count said as the icon set off and as it landed, "×6" and "×7", and what floated, "+3"; `item`: the item the count was of, `null` for the float) or `shortFlight` (`to`: `player`, `being`: that player's id; recorded when a frame first draws it), `blocks` whether the layer or the carried count takes taps. `pickUpLayer(at)` gives what a pick-up flight shows over the screen as `shopLayer(at)` does (pieces `item` and `float`), and `carriedCount()` the HUD's carried count: whether it is `shown`, its `text` ("Acorn ×7", or "×7" where the name has no room: `named`), the `item` it is of, the `amount` it says, whether it shows the item's `icon`, and its `box`; `setCarriedCountStays(ms)` shortens how long it stays after the last icon landed on it (`null` puts the client's own time back). `ambientLife()` gives whether the game file has any (`configured`), `held`, its `setting`, whether it shows now (`on`), the `entries` of the map drawn (`[{kind, count}]`), the `most` a map shows, the `butterflies` alive (`{x, y}` in map pixels), how many the last frame drew (`shown`) and how much of them (`calm`, 0 to 1: none in the rain nor at night), the `view` in map pixels and its mean cost per frame (`ms`). `holdLively(true)` holds both for the tab, kept through reloads, as if the game had neither (no butterfly, no arc nor sparkle, and a pick-up says its notice), and `holdLively(false)` lets them go: the smoke test holds them before every login, so no step that compares the screen meets a butterfly and a pick-up says what it always said, and their own steps let them go. `noticeLog()` lists the last notices shown (60 at most), oldest first, those gone from the screen too, as `{n, text}` with `n` counted from the page's start: a step that asks what was said since a moment keeps the last `n` and reads the ones after it, since `notices()` gives only those on screen now. `player()` carries `pickUpsAsked`, how many pick-ups asked for wait for the server's answer. `settings()`, `setSetting` and `forgetSetting` know `ambientLife` and `livelyItems`; the controls are `settingAmbientLife`, `settingLivelyItems` and `bagCount`.
`focused()` the named control that has the focus, an item of a list as `name:N` (`ringButton:0`), or `null`; `controlAttribute(name, attribute)` an attribute of a control (`role`). For the touch screen's HUD: `ring()` describes the action ring or fan (`open`, `mode`: `ring` or `fan`, its `target` `{kind, id}`, its `buttons` in the order of `ringButton:N` as `{does, label, icon}` (`icon`: the address of the game's picture, or `null` for the client's), whether they open `animated` and whether that animation is over (`settled`: their boxes are then where they stay), the screen point its buttons go around (`centre`) and the one of its target (`targetPoint`: they differ where the ring had to slide inside the screen), how it was laid out last (`placement`: `whole` around its target, `slid` inside the screen, on an `arc`, or `pushed` over its target where nothing else fits; `null` for the fan), its `reach` (how near its buttons may come to `targetPoint`, CSS px), its target's `targetBox` (from its drawing top to its feet, as wide as any frame reaches), and its `clearance` as the last frame placed it (`nearest`: the nearest a button is to the point it was laid out around; `covers`: whether one covers `targetBox`, and by how many CSS px, `overlap`; `kept`: that frame kept the layout the one before had), whether every game icon in it was drawn when it opened (`readyAtOpen`), whether a button still takes no tap (`deaf`: one the ring put under the point that opened it, slid inside the screen, for a moment after it opened), how a button opens, read from the style sheet (`opening`: `{duration}` in ms and the first keyframe's `{opacity, transform}`, or `null`), and how many ring layouts were worked out since the page loaded (`layoutsWorked`)); `closeRing()` closes it; `openRingAt({x, y}, me)` opens the target's ring (the me ring without one, or with `me`) at a screen point instead of around it, to see it kept inside the screen; `touchTarget()` gives the target as the touch screen sees it (`{kind: monster, npc, player, floorItem or me, id}` or `null`); `pickTouchTarget(id)` makes a being or a floor item (by block id) the target as a first tap would (`null`: none); `thumb()` gives the thumb button (`does`: `stand`, `attack`, `talk`, `ring`, `pickUp` or `me`, and `now`, what a tap would do at this very moment, since the button looks again four times a second; its `label`, its `icon`: the game picture's address, `face` or `client`, its `side` and how many there are, `count`, which way the face drawn on it looks, `faceFacing`, and of that `face` the rows of the local player it shows, `from` and `to` in map pixels from the feet, the highest row painted standing without the hat, `bare`, and with it, `top`, and the `hat` it was dressed with); `forgetAttacker()` forgets who last hit the local player; `hudDefaults()` gives what the game file said of the HUD's settings as taken (`actionPlacement`, `thumbSide`, `keyBadges`), `hudIcons()` the game's HUD icons (`{name: address}`). `settings()`, `setSetting` and `forgetSetting` know `actionPlacement`, `thumbSide` and `keyBadges` (`never`, `hover` or `always`). For the mouse HUD: `pointerMode()` gives the pointer mode (`touch` or `mouse`); `keyBadges()` the key badges of the named controls on the page (`status`, `minimap`, `chat`, `partyList`, `chatSend`, `thumb`, `ringButton:N`), by name, each `{key, shown, box, color, background}` (`shown`: it and its control show; `color` and `background` as the browser computes them); `hudTip()` the HUD tip (`open`, its `name`, its `key` or `null`, its `box`); `putShortcut(item, place)` puts an item on a place of the shortcut bar as the place choice would (`null` empties the place); `keys()` lists the keys window's rows, the two clicks among them. `ring()`'s `centre` is the point clicked for a ring a right click opened, where it fits; its `searches` how many times a layout was searched for beyond the whole ring since it opened, and its `shape` each button's place relative to that centre as one frame put it. `player()` carries `pendingAction` (`attack`, `talk`, `pickUp`, `trade` or `null`: what the local player walks to do) and `attackingId` (the being it attacks, or `null`) and `skills()` `described` (whether the client data describes skills). The controls are `thumb`, `coins`, `actionRing`, `ringButton:N`, `settingPlacementRing`, `settingPlacementFan`, `settingThumbLeft`, `settingThumbRight`, `settingKeyBadges` and `settingKeyBadgesNever`, `settingKeyBadgesHover`, `settingKeyBadgesAlways`; the controls `attack` and `pickUp` are gone with their buttons. For a theme's pictures: `themePictures()` gives, by picture variable (`--surface-texture`, `--surface-raised-texture`, `--panel-border-picture`, `--hud-texture`, `--hud-border-picture`), the whole address the page applies, or `null`; `themeLength(name)` a length theme variable in CSS pixels; `controlLook(name)` how a named control is drawn, shown or not: its `texture` (whole address or `null`), `textureSize`, `rendering` (its image-rendering), `borderPicture`, `borderPictureWidth` (as CSS writes it), `borderWidths` (top, right, bottom, left: the room made for it), `backgroundColor`, `backgroundClip`, `color`, its `outline` (`style`, `width`, `color`) and whether a keyboard gave it the focus (`focusVisible`).
The combat items: `combatItems()` gives whether the local player is in combat (`inCombat`) and how long combat lasts after the last blow (`combatMs`), whether item healing is under way as the server told it (`itemHealing`), the `button` (`shown`: drawn, so not under a ring that stands over it; `leaving`: fading away; its `box` as the page lays it out, not as drawn while it grows in; its `icon`: `game` or `client`, the game's `iconAddress` for it, its `label`, `expanded` and `key` as a screen reader is told them, the `animation` it shows with, `{name, duration}` in ms or `null`, and `animating`: whether that animation is still running), whether the strip is `open`, the animation its buttons open with (`opening`, or `null`), its `items` in the order of `combatItem:N` (`{item, name, slot, amount, amountShown, amountInside, marked, out, label, box}`: `amountShown` the amount as its button writes it and `amountInside` whether that fits the button, `marked` dimmed for item healing, `out` run out since the strip opened), how many times a strip was built since the page loaded (`builds`: one per opening), what a screen reader was told as the button showed (`said`), the button that opens the bag when some have no room (`more`: `{left, box}`, or `null`) and the items used, the last one first (`lastUsed`). Its controls are `combatItemsButton`, `combatItemsStrip`, `combatItem:N` and `combatItemsMore`. `closeCombatItems()` closes the strip as a tap outside it would; `endCombat()` forgets the blows given and taken, so that combat is over at once unless an attack is under way; `useHudIcons({combatItems: 'picture.png'})` gives HUD icons other pictures of the game's folder, as its game file's `hud.icons` would, and `useHudIcons(null)` gives the game file's own back. A blow is fed as the server's `SMSG_BEING_ACTION`, and item healing as `SMSG_PLAYER_STATUS_CHANGE` with `opt2` 256.

**Its shape does not change when the client is renamed or reorganized:** that is what lets `smoke_test.py` keep
working as a test after a large change.

For the skills: `skills()` gives the skills window as drawn: whether it is `open`, its `tabs` (names) and the
`tab` shown, the `rows` of that tab (`id`, `name`, `level`: the number in its words, `description`, `icon`:
drawn, `active`: marked, `selected`, `spell`: the words of its spell's button or `null`), the skill `points` (the
server's) and their words (`pointsText`), the job level's words (`jobText`), the raise button's words with
its cost (`raiseText`), whether the raise is on (`canRaise`), and the skills the server listed
(`known`: `id`, `level`, `canRaise`, `focus`, `active`); without a game, an empty window.
The controls are `skills` (the HUD's button), `closeSkills`, `skillsWindow`, `skillsRaise`, `skillsPoints`, `skillsTabs` (the row of tabs),
`spellLine` and `spellAdd`, and the lists `skillTab`, `skillRow`, `skillShortcut` (the "To the bar" button of a
skill with a spell) and `spellShortcut` (the button that takes a spell shortcut off); `windows()` says whether
`skills` is open. `setSkillData(id, {name, description})` gives a skill other texts (null gives back the data's),
`setSkillSetNames(names)` gives the skill sets other names, in order (null gives back the data's),
`setSpellLine(text)` writes in the spell field. `skillsDataFrom(folder)` shows the skills of a set of client
data kept in that folder of the data, read as entering a game with it would (one without `skills.xml` gives the
fallback), in place of the game's; `null` gives back the game's. `shortcuts()` gives a spell shortcut as `{spell, skill, name}`.
`player()` carries `jobLevel`, `jobExperience`, `nextJobExperience`, `skillPoints` and `attackRange`. `missiles()` also gives the last 16 missiles `fired` (`from`, `to`, `file`), and `blows()`
the last 16 blows the client was told of (`from`, or `null`; `to`; `damage`; and for a monster's, `attack`, the
id of the monster attack it was drawn as, 1 or a distance attack's, and `distance`, the tiles between the two;
both `null` for another's).

For the client version: `version()` gives the version the page was served with (`own`, `null` without one), the
one the last version check was answered with (`served`), how many answers came (`checks`) and whether the new
version card's buttons still take no tap (`deaf`);
`setVersionCheckEvery(ms)` sets the time between two checks (5 minutes by default; 100 ms at least), the next
one coming after it. `windows()` says whether the new version card shows (`newVersion`); its controls are
`newVersion`, `newVersionReload` and `newVersionLater`.
