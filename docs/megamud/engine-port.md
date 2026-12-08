# Porting MegaMUD's engine

Decided 2026-10-12: mudengine's own decision engine is replaced by a port of
`megamud.exe`'s, function by function, and the character settings are replaced
by MegaMUD's own. The world graph, the display, the parsers that feed it and
the connection stay. The work is on the `megamud-engine` branch. The swap
happened on 2026-10-14: every character runs on the port, and the old engine's
modules (_Deleted at the swap_, below) are gone.

How the port sits inside the client is described in
[`docs/codebase/engine.md`](../codebase/engine.md).

The readings behind every step are in `megamud-exe.md`, with addresses.

## The shape of MegaMUD's engine

**Three entry points**, all window messages handled by `0x4657f0`:

- **Data** (`0x499`, from the network thread `0x42c910`) → `0x462c00` →
  `ParseData` (`0x479630`). It frames characters into a line buffer, keeping
  each character's colour beside it (handlers test colours: `Also here:` must
  be magenta or green), then hands each line to `0x479b20`, which dispatches to
  the line handlers.
- **Once a second** (`WM_TIMER` 100) → `0x4653d0`. It stamps the clock
  (`0x32290`, `_time64`). Every timing test reads that stamp, never a live
  clock. Then come AFK, events, lag re-prompts after `Comms.LagWait` and the
  periodic checks.
- **Silence** (`0x49c`, after 2, 5, 10, 30 and 60 seconds without data) →
  `0x464910`, which includes the `{30s}` tick (`0x40a9c0`).

The port has these as `script/timer.ts`: the host calls `secondTick` once a
second, `dataArrived` whenever data is read, and `quietTick` from its read
loop. `quietTick` is the network thread's part (`0x42c910`): with nothing
received it runs the data message (and so the scheduler) once a second and
the silences after `Comms.LagWait` + 2, + 6 and + 10 seconds.

The activity state (`db28`, set by `0x4aa770`) is one of the 48 the status
bar names (`0x4ac2a0`): 0 Nothing, 3 Resting, 5 Meditating, 9–15 the attack
casts, 0x11 Attacking, 0x16 Moving/Running, … See `states.ts`.

**One scheduler, `0x40bab0`, run from `ParseData`** after a chunk, when no
partial line is held and bit 0 of `d904` is set. Each pass
asks the steps below in order, and the first that sends something ends the
pass. The numbers are the `{D%d}` debug tags MegaMUD logs.

| D     | Address                | Step                                                                |
| ----- | ---------------------- | ------------------------------------------------------------------- |
| —     | `0x416f80`             | housekeeping before anything                                        |
| —     | `0x48ad60`             | the pending list: `@wait`, `@comeback`, `drop`, `suicide`, `reroll` |
| —     | `0x42c150`             | `break` out of a fight that is over                                 |
| 10    | `0x414300`             | health, first pass (only while `e23c`)                              |
| 12    | `0x40b520`             | backstab kit: shield off, BS weapon on, sneak                       |
| 13    | `0x40b200`             | game setup: `set statline`, `brief`, …                              |
| 14    | `0x40d0e0`             | `exp`, `spells`/`powers`, `stat` when stale                         |
| 15    | `0x407e40`             | inventory when stale                                                |
| 16    | `0x40d820`             | who's online                                                        |
| 17    | `0x408e40`             | party status, `@health`                                             |
| 18    | `0x410780`             | discard unwanted coins                                              |
| 51    | `0x497840`             | recover a corpse                                                    |
| 19    | `0x40e080`             | get what we collect                                                 |
| 20    | `0x410d00`             | auto-equip                                                          |
| 21    | `0x49c570`             | rules (`[Rules]`): conditions and actions                           |
| 22    | `0x4066f0`             | bless, in combat                                                    |
| 23    | `0x4120b0`             | combat: heal (`0x412120`) and attack (`0x412b10` → `0x40f510`)      |
| 24    | `0x410440`             | stay hidden, in combat                                              |
| 26    | `0x410130`             | cures, in combat                                                    |
| 27    | `0x407ee0`             | invite players                                                      |
| 28    | `0x413760`             | heal casts                                                          |
| 29    | `0x407390`             | events: logon, logoff, re-log, timed, repeated                      |
| 50    | `0x403c70`             | ability monitors                                                    |
| 30    | `0x40dc20`, `0x40e190` | low-HP escape, then running away                                    |
| 31    | `0x4118f0`             | exit: BBS shutdown, timed logoff, relog                             |
| 33/34 | `0x410440`, `0x410130` | hide and cures, out of combat                                       |
| 35    | `0x408100`             | look at a player                                                    |
| 36    | `0x40d2e0`             | track a player                                                      |
| 37    | `0x40b300`             | share cash with the party                                           |
| 38    | `0x46fee0`             | `sys stat room` check                                               |
| 39    | `0x414300`             | health: full spells, regen, rest, meditate                          |
| 40    | `0x406d90`             | deposit                                                             |
| 41    | `0x40d8a0`             | withdraw                                                            |
| 42    | `0x406b60`             | buy                                                                 |
| 43    | `0x40b0b0`             | sell                                                                |
| 44    | `0x407c90`             | an imported path's commands                                         |
| 45    | `0x40aff0`             | search                                                              |
| 46    | `0x40ce50`             | stash                                                               |
| 47    | `0x408270`             | roaming, and finding the way back when lost                         |
| 48    | `0x409170`             | walk the path (the way to it is our world graph's)                  |
| 49    | `0x407ac0`, `0x40b520` | hide, sneak                                                         |

After a pass that sent, the status (`0x4ac2a0`: Resting, Meditating, Party
Wait, …) is refreshed.

The state lives in one struct per connection. The settings are fields of the
same struct, loaded from the character's INI by `0x449aa0`, with defaults set
by `0x447f40`.

## The port

`src/main/megamud/`, one module per MegaMUD function or tight group of
functions, each naming its address. Each is ported from the decompile with its
branches in the same order, and tested with cases read off that decompile.

- `Session.ts` and `StateFields.ts`: the state the steps read and write, with
  named fields. Each field's comment gives its struct offset. Nothing is named
  by its offset: a field only partly understood is `probably…` (its comment
  says what is unconfirmed), one not understood is `unknown_<offset>`, and one
  the port never reads is not declared. Flag words have their bits named in
  `flags.ts`, the activity states in `states.ts` and the tasks in
  `script/task.ts` (2026-10-16).
- Settings: MegaMUD's schema (every section and key, its type and its default
  from `0x447f40`) is `src/shared/megamud/schema.ts`, generated into fields by
  `scripts/gen-megamud-fields.mjs` (`SettingsFields.ts`). A character's
  settings are the `megamud:` block of its `profile.yaml`, put on the session
  by `character.ts` (`0x449aa0`).
- `script/scheduler.ts`: `0x40bab0`, run after each received chunk, and the
  steps it asks in `script/`, `health/`, `combat/`, `items/` and `move/`.
- `script/send.ts`: `0x42d9f0` (straight to the socket) and the pending list
  (`0x48ab60`, `0x48ad60`). The host's write is `SessionManager.megaWrite`.
- `input/` (`ParseData`, `0x479630`, and its dispatcher) and the line
  handlers it dispatches to, in `room/`, `player/`, `players/`, `party/`,
  `talk/`, `messages/`, `stats/` and `combat/`. Where our tracker already
  reads the same fact the same way the engine is told what it read
  (`MegaEngine.located`, `buffs`, `afflictions`); where MegaMUD reads it
  differently, MegaMUD's reading is ported.
- Data: MegaMUD's records (monsters, items, spells, messages, players) built
  from the realm's own data and tables (`fromWorld.ts`), never from its `.md`
  files.

## Walking

MegaMUD walks paths: recorded `.mp` files, each step the room it is taken
from (its signature, `0x8130`), its flags and what is typed. The port walks
them the same way (`script/path.ts`, `move/`): the room checks, the resync,
doors and keys, running back, roaming, the destinations queued and the loop
taken up again. Two things are the host's (`SessionHost`):

- `route(from, to)` in place of MegaMUD's search over its path files
  (`0x43fd90`): our world graph plans the way and hands it over as a path,
  with the rooms' signatures.
- `readPath(name)` in place of reading a path file (`0x482fc0`); without it,
  the paths known (`Session.paths`, MegaMUD's `0x7f20`) are looked in. Our
  loops are made paths this way.

## Running it

Every character is run by the port (`src/main/session/MegaEngine.ts`). A
character that had a `megamud.ini` beside its profile had it taken into its
`profile.yaml` as `megamud:` once (`Migration.theMegaMudSettingsMovedIn`).

- **The old automation is gone** (2026-10-14): every module, the rule engine
  and the old `@` answers. The login, the display, the map and the planners
  stay.
- **Settings** are the profile's `megamud:` block (`megamud/character.ts`, `0x449aa0`), with
  `[AbilMon]`, `[Schedule]` and `[Rules]` read by their own loaders. The
  app's per-player remote grants are turned into MegaMUD's remote bits until
  Players.md is read. A combat spell's cast limit of 0 is no limit (MegaMUD's
  is none): the port is of MegaMUD's decisions, not of its values. The BBS
  set-up is the realm's own (below, `megamud/bbs.ts`, `0x41bcf0`). The
  account `{userid}` and `{pswd}` expand to is the character's own login.
  A few settings MegaMUD reads from two names into one place (the AFK keys
  of `[MegaMud]` and `[Talk]`, `PartyRank` of `[Party]` and `[Other]`) are
  one setting kept under both (`TWINS`, 2026-10-14).
- **Data** is built from our own stores, never read from MegaMUD's `.md`
  files (`megamud/fromWorld.ts`, 2026-10-13). The realm's facts come from its
  converted data (realm format 49 added the class's and spell's magery type,
  the class's weapon type and a monster's `ExpMulti`). Checked against
  Skinny's own files on the same realm, class by class and spell by spell:
  - a class's chart is `100 + ExpTable` and its magic `MageryType << 8 |
MageryLVL`; a race's experience is its `ExpTable`;
  - a spell's magic is a fixed table of the realm's `Magery` and `MageryLVL`,
    its target bits one of `Targets`, `2` its `Dur`, and `4` the abilities
    Damage, DrainLife, Damage(-MR) and EvilInCombat;
  - a monster's experience is `EXP × ExpMulti`;
  - an item's type is `ItemType`, its location `Worn` (13 filed as 4), its
    weight `Encum`, Cannot be taken `!Gettable`, loyal the `LoyalItem`
    ability, its shop the first the realm stocks it in, and its price that
    shop's list price.

  The player's choices come from the realm's tables: `monsters.yaml`,
  `items.yaml` (MegaMUD's item details) and `messages.yaml`, all three
  also put on a running engine when edited. An edit to a monster or item
  row first takes the last table off the records (`RecordLayer`), so a
  switch turned off, a spell cleared or a row removed goes back to the
  record's own value, not the last row's. Over the realm's tables go the
  options file's and then the character's own rows, field by field:
  `combat.monsters` and `loot.itemDetails` (the Item Details list beside
  Auto-Looting). A character's own MegaMUD
  folder (`profiles/<id>/Default`) is taken into those tables once, where
  the realm has none, and renamed `Default.imported`. Without realm data
  MegaMUD learns monsters and items as it meets them and knows no spells.

- **Learned data** follows MegaMUD's rule and lands in our own stores.
  MegaMUD marks the databases it changed in play (`0xe24c` players, `0xe254`
  monsters, `0xe258` items) and writes the marked ones on the way out
  (`0x43bfa0`). The engine hands its changes over a second after a mark and
  when the session ends (`megamud/saved.ts`): a monster's stance to the
  realm lore (`RealmLore.learnStance`), what it learned of an item and the
  room signatures to `megamud-learned.json` (`MegaLearned`), and nothing of
  players, which our tracker already keeps in `PlayerBook`. Each engine
  starts from its own copy of the realm's data with all of these laid over
  it, players unseen in `Other.DelPlayers` days left out as MegaMUD drops
  them.
- **Text in**: every chunk the socket gives, after our own reading, so the
  engine can learn the room our tracker placed. **Commands out**: straight
  to the socket, observed as automation's are, a macro's `~` a half-second
  pause. What the player types is shown to it (`0x465d90`).
- **Clocks**: `secondTick` every second, `quietTick` every quarter.
- **A character's MegaMUD settings** are its `profile.yaml`'s `megamud:`,
  in MegaMUD's sections and keys where they differ from MegaMUD's defaults,
  read through MegaMUD's loader rules (`settingsFromStored`); having them is
  what runs the character on the engine. A `megamud.ini` beside the file is
  taken in once at launch and renamed `megamud.ini.imported`. A character
  with none is offered settings started from its old automation
  (`megamudFromConfig`) where MegaMUD has the same setting, saved only when
  the player saves.
- **The BBS set-up** MegaMUD reads from `BBS.INI` (`0x41bcf0`: the menu
  prompt, log-off and relog commands, speech and broadcast prefixes, the
  BBS's talk lines, its limits) is the realm's own `bbs:` in `server.yaml`,
  edited under the realm's settings, MegaMUD's defaults for any key it does
  not state; the runic coin's name is its `coins: runic`. No MegaMUD file is
  read for it, and it is applied again when the settings are saved.
- **Redial** is MegaMUD's for a character the engine runs, and our
  auto-reconnect (`Reconnect`) stands down for it, so the two never both
  dial. The engine redials after a drop in play (`Comms.RedialCarrier`), a
  BBS shutdown, a full game, a stuck log-on and a dial that failed
  (`Comms.RedialConnect`, `0x4b71d0`, up to `Comms.RedialMax`), each after
  its pause, through the host's dial so the log and capture turn over. The
  wait shows on the tab rail as ours does, and Disconnect calls it off.
- **Blessings** are kept up from our tracker's buff list (`MegaEngine.buffs`),
  since a realm's Messages.md names few: a buff going up stamps its slot as
  cast, one going down makes it due. The tracker settles an ending it cannot
  read with a stat sheet, and under the engine that sheet is the engine's own
  wish for one (`0xe29c`, `wantStat`), sent out of a fight at most once per
  `tuning.spells.sheetAskMs`. A spell the realm's spell table says lasts is
  given Spells.md's lasting bit (`2`) when the database lacks it, so it is
  cast as a blessing (necropotence).
- **The buttons**: the loop card's play is `@loop`'s start of a loop (or Go
  with none named), its stop is Go/Stop (`0x803`), the step back `0x869`,
  and a route asked for is the Go To dialog to its last room.
- **The toolbar's toggles** are MegaMUD's (`shared/megamud/toggles.ts`):
  All Off, Auto-Combat, -Pre-Attack, -Nuke, -Heal, -Bless, -Light, -Get,
  -Cash, -Sneak, -Hide, -Search, Prefer Melee and AFK, each pressing its
  window command (`0x462d20`, `megamud/move/buttons.ts`) with the side
  effects MegaMUD's has. They stand where the old automation's switches
  would on the Toolbar card, every one of them pinned or unpinned by the
  card's `...` as its other buttons are (`toolbar.pinned` ships those
  MegaMUD's own toolbar shows, all but Prefer Melee; the character's
  `[Toolbar]` no longer decides, 2026-10-14), and are drawn from the
  automation snapshot, pushed
  whenever they change — a press, a mode's defaults, a remote. They are the
  session's: a settings save keeps them as they stand. They are drawn as
  MegaMUD's window draws them (`0x460d50`): with All Off on, every other one
  reads off and is greyed, and so is the transport. The snapshot also says
  whether the engine is walking or looping, and the transport, the Navigation
  card and the palette's stop read that in place of the walker's and loop
  runner's progress, which stand idle while the engine walks.
- **The walk and the loop on the cards** are the engine's
  (`MegaEngine.progress`): the path walked and the step reached, the room each
  step leaves from and the leg's end as the route or loop it was made from
  said them, the loop's stops and the one being walked to, and its laps
  (`0xdb44`). They go out as the walker's and loop runner's `WalkProgress` and
  `LoopProgress` would, whenever they move on, so the Navigation and Loops
  cards, the map's route line and the Combat Stats lap all follow the engine.
  A run started by `@loop` or by MegaMUD taking the loop up again counts as a
  run; a route walked in its place ends it.
- **Its questions** (MegaMUD's message boxes: a path step to relearn, the
  key, gold or level a destination needs) are answered _no_ where asked, as
  MegaMUD cannot be kept waiting here, and put to the player in a dialog; a
  _yes_ is kept for that question and the player's action that asked it
  (Go To, a loop's start) is run again, where MegaMUD asks once more and is
  told yes (`SessionManager.megaAsk`).
- **Its alerts** (`0x4c0640`) are said in the console where MegaMUD would
  play the sound `[Alerts]` names for one: with sound on, a sound named, and
  with `AlertWhenAfk` only while AFK.
- **Paths**: our loops and routes are made MegaMUD paths. A stop's own
  commands (`LoopStop.commands`, typed in the Loop Builder, 2026-10-23:
  `touch hammer` where the frost giant is summoned) are path steps that do
  not move, before the leg out of the stop, as a MegaMUD path writes them;
  the room is looked at after each, so what one brings is fought first. A
  loop edited since its path was made is made again when it is next
  started. A stop behind a room script that works only while an item lies
  in its room (`roomitem`, 2026-11-17: the Flame Pit, through the portal the
  Greater Glabrezu drops at 2/8602) is ours as a side trip: the lap's path
  leaves it out and passes the gate's room, and where it leaves that room
  with the item there, the trip's stops and the stop it comes back to are
  put as MegaMUD's own detours, the loop's own given way. The last arrival
  takes the loop up again (`resumeLoop`), from its first step, and the walk
  is put on the step out of the stop it stands in (`MegaEngine.takeTrip`,
  `backFromTrip`, `world/sideTrips.ts`). An exported loop leaves its side
  trips out. A stop marked a stash point (`LoopStop.stash`, 2026-11-18) puts
  MegaMUD's `StashPoint` flag on the first step out of it, a side trip's
  included, so `takeStep` stashes there before it goes on. A room's
  signature is learned whenever the engine and our tracker stand in it
  together, else worked out from the realm data (`worldSignature`); a room
  whose exits the realm data cannot say how the game lists is given the
  relearn mark (`0x80`), which the first walk through fills in. MegaMUD heads
  for destinations only from rooms in its room list (`0x43cb90`): the rooms
  learned and every path's ends are put in it.
- **The settings screen** (2026-10-14): Settings → Character, whose rows
  after Character and Login are MegaMUD's tabs in its order (`0x49eea0`),
  each control where `MegaRes.dll`'s template puts it and bound to the
  setting the tab's procedure reads and writes
  (`src/shared/megamud/settingsTabs.ts`, generated by
  `~/tools/port/settings_tabs.py`), saved as it is changed. Health, Spells
  and Combat switch between their four profiles, with Copy From...
  (`0x49fd10`). For a character with none, a press switches it to this
  engine. What a tab fills and answers itself is drawn by
  `MegaMudEditors.tsx`: the events and ability monitors (`0x435f80`, template
  406), the statline builder (`0x4a5f00`, `0x4a6920`), the alerts (each on or off,
  as it is said rather than played), the Spells and Combat resets, and the
  Combat tab's weapon and shield pickers (`0x42afc0`), these last and the
  rooms from the running engine (`MegaEngine.choices`). Auto-roam's page
  (its directions, doors and special rooms) is not drawn, as not wanted; its
  row holds only ours. Not drawn, so that a
  setting has one place: the Toolbar tab (the toolbar's `...` pins its
  items), the BBS tab (its list and account are the realm's
  page and the Character row's login; MudOp access, `sys goto` and the
  redials are on the Character row, where our own reconnect stands down for
  the engine), and the controls of MegaMUD's own window the engine never
  reads (the data directory, the screen and its colours, the confirmations,
  the talk log, the back-scroll, the command splitter, the sound files) or that are kept elsewhere (the
  runic coin's name, the realm's; Auto-connect, the Character row's).
- **Where it is**: the engine's ways are planned from the room our tracker
  places the character in. When it cannot place it, the engine asks the
  realm (its locate command, `rm` or `sys status`, straight to the socket:
  the command queue stands down with the old automation) on entering the
  game, and whenever the engine wants a way. That walk is put aside while
  the realm answers, and taken up again once the reply places the room.
  After five seconds with no answer, or on a realm with no locate command,
  the engine is answered "no way" and does what MegaMUD does: it picks up
  its place on the path or loop, or reports itself lost. The window's own
  locate (before a route or loop it starts) goes the same way.
- **The connection**: `connected` and `connectionClosed` (`0x42c910`'s end)
  from the socket; the engine's hang-up closes it, and its redial (task 2)
  dials the realm again.

## Kept, outside the loop

These are user-started actions that hand control to the loop as a path does:
auto-hunt, the quest runner, item errands, wards and auto-keys. The world
graph plans every route and loop the engine walks, behind `route` and
`readPath` (`MegaEngineHost.plan`, `loopRooms`). The login automator also
stays.

They answer to the file's own `automation.enabled`, and to MegaMUD's All
Off. Each
one's way of moving the character is the engine's for a character it runs:

- **Auto-hunt** (2026-10-14): its walk to the lair is the engine's Go To,
  walked alone (`MegaEngine.walkTo` with `alone`: a loop stopped earlier is
  let go, where the dialog's walk would take it up again at its end and never
  arrive), and its loop, filed nowhere, the engine's loop by name
  (`SessionManager.megaLoops`). The engine's walk ending is told to it as the
  walker's is (`megaWalkEnded`); the lap it measures is the engine's.
- **Wards and auto-keys** (2026-10-14): their commands go on MegaMUD's
  pending list (`MegaEngine.queue`, `0x48ab60`), which its scheduler sends
  when it may and which holds its walk (`0x409170`'s pending check). A ward
  for the room ahead is asked for before each step of the engine's path, by
  a hook of ours in `walkPath` (`SessionHost.beforeStep`): what it queues
  holds the step until it is sent. The wards switch is on the Health row.
- **The realm's doors on the engine's paths** (2026-10-16): a path we make
  carries a locked exit's key as MegaMUD's recorded paths do,
  `sw[use <key> sw]`, for the door code (`0x408870`) to send when it is
  carried; that code picks or bashes only what the realm says a skill opens
  (`SessionHost.forcible`, `forcibleBy`), and stops at a lock nothing it has
  opens. A walk or a loop leg the planner refuses for a key or an item the
  pack lacks has it fetched by the item errand, the walk or loop started
  again after (`MegaEngineHost.fetchFirst`, `Route.unlocks`), and anything
  an exit of the realm asks for is picked up off any floor while the pack
  lacks it (`opensAWay`, `movement.collectKeys`), auto-keys only saying what
  it cannot. Steps and arrivals are told apart by room number where our
  paths know it (`isRoom`, `isStepRoom`), not by signature alone. The
  planner's lever detours (`RouteStep.pull`, `WorldGraph.leverErrand`) are
  written into the path as commands at the lever, before the way back; the
  levers in an exit's own room are pulled, and a searchable hidden exit
  searched for, twice each while the exit is not showing, before the door
  code (`SessionHost.clearWay`); and a trap the realm states sets the step's
  `DisarmTrap`.
- **What was being walked** (2026-10-14): a loop that was running, or a
  route the player started, is kept per character (`MovementBook`,
  `movement.json`) and taken up again at the next first prompt in the game
  (`MegaEngineHost.enteredGame`), unless MegaMUD's own `On entry`
  (`StartTask`, `0x47b070`) started something or All Off is on. A stop in
  the game (a Stop, an arrival, a death) lets it go; one out of it (a
  Disconnect, a hang-up, a dropped line, all of which leave the game first,
  `0x42de00`) keeps it.
- **Item errands and the quest runner** (2026-10-14): their legs are the
  engine's Go To walked alone, their loops filed nowhere the engine's, and
  what they say or list goes on the pending list, told sent when MegaMUD's
  pending pump echoes it (`0x48ad60`) and taken back off it unsent. What
  they make the character pick up or fight is lent to the engine's own
  records and given back after (`MegaEngine.alsoTake`, `alsoFight`), kept
  through a table edited meanwhile. A purchase is ours
  (`SessionManager.megaBuy`), as MegaMUD buys only on a loop's start detour
  (`0x406f20`): walked to the counter, then a `buy` at a time until the pack
  holds the row's minimum, given up when one added nothing within
  `tuning.supplies.buyTimeoutMs`; MegaMUD reads the replies (`0x453a70`). A
  quest run holds the engine's lap by its Go/Stop and takes it up again by
  name at the release (its legs let the stopped loop go), and leaves
  restocking to MegaMUD's own detour.

**The flee** (`automation.safety.fleeGoto`, 2026-10-14) is ours inside the
loop, as MegaMUD has no toggle for it: on the toolbar beside MegaMUD's own,
and in the engine (`MegaEngine.useFlee`) below its health it starts
MegaMUD's run (`startRun`, `Combat.RunRooms`) to leave the fight, then sends
`sys goto <destination>` once combat is off, once until health is back above
the line. Only on a realm that answers `sys status`.

## Deleted at the swap

The modules being deleted, with what replaces each:

| Module                         | Replaced by                    |
| ------------------------------ | ------------------------------ |
| `AutoCombat`                   | MegaMUD's combat               |
| `Recovery`                     | MegaMUD's rest                 |
| `Regen`                        | MegaMUD's regen                |
| `AutoHeal`                     | MegaMUD's heal                 |
| `Cures`                        | MegaMUD's cures                |
| `Blessings`                    | MegaMUD's bless                |
| `Potions`                      | MegaMUD's health               |
| `AutoLoot`                     | MegaMUD's get                  |
| `AutoDrop`                     | MegaMUD's discard              |
| `AutoDeposit`                  | MegaMUD's deposit              |
| `Supplies`                     | MegaMUD's buy and sell         |
| `AutoSearch`                   | MegaMUD's search               |
| `AutoStealth`                  | MegaMUD's sneak and hide       |
| `AutoLight`                    | MegaMUD's AutoLight            |
| `Afk`                          | MegaMUD's AFK                  |
| `Remotes`                      | MegaMUD's `@` set only         |
| `Events`                       | MegaMUD's events               |
| `Routines`                     | MegaMUD's setup steps          |
| `MessageTriggers`              | MegaMUD's Messages.md handling |
| `GearRecovery`                 | MegaMUD's corpse recovery      |
| `HangUp`                       | MegaMUD's hang-up rules        |
| `CombatLease`                  | none                           |
| `castRound`                    | none                           |
| `AutoInvoke`                   | none                           |
| `RuleEngine`                   | none                           |
| `EquipmentManager` / gear sets | none                           |
| `RestAway`                     | none                           |
| `TrainErrand`                  | none                           |
| `StatScreen`                   | none                           |
| learned mob lore               | none                           |

The settings that belonged to the deleted modules went with them
(2026-10-22, `Migration.theOldAutomationFieldsWent`). A character with no
MegaMUD settings yet is offered them started from its old ones on Settings ->
MegaMUD (`megamudFromConfig`), wherever a key maps.

## What is MegaMUD's window and not the engine

Every function the engine calls is ported (2026-10-14), but for these,
whose work is MegaMUD's own window or tooling and is done by ours: the
dialling thread and the BBS logon (`0x45a6b0`, `0x45ad00`: the host and the
realm's login script), the talk window's log of a page (`0x460bb0`: our talk
panel), the toolbar's redraw (`0x460d50`: the toggles are published each
second), the path recorder (`0x488700`) and the Import Path dialog
(`0x4451e0`: our paths are the planner's), the party window's drawing
(`0x481d40`; its decisions, `0x4816b0`, are ported as `partyRefresh`), and
the terminal's reset (`0x418280`).

## Where we answer differently from MegaMUD

- **A command's answer is read only after its echo** (2026-10-14). MegaMUD's
  prompt handler (`0x47b070`) takes any two whole lines after a command, and
  in a fight any prompt, as its answer. A room redraw already on its way
  then answered a heal before the realm had read it: walking, the next step
  went out before the room the last one led to was seen (the double step,
  seen 2026-10-13: the cast's state `0x15` done, the step sent in `0x16`,
  and the heal's own "You cast …" line setting the state to 0 on the
  uncounted branch of `0x47c280`); fighting, the attack went out early and
  then again on each `*Combat Off*` the heal caused, two or three times in a
  tenth of a second (the forgotten dragon slayer, replayed from Skinny's
  capture). Each command sent in the game is now remembered until the realm
  echoes it (`send.ts`, `echoAwaited`); lines before the echo neither count
  toward `waitLines` nor make the prompt ready. A command not echoed within
  three seconds is let go, and the count runs as MegaMUD's.
- **An opening attack, with a weapon of its own** (asked for 2026-10-22).
  MegaMUD sends one attack command, `Combat.AttackCmd`, for the whole of a
  fight, and the realm repeats it every round. Two settings of ours on the
  Combat tab, per profile, change the first: `Combat.OpenCmd` is sent as
  the first attack at each monster, and `Combat.OpenWeapon` is wielded for
  it. When the round it opened ends, `AttackCmd` goes out with the normal
  weapon, as after a backstab (`combat/opening.ts`). Both blank, the fight is
  MegaMUD's. The keys are not in megamud.exe's loader, so they have no slot
  in the session struct, and an INI written for MegaMUD carries them unread.
  The Combat tab draws them as rows of ours among MegaMUD's
  (`shared/megamud/layout.ts`).
- **Ignore disease** (asked for 2026-10-28). MegaMUD's Other tab ignores
  poison, blindness and confusion but not disease. On Bowel and Archer's
  realm every disease our tracker read (`diseaseHeard`) had each telepath
  `@diseased` to the other (`0x40dfa0`, asked again at each rest, `0x4161d0`),
  though neither had a cure. `Other.IgnoreDisease`, ours, ticked, rests for no
  disease (`rest.ts`), casts no cure for its own and asks the party for none
  (`diseaseToCure`), and takes no Messages.md row's disease as a reason to rest
  on (`actOnNumber`); it still cures a member who asks. A row of ours in the
  Other tab's list, under Ignore confusion (`ADDED_LIST_ROWS`).
- **A member hit by something unseen is looked for** (asked for 2026-11-18).
  When a blow names a party member, `0x428e60` takes it off their HP and
  stops there. A blow at this character from something not in the room
  looks at the room. On 2026-11-18 fallen angels sneaked into the Ethereal
  Prison and beat Skinny for half a minute while Fatty rested beside him.
  Fatty never looked, so he never fought. Such a blow now looks at the room
  on the same terms as a blow at this character (`unseenAttacker` in
  `combat/blows.ts`). Whatever the room then shows is fought as usual.
- **A fumbled command of the engine's is sent again** (2026-12-04). When
  confusion makes the realm throw a command away unread (`You fumble in
confusion!`), megamud.exe leaves what it was waiting on to the silences:
  an equip it counted (`equipsPending`) is let go only by six quiet seconds
  (`listingTimedOut`, `0x40aae0`). A party in a fight is never that quiet,
  because a round lands every five seconds. Archer's post-rest `eq firestone`
  was fumbled among rakshasha guards, and his scheduler stopped at its equip
  check, casting nothing for the rest of the hunt while Skinny fought on.
  The session now puts the engine's own command back after the realm's
  fumble delay, as it does the queue's (`resendMegaFumble` in
  `SessionManager`, `MegaEngine.resend`). The resend goes out past `send`, so
  the first send's count still stands and the answer to the second settles
  it. A line the player wrote is never sent again. Nor is a command the
  engine has already sent again itself.
- **An unanswered equip is given up on, quiet or not** (2026-12-06). The
  resend above covers a fumble, but any equip the realm never answers would
  hold the scheduler the same way. The scheduler now notes when
  `equipsPending` last changed (`equipsSeen`, `equipsSeenSince`). If it has
  stood above nought for the six-second silence's time (LagWait + 6), it is
  set back to nought there, as `listingTimedOut` would have done in a quiet
  room, and the scheduler goes on.
- **What is fought is the relationship, never Not hostile** (asked for
  2026-11-29). MegaMUD counts a not-hostile enemy as one to fight only with
  the Combat tab's _Attack Non-Hostiles_ on (`0x472830`'s `alsoNeutral`).
  The forgotten dragon slayer, marked Enemy and Not hostile, stood beside
  Bowel unfought. Not hostile is the monster's own aggression, so it still
  lets this character rest beside one (`enemiesHere(s, 0)`), but every
  count of what to fight is now `foesHere` (`room/entities.ts`), which goes
  by the relationship alone. _Attack Non-Hostiles_ is kept in the settings
  and decides nothing. And a monster to avoid holds back room spells as a
  friend does (`allAttackable`, `0x4749d0`), until it has attacked.
- **An enemy is never Not hostile** (asked for 2026-12-08). Resting beside
  a not-hostile enemy still let one stand unfought: Fatty, at 90%, rested
  while the Angelic Demon he had made an enemy (the realm's rows mark it
  passive: avoid, Not hostile) beat Skinny, since only a blow at this
  character marks it as attacking. Making a monster an enemy now clears its
  Not hostile (`ruleOnto`, `saved.ts`), as a quest's enemies always have, so
  it is fought, ranked and kept from resting beside as any enemy is.

## Order of work

Done: the swap was made on 2026-10-14. The order it was done in:

1. **Settings.** The schema from the loader, INI read and write, import of a
   MegaMUD `.ini`, conversion of current profiles, and the settings screen as
   MegaMUD's tabs.
2. **Core.** `Session`, the sender and pending list, the scheduler with every
   step stubbed, the state machine (`0x4a9c00`, `0x4aa770`) and the 30-second
   tick (`0x40a9c0`).
3. **Inputs.** The line handlers the steps' fields depend on.
4. **Steps**, in the order that makes a character hunt: health, combat (heal,
   attack, run), path hand-off, get and cash, bless and cures, sneak and hide,
   party, then the rest.
5. **Swap.** Wire it into `SessionManager`, delete the old modules, and check
   it live on the demo server.

## Tooling

The decompiler lives outside the repository, in `~/tools`, so no part of
MegaMUD is kept in it:

- `~/tools/decomp <addr>…` decompiles the functions holding each address,
  through Ghidra 12.1.4, headless.
- `~/tools/mm-index.tsv` lists every function with its callers, callees and
  strings (the `Index.java` Ghidra script).
- The `Session` struct is applied in the Ghidra project
  (`ApplySession.java`, built from the loader by `port/inischema.py`). Name
  more fields in `~/tools/port/session-fields.txt` and re-run it as they are
  read.

## Notes: the round timer (read 2026-10-12, ported in `combat/timer.ts`)

- `0x49af50` castAllowed = !`0x49af70`. `0x49af70(s, secs)` is 1 (too soon) when the
  last cast stamp (`0x32308` seconds, or `0x32668` ticks when set) is under `secs + 5`
  seconds old; the tick path is used once `0x32668` is set.
- `0x49b080` stamps a cast: `0x32308 = now`, `0x32660 = 1`, `0x32668 = ticks`, clears
  `0x32670..0x32680`. `0x49ad90` clears the stamps.
- `0x49bb90` expires the stamps after 5000 ms, or at the next round boundary
  (`0x49bfd0`/`0x49b5d0`, 75-tick window via `0x49b890(s, 0x4b)`).
- `0x49bb00(s, kind)` = `0x49b9a0`: a round event (`0x32654` count, `0x32658` ticks,
  `0x3264c` kind); kind 3 → `0x49bb30` (miss streak, `0x32684`, `0x32688` after 3);
  kind 4 resets via `0x49ade0` + `0x49b080`. Events under 1500 ms apart are merged.
- Still to read: `0x49b220`, `0x49b5d0`, `0x49b610`, `0x49bfd0`, `0x49bf20`, `0x49bf70`,
  `0x49be90`, `0x49ade0`.

### The status bar's round timer (read 2026-10-31, `roundTimer` in `combat/timer.ts`)

- `0x4a9ff0` owner-draws the status bar part: background colour 15, text colour 8,
  `DEFAULT_GUI_FONT`, bold (weight 700) while `0x49af00` says a spell waits.
- `0x49af00(s)`: lapses the stamps (`0x49bb90`); trusted (`0x49b870`), true while
  `0x32670` (spell lock) or `0x32660` (cast stamped); untrusted, `0x49af70(s, 0)`.
- `0x49b8f0(s, *ms)`: 0 unless `0x32648` (synced); else `*ms = anchor - (tick % 5000)`,
  plus 5000 when not over 0: the time to the next round, 1–5000.
- The figure (`Display.HideRoundTimerStatus` `0x8c14` hides it), 20 px from the left:
  `?` (`0x540490`) unsynced; else `0x49b950` → `0x49ae20`: over 2000 ms
  `%d.0` of the seconds rounded up (at most 5), else `%d.%d` of the tenths (at most 20).
- The bar (`Display.HideRoundTimerBar` `0x8c18` hides it): the rest of the part less 4 px
  each side, filled colour 5 and outlined with a pen of colour 16; ten slots across it
  (the width / 10, the remainder a pixel each to the first slots), `(ms + 499) / 1000`
  of them (at most 10, so 5 at most) filled from the left and framed in black, a gap of
  a pixel between them (none under 2 px slots; 1–2 px with the figure hidden).
- `0x4aa670`, the slots' colour: unsynced, colour 5; synced under 80 confidence
  (`0x32650 < 0x50`), `0x80e0` (orange); else `0xc06000` (blue) while `0x49af00`,
  `0x8000` (green) otherwise.
- Ours (`MegaEngine.round`, `RoundTimer.tsx`): the engine says the tone and time left
  when the tone or the anchor changes (looked at on its quarter-second quiet tick), and
  the status rail runs a bar down smoothly between, rather than a block a second.
