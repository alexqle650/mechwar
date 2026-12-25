# AGENTS.md

Instructions for AI coding agents (and humans) working on this repo.

## Project

Mech Wars: Crate Clash is a browser game in one self-contained file, `index.html` (WebGL2, no build step, no dependencies).
This repo is **public**, and `main` is deployed to GitHub Pages at https://alexqle650.github.io/mechwar/.
Everything committed here, and everything in `index.html`, can be read by anyone.

## Secrets: hard rules

1. **Never commit secrets.** That includes API keys, tokens, passwords, private keys, OAuth client secrets, webhook URLs with tokens in them, and `.env` files.
2. **Never put a secret in `index.html` or any file the site serves.** A static page is public: anyone can view its source. A key belongs on a server, never in client code.
3. **If a feature needs a key** (leaderboards, AI calls, analytics), stop and ask the user. The answer is a small backend or serverless function that keeps the key, which the game calls instead.
4. **Before every commit**, review the staged diff (`git diff --cached`) for anything that looks like a credential. Do not commit files you have not read.
5. **Never bypass the safeguards**: no `git commit --no-verify`, no bypassing GitHub push protection, and no removing patterns from `.gitignore` or `.githooks/` to make a commit go through.
6. **If a secret was committed or pushed**, deleting it in a new commit is not enough, because it stays in git history. Tell the user right away so the key gets **revoked and rotated** at its provider first, then clean the history.

## Safeguards in this repo

- `.gitignore` excludes common secret files (`.env*`, `*.key`, `*.pem`, `secrets.*`, `credentials*.json`, `config.local.*`).
- `.githooks/pre-commit` blocks commits whose staged changes look like API keys or tokens. Turn it on once per clone:

  ```sh
  git config core.hooksPath .githooks
  ```

- GitHub push protection blocks known secret formats on pushes to this public repo.

These are backstops. They catch common key formats, not everything, so rule 4 still applies.

## Working on the game

- Keep the game a single self-contained `index.html` unless the user asks otherwise.
- Saves use `localStorage` key `mechwars-v2`. Don't change the save format without telling the user, since it can wipe or break existing progress.
- Run `node --check` on the extracted `<script>` contents after edits to catch syntax errors. There are two `<script>` blocks; check each one.
- Run the tests before pushing: `npm test` runs `tests/smoke.mjs` (multiplayer) and `tests/progress.mjs` (boss gates, save upgrades, phone layout, text fitting). Don't push if a check fails; if it looks like a timing flake, rerun it and fix the test to wait for the result rather than a fixed pause.
- Save upgrades that change stored part power must also keep `base` in step (an upgrade sets `power = base x (1 + 0.12 x plus)`), and must run only once (use a version flag like `areaV`, and set it in `newSave()` too).
- Prices and income (upgrade cost, scrap value, display pads, conveyor) use `priceK(p)` so part power can be rebalanced without changing the economy.
- Parts with `id > BAY_NEW` show a NEW badge in the Workshop; opening it moves `S.seenId` (optional save field) up to the newest part.
- Compare parts by `power`, not rarity: a far-area Common can beat a near-area Legendary. Part lists sort strongest first, "Equip best" picks by power, and scrap buttons ask for a second click and never scrap a part stronger than what's equipped in its slot.
- Saves are cleaned right after loading (bad parts fixed or dropped, numbers clamped). Keep new save fields safe to be missing or wrong.
- Anything permanent asks for a second click (rebirth, releasing a pet, scrapping an Epic+ or upgraded part, bulk scrap, loading a save code). Anything that replaces the whole save (New game, loading a code) first copies it to `mechwars-v2-backup`, which Codes & Save > Restore previous save brings back.
- Screen shake and full-screen flashes go through `calmMode()` (Settings > Motion, defaults on for reduce-motion devices). New shake or flash effects should respect it.
- Every keyboard action needs a phone equivalent (touch button or a tap on the HUD line that names it). Show touch wording when `isTouch` is true.
- Controllers go through `padTick()`: `PAD_KEYS` maps buttons to the same key codes, so a new key action can get a button there. Update the controller line in Settings (`#ctrlKeys`) to match, and give new on-screen prompts a `padMode` wording next to the `isTouch` one. On the world map and the crate choice the buttons are routed in `padTick()` instead of pressing keys.
- `note()` messages go through `keyWords()`, which turns "press B" / "(N)" into the touch or controller button (`KEYN`). Canvas prompts drawn with `text()` need their own `padMode` / `isTouch` wording. On phones, menu buttons drop their "(K)" key hints automatically.
- Layout: the game shrinks to fit short laptop windows (`100vh - 190px`), and sideways phones and tablets (coarse pointer, landscape, up to 900px tall) put the touch buttons beside the game. Check new UI at 390x844, 844x390, 1024x768 (touch) and 1366x657.
- Areas: `NZ` is 13 (area 13, Clockwork Citadel, added Dec 16 2026). A new area needs an entry in every per-area table: `AREA_PREFIX`, `AREA_KIDX`, `EN`, `ZONES` (optional `sky` tint), `ZONE_RSTART`, `BOSS_NAMES`, `MINI_NAMES`, `BOSS_ATK`/`BOSS_ATK_TXT` (and its attack in `bossSignature`), `AREA_SKIN`, `CREATURE` (and a `drawCreature` branch), `BOSS_MECH`, the two armour colour tables (`TH`) and the area pieces in `kit()`, `groundClutter`, `WEATHER`, `MUS_KEYS` and `SONGS`. Pets: `PETS` has 12 kinds (perks handled in `petApply`, `petTick`, `hurtPlayer` and enemy movement via `SLUG_K`); `drawPet` needs a model for each `k`. Clamp rarity maths with `Math.min(NR, ...)`.
- Bots are drawn in `drawCreature` (one branch per zone; zone 1 uses `rig`). Bosses are `rig` mechs plus `bossExtras(bt, e, zone, ...)`, whose heights follow `RIG_TY` (the rig's body height) so pieces sit right on any legs. Check new models close up with a fixed camera rather than the boss camera.
- Settings > Mech look > Matching look (`S.matchLook`, optional save field) makes `mechLook()` show every part in the area returned by `matchArea()` (most parts; ties go to the torso's area). It only changes `Zn` (looks), never stats.
- Admin Huss Mech (`S.adm.blue`, `blueMech()`): a bright blue mech (`paint` in `rig`) that runs 6x as fast, with the "huss huss huss" meme look (`hussLook`: sweatband, basketball, sweat, breath) and panting sound (`hussSnd`). Fast movement is applied in small steps so walls still stop it.
- Controls are taught a few at a time: the strip under the game (`.keys span[data-k]`) shows `CTL_BASIC` at first; `teach(id)` queues a one-time popup (`CTL_TEACH`, `#teachPop`) and `S.ctl` remembers what was shown (older saves with progress get every key marked). `teachTick` decides when each control matters. Settings > Show all controls sets `S.allCtl`. A new key action needs a `data-k` span and a `CTL_TEACH` entry.
- Endgame (after area 12, `ENDGAME_AT`, kept at 12 when area 13 came so nobody lost it): two portals at the bottom left of the base (`PORT_RUSH`, `PORT_OD`, E to use). Boss Rush (`RUSH`) runs all `NZ` boss arenas in order with no health regen; best time `S.rushBest` (the old 12-boss best moved once to `S.rushBest12`, flag `rushV`), split times `S.rushSplits` (optional, saved from your best run) shown after each boss. Endless Overdrive (`OD`) runs stronger waves in arena 12 (`ODZ`, with area-12 bots and parts) (the Storm Tyrant is held back with `bosses[12].at = Infinity` and restored after); every 5th wave gives an Overdrive part (`odPart()`: a Secret area-12 part with `od:1`, 1.6x power). Best wave `S.odBest`.
- Each area has two special bots (`SP_ZONE` and `SP_ZONE2`, `setSp`, `spTick`; hidden ones set `e.hid` and are skipped by `targets()` and `hurtEnemy`). Elites have 3 newer kinds (`ELITE_NEW`: Giant, Phantom, Champion, +2 rarity loot) and a glowing outline. The Vampire elite (in `ELITE_MODS`, +1 rarity) heals 8% of its health each time it hits you (in `hurtPlayer`). Every boss has a phase-2 attack (`BOSS_P2`, `bossP2`, `bossP2Tick`) announced by a red flash, an alarm and the `P2WARN` banner.
- World events: meteor, golden bot (drops a scrap bag in `BAGS`), scrap cache, Crate Rain, Bot Convoy and Supply Drone (`startDrone`, `e.drone`, drawn by `drawDrone`, harmless, skipped by the Bestiary; `S.dronesDown`; about 1 in 8 is a Golden Drone, `e.gold`, with 3 parts two rarities up), all shown on the minimap. Missions: 20 kinds (the newest, `upg`, counts part upgrades); `MISSION_MIX` favours some per area; `mission(t, n, key)` counts each key (rarity, area) once.
- Bestiary (Index): `bestiaryAdd` counts every defeated bot (`z<zone>`), special bot (`s:<kind>`), elite (`e:<mod>`), mini-boss (`m<zone>`) and boss (`b<zone>`) in `S.bk` (optional save field; bosses already beaten are filled in for older saves). `bestiaryKeys()` lists every entry, so a new bot kind, elite or area must appear there.
- Daily Spin (`#spinBtn`, `ovSpin`, `SPIN` slices with weights): one free spin a day, remembered in `S.spinDay` (optional save field). `S.spinStreak` (optional, 0-7) counts days in a row (`spinStreakNow`, `spinMul`: +10% scrap/XP per day, bonus part at 7). Admin Giant mech (`S.adm.giant`) makes `mS()` 2.2x bigger: looks and camera only, collisions stay the same.
- Difficulty (Settings, `S.diff` 0/1/2, `diff()`): scales enemy health in `makeEnemy`, damage in `hurtPlayer` (not PvP) and kill scrap. Mech name `S.mechName` (cleaned by `cleanMechName`, shown in the Workshop and as a tag at base). Pets can have a name too (`p.nm`, optional, same cleaning; `petName`, `petNameTag`). Pets aren't sent to friends; if that changes, clean the name on receive.
- Trophy shelf at base (`TROPHY(i)`, `drawTrophies`, `trophyHUD`): one statue per boss beaten (`S.zBeat`), best time from `S.bossBest`, plus a Boss Rush cup (`TROPHY(0)`) and an Overdrive cup (`TROPHY(NZ+1)`, wave 10); `trophyWon(i)` says which are won.
- Daily bounty (`bountyKind`, `bountyCheck`): a special bot kind picked from the date among the areas reached; beating one pays once a day (`S.bountyDay`, `S.bounties`, both optional). Shown at the start of a visit and in the Index stats line.
- The first time you get close to a special bot kind you haven't beaten (`S.bk`), `spTick` names it with its `SP_TIP` once per session (`SP_MET`); elites do the same in `updateEnemies` (`ELITE_TIP`, `ELITE_MET`). Settings > Bot tips (`S.noBotTips`, optional) turns both off.
- Special bots get a coloured orb and ground ring (`SP_COL`) and show on the minimap unless hidden (`e.hid`). The Index shows a stats line (`#statLine`: `S.playT`, kills, bosses, missions `S.misDone`, endgame bests). `S.hardBoss` (optional) is set when a boss spawned on Hard (`e.hard`) is beaten on Hard. Achievement names must stay unique (a test checks).
- Music: areas 1-8 use the original pattern in `musicTick`; the title/menus, areas 9-12 and every boss use `SONGS` / `bossSong(z)` through `songTick`.
- Admin Inferno Rail (`S.adm.rail`, `railOn()`, `RAIL`, `railTick`, `fireRail`, `railKO`, `drawRail`): replaces normal firing while on. Hold fire to charge (`RAIL.CH` = 1.1 s, HUD bar above the pulse bar), let go when full: a beam to the cursor (or 620 ahead) goes through walls and knocks out every enemy in its line, bosses and the Scrap King included (through `killEnemy`, so loot and wins count), and a fire column (`RAIL.cols`, 2.6 s, radius 75) knocks out anything that enters it and eats enemy shots. Letting go early fizzles. Never hits players in PvP. Replaced the earlier Void Nova orb (an old `S.adm.nova` does nothing).
- Admin tools (Settings) stay hidden until the admin cheat code is typed into Codes & Save. Only its hash is stored (`ADMIN.key`, `hash32('adm:' + CODE)` on the upper-cased code). Never write the code itself in any file of this public repo, tests included; tests use a stand-in code.
- A daily backup (`autoBackup`, `mechwars-v2-auto` = {at, s}) is kept the first time you play each day once the mech is built; Codes & Save > Restore daily backup brings it back (asks twice, keeps the current save as `-backup`). Particles, floaters, coins and lava puddles have hard caps so big fights stay smooth.
- Only the newest open tab saves (`STALE_TAB`), and `save()` does nothing once `SAVE_OFF` is set before a reload. Keep both checks when changing how saving works.
- Quick boss retry: `wreckMech` remembers the arena you were wrecked in (`WRECK`, 60 s); if you then die there (or in any arena), the death screen shows "Try <boss> again" (`#retryBtn`, `RETRY_ARENA`, `retryBoss`), which rebuilds the mech on the spot and teleports you to that arena's entrance with full health. Not during Boss Rush, Overdrive or the Scrap King.
- Crash screen (`#ovCrash`, `crash(err)`): a window `error` shows "Your mech blew a fuse!" with the error, Reload, Copy my save code (`packSave()`) and Try to keep playing. Resource errors and bare "Script error." are ignored.
- Change controls (Settings > Controls > Change controls, `#ctlBox`): `ACTS` lists every action as `[id, name, usual key, pad button]`. `S.keyBind` / `S.padBind` (optional) store only changed ones; `applyBinds()` rebuilds `KEYIN` (pressed key -> usual key) and `PAD_KEYS`, and `keyLog()` turns a pressed key into its usual key before the rest of the game sees it, so game code keeps checking the usual codes. A new key action needs an `ACTS` entry (and its id in `ACT_IDS`). Pad buttons 6, 7 and 9 (fire, aim, menu) can't be rebound.
- Photo mode (P while multiplayer is off; logical key `KeyO`): `PHOTO` freezes the game, A/D/W/S or the right stick move the camera, Space/Enter saves a PNG (`SNAP`, shown in `#photoView` with a download link), `S.photos` counts them. Filters (`PHOTO_FX`, `S.photoFx`, Q or the Filter button; X on a controller) show live as a CSS filter on `#cv` and are baked into the PNG by `photoBake()`, which also adds a name stamp (mech name, game title, date; `S.photoStamp === false` turns it off, R or the button; Y on a controller). `photoFxApply()` clears the CSS filter when photo mode closes. Photo buttons shrink on screens under 560px.
- Colour-blind help (Settings > Shapes too, `S.cb`): danger circles get a white X (`dangerMark`), crates show rarity pips, and the minimap uses an X for enemies and a diamond for special bots. New danger effects should call `dangerMark`.
- Part sets (`PSETS`: Jungle a2 heals on kills, Frost a4 slows, Magma a6 burns, Clockwork a13 fires faster): 3+ equipped parts from that area turn it on (`ST.asets`), listed in the Workshop; `S.setsUsed` (optional) remembers which were worn.
- Saved builds (`#buildSlots`, `renderBuilds`, `useBuild`): 3 slots in `S.builds` (optional, `{n, eq}`), plus `S.buildSaves` / `S.buildSwaps` counts.
- Pet moves (`PET_MOVES`, indexed by pet kind like `PETS`; `petMove(p)` from `petTick`): every pet does a small move on its cooldown. Bubble shield uses `PET_BUBBLE` in `hurtPlayer`.
- Story: `COMIC` / `drawComic` (4 canvas panels in `#ovComic`) shows on a new game and from Settings > Watch the story (`S.storySeen`, `S.storyDone`). Each boss says its `BOSS_TAUNT[zone]` in the boss intro. After all `NZ` bosses a gold portal (`PORT_KING`, `kingOpen()`) starts the Mega Scrap King showdown (`KING`, `spawnKing`, `kingDown`, attacks cycle `KING_ATKS`) in arena 1 with the Scrapyard boss held back; beating him sets `S.kingBeat` and gives the 'Golden King' skin (`story:1`, can't be bought). Tests close the comic right after Play.

- Winter Fest (`festOn()`: Dec 15 to Jan 6 by the player's date, or admin Winter Fest: Always on, `S.adm.fest`): a gift tree at base (`GIFT_TREE`, solid, `drawFest`, `festHUD`, E/Open via `tryGift` in `tryBuy`) gives one present a day (`S.giftDay` uses `spinToday()`; a part one rarity up from your best area plus scrap; `S.gifts`), snow falls round you at base (`festTick`), and half of the golden bots become Gift Bots (`e.gift`, red, a present floating over them) that drop a wrapped present (`BAGS` entry with `gift:1`, 2 parts; `S.giftBots`). 3 presents unlock the 'Candy Cane' skin (`fest:1`, can't be bought). During the fest the player's mech wears a floppy red hat (`holidayHat`, after `rig` in the player draw; not with the Huss Mech) unless Settings > Holiday hat is off (`S.noHat`, optional; the button only shows during the fest). Snow and New Year fireworks (`newYearOn()`: Dec 31 and Jan 1, or the admin fest switch) use their own list `FEST_FX` (`festFxTick`, `drawFestFx`), not `parts`, because `parts` have gravity and `dull` ones draw near the ground; fireworks go off 380-720 ahead of the camera at about 120-180 high so they stay on screen, and Jan 1 shows a Happy New Year note once a session. A minimap square and a once-a-visit note show when today's present is waiting. All save fields are optional. Tests run on any date, so new HUD text near the tree must stay on a 390px screen.

## The claude.ai copy

- The game is also published as a claude.ai artifact (https://claude.ai/artifact/6vzgfmVDZFEHRTfxCu4g8r). After pushing a change to `index.html`, publish the same file there.
- Other chats sometimes edit that artifact directly. Before publishing, check its version: if it changed since the last publish from this repo, read it, bring any new code into `index.html` first, and only then publish, so their work isn't overwritten.

## Multiplayer

- Multiplayer is **switched off for now** at the user's request: `MP_OFF` hides the Multiplayer button, the P key and its mentions. The code stays; adding `?mp=1` to the address turns it on (tests/smoke.mjs loads the page that way). Remove `MP_OFF` when the user wants it back.
- Online play uses PeerJS (loaded on demand from unpkg, with jsDelivr as a fallback) and the free PeerJS cloud signaling server. It needs no keys; keep it that way.
- Never add a TURN server username/password or any other credential to `index.html`. If a relay is needed, it must hand out short-lived credentials from a server.
- Everything received from the other player is untrusted: run it through the `clean*` functions, and show it with canvas text or `textContent`, never `innerHTML`.
- The friend's base is drawn `DX` to the side (host: east, guest: west). Positions inside the base area (`y > -24`) are shifted by `NET.side*DX` when received; zone positions are used as they are.
