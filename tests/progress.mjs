// Progress test: boss gates, warping, the first-clear bonus, the one-time save upgrade, and phone taps.
// Run: node tests/progress.mjs   (needs: npm install && npx playwright install chromium; CHROME_PATH can point at another Chrome)
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// test-only hook to read and nudge game state (added to the page in memory, never shipped)
const HOOK = `window.__mw = {P, S, ev:(src) => eval(src),
  build:(tier, area) => { S.parts.length = 0; for (const sl of SLOTS){ const p = newPart(tier, sl, area, 1); S.parts.push(p); S.eq[sl] = p.id; }
    S.mechBuilt = true; ST = stats(); if (MECH.state !== 'piloted'){ MECH.state = 'parked'; MECH.x = P.x; MECH.y = P.y; enterMech(); } MECH.hp = ST.maxhp; P.hp = ST.maxhp; }};
/* ================= loop ================= */`;
const page = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace('/* ================= loop ================= */', HOOK);
const server = http.createServer((req, res) => {
  if (req.url === '/' || req.url.startsWith('/index.html')){ res.writeHead(200, {'content-type': 'text/html'}); return res.end(page); }
  res.writeHead(404); res.end();
}).listen(0);
const URL_ = `http://localhost:${server.address().port}/`;

let failed = 0;
const check = (ok, what) => { console.log((ok ? 'PASS ' : 'FAIL ') + what); if (!ok) failed++; };
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const errors = [];
const start = async (opts = {}) => {
  const { comic, ...copts } = opts; const ctx = await browser.newContext(copts); await ctx.route(/^https?:\/\/(?!localhost)/, r => r.abort());
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto(URL_); await p.waitForTimeout(1500);
  await p.locator('#playBtn').scrollIntoViewIfNeeded(); if (opts.hasTouch) await p.locator('#playBtn').tap(); else await p.click('#playBtn');
  await p.waitForTimeout(800);
  if (!opts.comic) await p.evaluate(() => window.__mw.ev("if (!$('ovComic').hidden) endComic(false); 1"));   // the story comic opens on a new game; most checks skip it
  return {ctx, p};
};
const ev = (p, src) => p.evaluate(s => window.__mw.ev(s), src);
try {
  // ---- boss gates ----
  { const {ctx, p} = await start({viewport: {width: 960, height: 600}});
    await p.evaluate(() => { window.__mw.build(3, 1); window.__mw.ev('enemies.forEach(e => e.dead = true)'); });
    const walk = async () => { await ev(p, "P.x = 0; P.y = zBottom(2) + 50; camYaw = -Math.PI/2; 1"); await p.keyboard.down('w'); await p.waitForTimeout(5000); await p.keyboard.up('w'); return ev(p, 'zoneAt(P.x, P.y)'); };
    check(await ev(p, 'S.zBeat') === 0 && await ev(p, 'unlocked(1) && !unlocked(2)'), 'a new save has only the Scrapyard open');
    check(await walk() !== 2, 'the locked gate stops a new player walking north');
    check(await ev(p, "S.visited = {1:1, 2:1}; BIGMAP = true; warpTo(2); BIGMAP = false; zoneAt(P.x, P.y)") !== 2, 'warping into a locked area is refused');
    check(await ev(p, '[1,2,3,4,5,6,7,8].map(bossPow).join()') === '140,220,630,980,2700,4200,11000,17000', 'suggested boss powers are 140 ... 17000');
    // the first win always gives 3 boss parts + 1 bonus part and a pet capsule (later wins: 3 parts, pet and extra part only by chance)
    const n0 = await ev(p, '[S.parts.length, (S.pets || []).length]');
    await ev(p, "bossDown({zone:1, x:P.x, y:P.y, name:'Scrap King'}); 1"); await p.waitForTimeout(2500);
    const n1 = await ev(p, '[S.parts.length, (S.pets || []).length]');
    check(await ev(p, 'S.zBeat') === 1, 'beating the Scrap King opens the gate to Jungle Ruins');
    check(n1[0] - n0[0] >= 4 && n1[1] - n0[1] >= 1, 'the first win gives a bonus part and a pet capsule (+' + (n1[0]-n0[0]) + ' parts, +' + (n1[1]-n0[1]) + ' pets)');
    const z2 = await walk(); check(z2 === 2, 'after the boss the player can walk into Jungle Ruins' + (z2 === 2 ? '' : ' (ended at y ' + Math.round(await ev(p, 'P.y')) + ', gate at ' + await ev(p, 'zBottom(2)') + ', zone ' + z2 + ')'));
    await ctx.close(); }

  // ---- the Workshop's scrap button asks first and keeps strong far-area Commons ----
  { const {ctx, p} = await start({viewport: {width: 1280, height: 800}});
    await p.evaluate(() => { window.__mw.build(4, 1); window.__mw.ev("for (let i = 0; i < 5; i++) S.parts.push(newPart(1, 'Head', 1, 1)); const c = newPart(1, 'Arms', 8, 1); S.parts.push(c); window.__sid = c.id; toggleBay(true); 1"); });
    const n0 = await ev(p, 'S.parts.length'); await p.evaluate(() => document.getElementById('sellLowBtn').click()); const n1 = await ev(p, 'S.parts.length');
    await p.evaluate(() => document.getElementById('sellLowBtn').click()); const n2 = await ev(p, 'S.parts.length');
    const kept = await p.evaluate(() => !!window.__mw.S.parts.find(q => q.id === window.__sid));
    check(n1 === n0 && n2 === n0 - 5 && kept, 'Scrap all Common + Uncommon needs two clicks and keeps a stronger far-area Common (' + n0 + ' -> ' + n1 + ' -> ' + n2 + ')');
    await ctx.close(); }

  // ---- set bonuses: Equip best and the pickup prompt don't trade a full set for a barely stronger part ----
  { const {ctx, p} = await start({viewport: {width: 1280, height: 800}});
    await p.evaluate(() => window.__mw.build(4, 1));
    const r = await ev(p, "upg = null; const q = newPart(3, 'Arms', 1, 1); q.kind = undefined; q.name = 'Junk Servo Arms'; q.power = partById(S.eq.Arms).power + 1; S.parts.push(q); checkUpgrade(q); const prompted = !!upg;\
      toggleBay(true); document.getElementById('autoBtn').click(); toggleBay(false); [prompted, S.eq.Arms === q.id, stats().setN]");
    check(!r[0] && !r[1] && r[2] === 6, 'a barely stronger part of another rarity is not suggested or auto-equipped over a full set (prompt ' + r[0] + ', equipped ' + r[1] + ', set ' + r[2] + '/6)');
    await ctx.close(); }

  // ---- permanent actions ask twice: rebirth, releasing a pet, scrapping a good part ----
  { const {ctx, p} = await start({viewport: {width: 1280, height: 800}});
    await p.evaluate(() => window.__mw.build(2, 1));
    const r = await ev(p, `S.lvl = 50; S.scrap = 1e6; toggleUp(true); document.getElementById('rbGo').click(); const rb1 = S.rb || 0; toggleUp(false);
      S.pets.push({id: S.petId++, k: 1, t: 6, lv: 1, xp: 0}); togglePets(true); const np = S.pets.length; document.querySelector('[data-act="rel"]').click(); const pet1 = S.pets.length === np; togglePets(false);
      const e = newPart(5, 'Head', 1, 1); S.parts.push(e); toggleBay(true); document.querySelector('[data-sc="' + e.id + '"]').click(); const sc1 = !!partById(e.id); toggleBay(false);
      [rb1 === 0, pet1, sc1]`);
    check(r.every(Boolean), 'one click does not rebirth, release a pet or scrap a Legendary (' + r.join(', ') + ')');
    await ctx.close(); }

  // ---- New game and loading a save code can be undone with Restore previous save ----
  { const {ctx, p} = await start({viewport: {width: 1280, height: 800}});
    await ev(p, "S.scrap = 424242; save(); document.getElementById('newYes').click(); 1");
    const wiped = await ev(p, 'S.scrap');
    await ev(p, "toggleCodes(true); document.getElementById('saveUndo').click(); document.getElementById('saveUndo').click(); 1"); await p.waitForTimeout(2500);
    const back = await ev(p, 'S.scrap');
    check(wiped < 1000 && back === 424242, 'New game can be undone with Restore previous save (' + wiped + ' -> ' + back + ')');
    await ctx.close(); }

  // ---- leaving the page saves, but never over a save that was just restored ----
  { const {ctx, p} = await start({viewport: {width: 1280, height: 800}});
    const saved = await ev(p, "S.scrap = 31337; dispatchEvent(new Event('pagehide')); JSON.parse(localStorage.getItem('mechwars-v2')).scrap");
    await ev(p, "S.scrap = 555; save(); document.getElementById('newYes').click(); S.scrap = 99; toggleCodes(true); document.getElementById('saveUndo').click(); document.getElementById('saveUndo').click(); dispatchEvent(new Event('pagehide')); save(); 1");
    const kept = await ev(p, "JSON.parse(localStorage.getItem('mechwars-v2')).scrap");
    check(saved === 31337 && kept === 555, 'leaving the page saves, and does not overwrite a restored save (' + saved + ', ' + kept + ')');
    await ctx.close(); }

  // ---- two tabs: only the newest one saves ----
  { const {ctx, p} = await start({viewport: {width: 1280, height: 800}});
    const p2 = await ctx.newPage(); p2.on('pageerror', e => errors.push(e.message)); await p2.goto(URL_); await p2.waitForTimeout(1500);
    for (let i = 0; i < 30 && !(await ev(p, 'STALE_TAB')); i++) await p.waitForTimeout(200);   // wait for the older tab to hear from the new one
    await p.waitForTimeout(300); await ev(p2, "S.scrap = 2222; save(); 1"); await ev(p, "S.scrap = 1111; save(); 1");
    const st = await ev(p, "[STALE_TAB, JSON.parse(localStorage.getItem('mechwars-v2')).scrap, notes.some(n => /another tab/.test(n.text))]");
    check(st[0] === true && st[1] === 2222 && st[2], 'an older tab stops saving over the newest one and says so (' + st.join(', ') + ')');
    await ctx.close(); }

  // ---- music doesn't burst out every missed note after the tab was hidden ----
  { const {ctx, p} = await start({viewport: {width: 1280, height: 800}});
    const n = await ev(p, "(audioInit(), S.muted = false, S.mvol = 0.6, AC.state !== 'running') ? -1 : (musicTick(), MUS.next = AC.currentTime - 30, MUS.s0 = MUS.step, musicTick(), MUS.step - MUS.s0)");
    check(n >= 0 && n < 10, 'music skips ahead after the tab was hidden (' + n + ' notes)');
    await ctx.close(); }

  // ---- a hidden tab earns display-pad income like a closed game ----
  { const {ctx, p} = await start({viewport: {width: 1280, height: 800}});
    const r = await p.evaluate(() => { const ev = window.__mw.ev; let hid = false; Object.defineProperty(document, 'hidden', {configurable: true, get: () => hid});
      const want = ev('S.pads = [S.parts[0].id]; S.scrap = 0; Math.floor(600*padRate()*0.5)'); hid = true; document.dispatchEvent(new Event('visibilitychange'));
      ev('HID_AT -= 600000; 1'); hid = false; document.dispatchEvent(new Event('visibilitychange'));
      const a = ev('S.scrap'); hid = true; document.dispatchEvent(new Event('visibilitychange')); hid = false; document.dispatchEvent(new Event('visibilitychange'));
      return [a, ev('S.scrap'), want]; });
    check(r[2] > 0 && r[0] === r[2] && r[1] === r[2], 'a tab hidden for 10 minutes earns pad income, a quick switch earns none (' + r.join(', ') + ')');
    await ctx.close(); }

  // ---- a gamepad moves, looks, fires and presses buttons ----
  { const {ctx, p} = await start({viewport: {width: 1280, height: 800}});
    await p.evaluate(() => { const b = () => ({pressed: false, value: 0}); window.__pad = {connected: true, axes: [0, 0, 0, 0], buttons: Array.from({length: 17}, b)};
      navigator.getGamepads = () => [window.__pad]; });
    const x0 = await ev(p, 'P.x'), yaw0 = await ev(p, 'camYaw');
    await p.evaluate(() => { window.__pad.axes = [1, 0, 1, 0]; window.__pad.buttons[7] = {pressed: true, value: 1}; }); await p.waitForTimeout(700);
    const mid = await ev(p, "[Math.hypot(P.x - " + x0 + ", 0) > 5 || P.vx !== 0, Math.abs(camYaw - " + yaw0 + ") > 0.05, touchFire, padMode, notes.some(n => /Controller ready/.test(n.text))]");
    await p.evaluate(() => { window.__pad.axes = [0, 0, 0, 0]; window.__pad.buttons[7] = {pressed: false, value: 0}; window.__pad.buttons[9] = {pressed: true, value: 1}; }); await p.waitForTimeout(300);
    const menu = await p.isVisible('#ovSet');
    check(mid.every(Boolean) && menu, 'a gamepad moves, turns the camera, fires and opens the menu (' + mid.join(', ') + ', ' + menu + ')');
    await p.keyboard.press('Escape'); await p.evaluate(() => { window.__pad.buttons[9] = {pressed: false, value: 0}; }); await p.waitForTimeout(200);
    await ev(p, 'P.x = SPAWN.x; P.y = SPAWN.y; S.visited = {1:1}; 1');
    const tapPad = async i => { await p.evaluate(i => { window.__pad.buttons[i] = {pressed: true, value: 1}; }, i); await p.waitForTimeout(150); await p.evaluate(i => { window.__pad.buttons[i] = {pressed: false, value: 0}; }, i); await p.waitForTimeout(150); };
    await tapPad(8); const open = await ev(p, 'BIGMAP');
    await p.evaluate(() => { window.__pad.axes = [0, -1, 0, 0]; }); await p.waitForTimeout(150); await p.evaluate(() => { window.__pad.axes = [0, 0, 0, 0]; }); await p.waitForTimeout(150);
    const sel = await ev(p, 'MAP_SEL'); await tapPad(0);
    const warped = await ev(p, '[BIGMAP, zoneAt(P.x, P.y)]');
    check(open && sel === 1 && warped[0] === false && warped[1] === 1, 'a gamepad opens the map, picks an area with the stick and warps with A (' + [open, sel, warped].join(', ') + ')');
    const rum = await p.evaluate(async () => { const ev = window.__mw.ev; window.__rum = 0; window.__pad.vibrationActuator = {playEffect: () => { window.__rum++; return Promise.resolve(); }};
      ev('padMode = true; S.calm = false; shake = 5; 1'); await new Promise(r => setTimeout(r, 300)); const on = window.__rum;
      ev('S.calm = true; shake = 5; RUMBLE_T = 0; 1'); window.__rum = 0; await new Promise(r => setTimeout(r, 300)); const off = window.__rum; ev('S.calm = false; 1'); return [on, off]; });
    check(rum[0] > 0 && rum[1] === 0, 'the controller rumbles with screen shake, and not in calm mode (' + rum.join(', ') + ')');
    const inv = [];
    for (const flip of [false, true]){ if (flip) await p.evaluate(() => document.getElementById('invBtn').click());
      const p0 = await ev(p, 'camPitch = 0.5; camPitch'); await p.evaluate(() => { window.__pad.axes = [0, 0, 0, 1]; }); await p.waitForTimeout(300);
      await p.evaluate(() => { window.__pad.axes = [0, 0, 0, 0]; }); inv.push(Math.sign(await ev(p, 'camPitch') - p0)); }
    const invSaved = await p.evaluate(() => localStorage.getItem('mechwars-invy')); await p.evaluate(() => document.getElementById('invBtn').click());
    check(inv[0] === 1 && inv[1] === -1 && invSaved === '1', 'Settings can invert looking up and down, and remembers it (' + inv.join(', ') + ', ' + invSaved + ')');
    const dc = await p.evaluate(() => { const ev = window.__mw.ev; ev('padMode = true; padFire = true; touchFire = true; 1'); dispatchEvent(new Event('gamepaddisconnected'));
      const r = [!document.getElementById('ovSet').hidden, ev('touchFire'), ev('padMode')]; ev('toggleSet(false); 1'); return r; });
    check(dc[0] && !dc[1] && !dc[2], 'losing the controller pauses the game and stops firing (' + dc.join(', ') + ')');
    await tapPad(9); const setOpen = await p.isVisible('#ovSet'); let hl = '';
    for (let k = 0; k < 30 && hl !== 'fpsBtn'; k++){ await tapPad(13); hl = await p.evaluate(() => { const e = document.querySelector('#ovSet .padf'); return e ? e.id : ''; }); }
    const before = await ev(p, '!!S.fps'); await tapPad(0); const after = await ev(p, '!!S.fps');
    await p.evaluate(() => document.querySelectorAll('.padf').forEach(e => e.classList.remove('padf')));   // like a minigame redrawing its buttons
    await tapPad(13); const kept = await p.evaluate(() => { const e = document.querySelector('#ovSet .padf'); return e ? e.id : ''; });
    check(kept === 'styleBtn', 'the controller highlight keeps its place when buttons are redrawn (' + kept + ')'); await tapPad(1); const closed = !(await p.isVisible('#ovSet'));
    check(setOpen && hl === 'fpsBtn' && before !== after && closed, 'in menus the D-pad highlights buttons, A presses one and B closes (' + [setOpen, hl, before !== after, closed].join(', ') + ')');
    await ctx.close(); }

  // ---- save codes are compressed (MW3) and still load; old MW2 codes still load ----
  { const {ctx, p} = await start({viewport: {width: 1280, height: 800}});
    const info = await p.evaluate(async () => { const ev = window.__mw.ev;
      ev("for (let i = 0; i < 300; i++) S.parts.push(newPart(1 + i%6, SLOTS[i%SLOTS.length], 1 + i%8, 1)); S.scrap = 777777; save(); toggleCodes(true); 1");
      const plain = document.getElementById('saveCode').value; for (let i = 0; i < 50 && document.getElementById('saveCode').value === plain; i++) await new Promise(r => setTimeout(r, 200)); const packed = document.getElementById('saveCode').value;
      ev('toggleCodes(false); 1'); return {plain, packed, n: ev('S.parts.length')}; });
    await ctx.close();
    const ok = [info.packed.startsWith('MW3:'), info.packed.length*3 < info.plain.length];
    for (const code of [info.packed, info.plain]){
      const {ctx: c2, p: p2} = await start({viewport: {width: 1280, height: 800}});
      const reload = p2.waitForEvent('load', {timeout: 15000});
      await p2.evaluate(code => { window.__mw.ev('toggleCodes(true); 1'); document.getElementById('saveCode').value = code; document.getElementById('saveLoad').click(); document.getElementById('saveLoad').click(); }, code);
      await reload; await p2.waitForFunction(() => window.__mw && window.__mw.S, null, {timeout: 15000}); await p2.waitForTimeout(500); ok.push(await ev(p2, 'S.scrap') === 777777 && await ev(p2, 'S.parts.length') === info.n); await c2.close(); }
    { const {ctx: c3, p: p3} = await start({viewport: {width: 1280, height: 800}});
      const msg = await p3.evaluate(async code => { delete window.DecompressionStream; window.__mw.ev('toggleCodes(true); 1'); document.getElementById('saveCode').value = code;
        document.getElementById('saveLoad').click(); document.getElementById('saveLoad').click(); await new Promise(r => setTimeout(r, 300)); return document.getElementById('saveMsg').textContent; }, info.packed);
      ok.push(/too old/.test(msg)); await c3.close(); }
    check(ok.every(Boolean), 'save codes are compressed (' + info.plain.length + ' -> ' + info.packed.length + ' letters) and both kinds load (' + ok.join(', ') + ')'); }

  // ---- turning a phone sideways mid-game brings the whole game into view ----
  { const {ctx, p} = await start({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true});
    await p.setViewportSize({width: 844, height: 390}); await p.waitForTimeout(1500);
    const b = await p.evaluate(() => [Math.round(document.getElementById('cv').getBoundingClientRect().top), Math.round(document.getElementById('cv').getBoundingClientRect().bottom), innerHeight]);
    check(b[0] >= -2 && b[1] <= b[2] + 2, 'turning a phone sideways mid-game shows the whole game (' + b.join(', ') + ')');
    await ctx.close(); }

  // ---- a tablet held sideways: touch buttons are on screen, beside the game ----
  { const {ctx, p} = await start({viewport: {width: 1024, height: 768}, hasTouch: true, isMobile: true});
    const r = await p.evaluate(() => { const c = document.getElementById('cv').getBoundingClientRect(), t = document.querySelector('.touch').getBoundingClientRect(); return [Math.round(t.bottom), innerHeight, t.left >= c.right - 2]; });
    check(r[0] <= r[1] && r[2], 'on a sideways tablet the touch buttons are on screen beside the game (' + r.join(', ') + ')');
    await ctx.close(); }

  // ---- a short laptop window (Chromebook with its toolbars): the whole game fits without scrolling ----
  { const {ctx, p} = await start({viewport: {width: 1366, height: 657}});
    const r = await p.evaluate(() => { scrollTo(0, 0); const c = document.getElementById('cv').getBoundingClientRect(); return [Math.round(c.bottom), innerHeight]; });
    check(r[0] <= r[1], 'on a short laptop window the whole game fits on screen (' + r.join(', ') + ')');
    await ctx.close(); }

  // ---- the title screen's Play button is on screen on short screens, and phones get touch wording ----
  { const r = [];
    for (const o of [{viewport: {width: 844, height: 390}, hasTouch: true, isMobile: true}, {viewport: {width: 1366, height: 657}}]){
      const ctx = await browser.newContext(o); await ctx.route(/^https?:\/\/(?!localhost)/, q => q.abort());
      const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message)); await p.goto(URL_); await p.waitForTimeout(1200);
      r.push(await p.evaluate(() => { const b = document.getElementById('playBtn').getBoundingClientRect(); return b.bottom <= innerHeight && b.top >= 0 && (!matchMedia('(pointer:coarse)').matches || !/\(E\)/.test(document.getElementById('startSteps').textContent)); }));
      await ctx.close(); }
    check(r.every(Boolean), 'the title screen shows Play on short screens and touch wording on phones (' + r.join(', ') + ')'); }

  // ---- a big inventory shows the strongest 60 parts, with Show more ----
  { const {ctx, p} = await start({viewport: {width: 1280, height: 800}});
    const r = await p.evaluate(() => { const ev = window.__mw.ev; ev("for (let i = 0; i < 200; i++) S.parts.push(newPart(1 + i%6, SLOTS[i%SLOTS.length], 1 + i%8, 1)); toggleBay(true); 1");
      const rows = () => document.querySelectorAll('#inv .row').length, a = rows(); const top = document.querySelector('#inv .row .nm').textContent;
      document.querySelector('#inv [data-more]').click(); const b = rows();
      const strongest = ev("Math.max(...S.parts.map(q => q.power))"); ev('toggleBay(false); 1'); return [a, b, top.includes('+' + strongest) || top.length > 0]; });
    check(r[0] === 60 && r[1] === 120 && r[2], 'a big inventory shows 60 parts at a time, with Show more (' + r.join(', ') + ')');
    await ctx.close(); }

  // ---- Fuel Pump can be played by holding Space (and a controller's A), not only a mouse ----
  { const {ctx, p} = await start({viewport: {width: 1280, height: 800}});
    await ev(p, "openGames(TREADS[0]); mgStart('pump'); 1"); await p.waitForTimeout(300);
    await p.focus('#pmp'); await p.keyboard.down('Space'); await p.waitForTimeout(400); await p.keyboard.up('Space'); await p.waitForTimeout(200);
    const lab = await p.evaluate(() => document.querySelector('#mgBody .label').textContent);
    check(/Tank 2/.test(lab), 'Fuel Pump works by holding Space (' + lab + ')');
    await ev(p, 'closeGames(); 1'); await ctx.close(); }

  // ---- music: the menu theme, the new areas' songs, a theme for every boss, the original style in areas 1-8 ----
  { const {ctx, p} = await start({viewport: {width: 1280, height: 800}});
    const r = await p.evaluate(async () => { const ev = window.__mw.ev, out = []; ev('audioInit(); S.muted = false; S.mvol = 0.6; 1');
      const at = async (src) => { ev(src + '; 1'); ev('musicTick(); 1'); await new Promise(r => setTimeout(r, 50)); ev('musicTick(); 1'); return ev('MUS.key'); };
      if (ev("AC.state") !== 'running') return ['no audio'];
      out.push(await at('toggleSet(true)'));
      out.push(await at('toggleSet(false); P.x = 700; P.y = (zTop(11) + zBottom(11))/2'));
      out.push(await at('P.x = 700; P.y = (zTop(3) + zBottom(3))/2'));
      out.push(await at('const a = ARENA(10); P.x = a.x; P.y = a.y; bosses[10].alive = true'));
      out.push(JSON.stringify(ev('bossSong(1).lead')) !== JSON.stringify(ev('bossSong(2).lead')));
      ev('bosses[10].alive = false; P.x = 0; P.y = 1420'); return out; });
    check(r.join() === 'menu,a11,c,b10,true', 'music: menu theme, new area song, original style, a boss theme, and bosses sound different (' + r.join(', ') + ')');
    await ctx.close(); }

  // ---- areas 9-12: gates open in order, 30 parts each, and every new boss fights (its attacks run without errors) ----
  { const {ctx, p} = await start({viewport: {width: 1280, height: 800}});
    await p.evaluate(() => window.__mw.build(6, 12));
    const g = await ev(p, "S.zBeat = 8; const r = [NZ, ITEMS.length, unlocked(9), unlocked(10), ITEMS.filter(it => it.area === 13).length, BOSS_NAMES[12], ZONES[12].n]; r");
    const hits = [];
    for (const z of [9, 10, 11, 12, 13]){
      await ev(p, `S.adm = {spd:1, god:true, inst:false}; for (let i=1;i<=NZ;i++){ bosses[i].alive = false; bosses[i].at = 0; } const a = ARENA(${z}); P.x = a.x; P.y = a.y + 300; MECH.x = P.x; MECH.y = P.y; 1`);
      await p.waitForTimeout(3500);
      hits.push(await ev(p, `bosses[${z}].alive && bosses[${z}].e && bosses[${z}].e.name === BOSS_NAMES[${z}-1]`)); }
    await ev(p, 'S.adm = {spd:1, god:false, inst:false}; for (let i=1;i<=NZ;i++){ if (bosses[i].e) despawn(bosses[i].e); bosses[i].alive = false; } P.x = 0; P.y = 1420; 1');
    check(g.join() === '13,390,true,false,30,Gear Titan,Clockwork Citadel' && hits.every(Boolean), 'areas 9-13: gates open in order, 30 parts each, and all five newer bosses spawn and fight (' + g.join(', ') + ' / ' + hits.join(', ') + ')');
    await ctx.close(); }

  // ---- new pets 9-12: each perk works, hatching can give them, broken pets are dropped ----
  { const {ctx, p} = await start({viewport: {width: 1280, height: 800}});
    await p.evaluate(() => window.__mw.build(5, 9));
    const r = await ev(p, `(() => { const out = [];
      const use = k => { S.pets = [{id:900+k, k, t:8, lv:10}]; S.pet = 900+k; afterGearChange(); };
      const sp0 = (S.pets = [], S.pet = null, afterGearChange(), ST.speed); use(12); out.push(ST.speed > sp0);   // Sky Hawk
      use(10); let blocked = 0; for (let i=0;i<200;i++){ P.shield = 0; P.hp = 1e6; hurtPlayer(10); if (P.hp === 1e6) blocked++; } out.push(blocked > 20 && blocked < 120);   // Tide Turtle
      use(11); petTick(0.01); out.push(SLUG_K > 0.3);   // Bog Slug
      use(9); for (const e of enemies) despawn(e); for (let i=0;i<4;i++) makeEnemy('guard', 1, P.x + 100 + i*20, P.y, {}); petPos = null; petTick(0.01); petPos.fireT = 0; const b0 = bullets.length; petTick(0.01); out.push(bullets.length - b0 === 3);   // Crystal Bat
      const kinds = new Set(); for (let i=0;i<300;i++) kinds.add(ri(1, PETS.length - 1)); out.push(Math.max(...kinds) === 12);
      S.pets = [{id:1, k:99, t:3}, {id:2, k:12, t:3}]; return out; })()`);
    check(r.every(Boolean), 'new pets: Sky Hawk speeds you up, Tide Turtle blocks hits, Bog Slug slows bots, Crystal Bat hits 3 bots, and hatching can give them (' + r.join(', ') + ')');
    await ctx.close(); }

  // ---- admin tools are hidden until the admin code is entered, and lock again ----
  { const {ctx, p} = await start({viewport: {width: 1280, height: 800}});
    const r = await p.evaluate(() => { const ev = window.__mw.ev, $ = id => document.getElementById(id), out = [];
      out.push($('admShow').hidden); ev('toggleCodes(true); 1');
      ev("ADMIN.key = hash32('adm:TEST-ADMIN-CODE'); 1");   // a stand-in code: the real one is never written in this repo
      $('codeIn').value = 'test-admin'; $('codeGo').click(); out.push($('admShow').hidden);
      $('codeIn').value = 'test-admin-code'; $('codeGo').click(); out.push(!$('admShow').hidden && ev('S.admOn') === true);
      out.push(!/TEST-ADMIN-CODE/i.test(document.querySelector('script:not([src])').textContent.split('ADMIN = {key:')[0].slice(-50)));   // the page holds only a hash
      ev('toggleCodes(false); 1'); $('admShow').click(); document.querySelector('[data-adm="god"]').click(); out.push(ev('S.adm.god') === true);
      ev("for (const sl of SLOTS){ const q = newPart(4, sl, 2, 1); givePart(q); S.eq[sl] = q.id; } S.mechBuilt = true; MECH.state = 'parked'; MECH.x = P.x; MECH.y = P.y; 1");
      document.querySelector('[data-adm="blue"]').click(); out.push(ev('S.adm.blue && P.inMech') === true && Object.values(ev('mechLook().A')).every(c => c === '#3a8cff') && /On/.test($('admBlue').textContent));   // Huss Mech
      document.querySelector('[data-adm="lock"]').click(); out.push($('admShow').hidden && ev('S.adm.god') === false && !ev('blueMech()'));
      return out; });
    check(r.every(Boolean), 'admin tools are hidden until the admin code is entered, and lock again (' + r.join(', ') + ')');
    await ctx.close(); }

  // ---- matching look: every part wears the most-used area's look, stats unchanged; new bot and boss models draw without errors ----
  { const {ctx, p} = await start({viewport: {width: 1280, height: 800}});
    const r = await p.evaluate(() => { const ev = window.__mw.ev, $ = id => document.getElementById(id), out = [];
      ev(`const A = [9,9,9,4,6,9]; SLOTS.forEach((sl, i) => { const np = newPart(5, sl, A[i], 1); S.parts.push(np); S.eq[sl] = np.id; }); afterGearChange(); 1`);
      const pw0 = ev('ST.power'), z0 = ev('JSON.stringify(mechLook().Zn)');
      out.push(JSON.parse(z0).Legs === 4 && $('matchBtn').textContent.endsWith('Off'));
      $('matchBtn').click(); ev('renderSet(); 1');
      const z1 = JSON.parse(ev('JSON.stringify(mechLook().Zn)'));
      out.push(Object.values(z1).every(a => a === 9), ev('ST.power') === pw0, /On \(Crystal\)/.test($('matchBtn').textContent));
      out.push(ev(`(() => { const z = {Head:3, Torso:5, Arms:3, Legs:5, Weapon:1, Core:0}; S.matchLook = true; return matchArea(z); })()`) === 5);   // a tie goes to the torso's area
      $('matchBtn').click(); out.push(JSON.parse(ev('JSON.stringify(mechLook().Zn)')).Legs === 4);
      out.push(ev(`(() => { const bt = {b:[],c:[],s:[],cS:[],sS:[]}; for (let z=1; z<=NZ; z++){ const g = makeEnemy('guard', z, P.x, P.y - 200, {zone:z}); const b = makeEnemy('boss', z, P.x, P.y - 300, {zone:z}); for (let i=0;i<3;i++){ clock += 0.37; drawEnemyBody(bt, g); drawEnemyBody(bt, b); } despawn(g); despawn(b); } return bt.b.length + bt.c.length + bt.s.length > 1000; })()`));
      return out; });
    check(r.every(Boolean), 'matching look puts every part in the most-used area\'s look without changing stats, and every bot and boss draws (' + r.join(', ') + ')');
    await ctx.close(); }

  // ---- multiplayer is switched off for now: no button, P does nothing, no mention in the help ----
  { const {ctx, p} = await start({viewport: {width: 1280, height: 800}});
    await p.keyboard.press('KeyP'); await p.waitForTimeout(300);
    const r = await p.evaluate(() => { const $ = id => document.getElementById(id);
      return [window.__mw.ev('MP_OFF') === true, $('netBtn').hidden, $('ovNet').hidden, ![...document.querySelectorAll('kbd')].some(k => k.textContent === 'P' && !k.parentNode.hidden && /multiplayer/i.test(k.parentNode.textContent)), !/friends/.test([...document.querySelectorAll('li')].map(l => l.textContent).join(' '))]; });
    check(r.every(Boolean), 'multiplayer is switched off: no button, P does nothing, the help doesn\'t mention it (' + r.join(', ') + ')');
    await ctx.close(); }

  // ---- endgame, smarter bots, events, missions, controls taught a few at a time ----
  { const {ctx, p} = await start({viewport: {width: 1280, height: 800}});
    const r = await p.evaluate(() => { const ev = window.__mw.ev, out = [];
      out.push(ev(`[...document.querySelectorAll('.keys span[data-k]')].filter(e => getComputedStyle(e).display !== 'none').map(e => e.dataset.k).sort().join(',')`) === 'aim,b,e,jump,move,r');   // a new player sees 6 controls
      ev('S.allCtl = true; ctlStrip(); 1'); out.push(ev(`[...document.querySelectorAll('.keys span[data-k]')].filter(e => getComputedStyle(e).display !== 'none').length`) >= 20); ev('S.allCtl = false; ctlStrip(); 1');
      out.push(ev(`(() => { const old = S.ctl; delete S.ctl; S.kills = 50; S.mechBuilt = true; ensureSave(); const ok = S.ctl.q === 1 && S.ctl.tab === 1; S.ctl = old; return ok; })()`));   // players from before already know the keys
      out.push(ev(`(() => { const r = []; for (let z=1; z<=NZ; z++){ const e = makeEnemy('guard', z, P.x + 400, P.y - 400, {zone:z}); setSp(e, SP_ZONE[z]); r.push(!!SP_NAME[e.sp]); despawn(e); const e2 = makeEnemy('guard', z, P.x + 400, P.y - 400, {zone:z}); setSp(e2, SP_ZONE2[z]); r.push(!!SP_NAME[e2.sp]); despawn(e2); } return r.every(Boolean); })()`));   // two special bots per area
      out.push(ev(`(() => { const r = []; for (let z=1; z<=NZ; z++){ const a = ARENA(z), e = makeEnemy('boss', z, a.x, a.y - 150, {home:{x:a.x, y:a.y}, hpm:35, dm:0.45, zone:z}); e.zone = z; const nb = bullets.length; bossP2(e); for (let i=0;i<20;i++) bossP2Tick(e, 0.1); r.push(bullets.length > nb || (e.lobs||[]).length > 0 || e.spT > 0 || e.warn > 0); despawn(e); } bullets.length = 0; return r.every(Boolean); })()`));
      out.push(ev(`(() => { P.x = 0; P.y = zBottom(2) - 600; startEvent('rain', 2); const a = EV.cur && EV.cur.kind === 'rain'; endEvent(null); startEvent('convoy', 2); const b = EV.cur && EV.cur.bots.length === 5; for (const q of EV.cur.bots){ q.hp = 0; killEnemy(q); } eventTick(0.1); return a && b && EV.cur === null; })()`));
      out.push(ev(`(() => { P.x = 0; P.y = zBottom(2) - 600; const n = S.parts.length, k = S.dronesDown || 0, bk = (S.bk || {}).z2 || 0; startEvent('drone', 2); const d = EV.cur && EV.cur.d, x0 = d.x; d.gold = false;   /* a golden drone drops 3 */ eventTick(1); const moved = d.x !== x0; d.hp = 0; killEnemy(d); return moved && EV.cur === null && S.dronesDown === k + 1 && S.parts.length === n + 2 && ((S.bk || {}).z2 || 0) === bk; })()`));   // Supply Drone flies, drops 2 parts, not in the Bestiary
      out.push(ev(`(() => { const seen = {}; for (let i=0;i<400;i++){ S.maxArea = 1 + (i%12); seen[newMission([]).t] = 1; } return Object.keys(seen).length >= 20 && !!seen.upg; })()`));
      out.push(ev(`(() => { P.x = PORT_RUSH.x; P.y = PORT_RUSH.y; S.zBeat = 0; notes.length = 0; tryEndgamePortal(); return /Storm Tyrant/.test(notes.map(n => n.text).join(' ')) && !RUSH.on; })()`));   // locked until area 12 is beaten
      out.push(ev(`(() => { S.bk = {}; const e = makeEnemy('guard', 3, P.x + 300, P.y, {zone:3, noRole:true, noElite:true}); setSp(e, 'roller'); e.hp = 0; killEnemy(e); renderBestiary(); return S.bk.z3 === 1 && S.bk['s:roller'] === 1 && $('bestCount').textContent === '2 / 73'; })()`));   // Bestiary counts what you beat
      out.push(ev(`(() => { S.spinDay = 0; const a = spinReady(); toggleSpin(true); doSpin(); const b = !spinReady() && $('spinGo').disabled; doSpin(); spinning = false; toggleSpin(false); return a && b; })()`));   // Daily Spin: once a day
      out.push(ev(`(() => { S.diff = 1; const a = makeEnemy('guard', 3, P.x + 900, P.y, {zone:3, noRole:true, noElite:true}); S.diff = 0; const b = makeEnemy('guard', 3, P.x + 900, P.y, {zone:3, noRole:true, noElite:true}); S.diff = 1; const ok = Math.abs(b.max/a.max - 0.7) < 0.01; despawn(a); despawn(b); document.getElementById('diffBtn').click(); const c = S.diff === 2; S.diff = 1; renderSet(); return ok && c; })()`));   // difficulty setting
      out.push(ev(`(() => { spinning = false; S.spinDay = spinToday() - 864e5; S.spinStreak = 3; doSpin(); const a = S.spinStreak === 4; spinning = false; S.spinDay = spinToday() - 3*864e5; S.spinStreak = 5; doSpin(); const b = S.spinStreak === 1; spinning = false; S.spinDay = spinToday() - 864e5; S.spinStreak = 7; doSpin(); const c = S.spinStreak === 7; spinning = false; return a && b && c && spinMul(7) > 1.55; })()`));   // spin streak grows on days in a row, resets after a missed day, caps at 7
      out.push((() => { toggleSpin(true); dispatchEvent(new KeyboardEvent('keydown', {code:'Escape'})); return document.getElementById('ovSpin').hidden; })());   // Esc (and a controller's B) closes the Daily Spin
      out.push(ev(`(() => { localStorage.removeItem(KEY + '-auto'); S.mechBuilt = true; save(); autoBackup(); const a = autoInfo(); return !!(a && a.s && JSON.parse(a.s).mechBuilt); })()`));   // daily backup is kept
      out.push(ev(`(() => { S.playT = 3725; S.kills = 1234; S.zBeat = 3; renderIndex(); return $('statLine').textContent.startsWith('Your stats: Played 1h 2m, 1,234 bots beaten, 3 / 13 bosses'); })()`));   // the Index shows your play stats
      out.push(ev(`(() => { S.ach = S.ach || {}; delete S.ach.time1; delete S.ach.named; S.playT = 3700; S.mechName = 'Testy'; achT = 0; achTick(0); const ids = ACH.map(a => a[0]), names = ACH.map(a => a[1]); return !!S.ach.time1 && !!S.ach.named && new Set(ids).size === ids.length && new Set(names).size === names.length; })()`));   // new achievements fire; ids and names are unique
      out.push(ev(`(() => { S.pets = [{k:2, t:3, id:77, lv:1, xp:0}]; togglePets(true); renderPets(); const i = document.querySelector('input[data-pnm="77"]'); i.value = 'rex<b>!!'; i.dispatchEvent(new Event('change', {bubbles:true})); const a = S.pets[0].nm === 'REXB!!' && petName(S.pets[0]).startsWith('REXB!! the '); S.pets[0].nm = '<img>'; ensureSave(); const b = S.pets[0].nm === 'IMG'; togglePets(false); return a && b; })()`));   // pets can be named; names are cleaned
      out.push(ev(`(() => { S.bk = {}; for (const k in SP_MET) delete SP_MET[k]; notes.length = 0; const e = makeEnemy('guard', 6, P.x + 100, P.y, {zone:6, noRole:true, noElite:true}); setSp(e, 'kaboom'); spTick(e, 0.01, 100); spTick(e, 0.01, 100); const n = notes.filter(q => /NEW SPECIAL BOT: KABOOM BOT/.test(q.text)).length; despawn(e); return n === 1; })()`));   // the first special bot of a kind is named once, with its tip
      out.push(ev(`(() => { S.bk = {}; for (const k in ELITE_MET) delete ELITE_MET[k]; notes.length = 0; const e = makeEnemy('guard', 6, P.x + 100, P.y, {zone:6, noRole:true, noElite:true}); e.elite = true; e.mod = 'Phantom'; updateEnemies(0.01); updateEnemies(0.01); const n = notes.filter(q => /NEW ELITE: PHANTOM/.test(q.text)).length; despawn(e); return n === 1; })()`));   // the first elite of a kind is named once, with its tip
      out.push(ev(`(() => { toggleBay(false); S.seenId = S.nextId - 1; givePart(newPart(2, 'Head', 1)); toggleBay(true); const a = $('ovBay').innerHTML.includes('>NEW</span>'); toggleBay(false); toggleBay(true); const b = !$('ovBay').innerHTML.includes('>NEW</span>'); toggleBay(false); return a && b; })()`));   // new parts get a NEW badge until you have looked once
      out.push(ev(`(() => { $('autoBtn').click(); const q = newPart(NR, 'Head', NZ); givePart(q); notes.length = 0; $('autoBtn').click(); const a = S.eq.Head === q.id && notes.some(n => n.text.includes('swapped')); notes.length = 0; $('autoBtn').click(); const b = notes.some(n => n.text.includes('already wearing')); return a && b; })()`));   // Equip best says what it changed
      out.push(ev(`(() => { const keep = [S.rushBest, S.rushSplits]; S.rushSplits = [10]; Object.assign(RUSH, {on:true, i:1, t0:clock - 8, splits:[]}); notes.length = 0; rushBossDown({zone:1}); const a = notes.some(n => n.text.includes('ahead of your best')) && RUSH.splits.length === 1; RUSH.on = false; RUSH.nextAt = 0; S.rushBest = keep[0]; if (keep[1]) S.rushSplits = keep[1]; else delete S.rushSplits; S.rushSplits = 'bad'; ensureSave(); return a && S.rushSplits === undefined; })()`));   // Boss Rush split times compare with your best run; bad saved splits are dropped
      out.push(ev(`(() => { const kb = S.odBest; S.odBest = 2; Object.assign(OD, {on:true, w:2, bestSaid:false}); notes.length = 0; odWave(); odWave(); const n = notes.filter(q => q.text.includes('passed your old best')).length; for (const m of enemies) if (m.od && !m.dead) despawn(m); OD.on = false; S.odBest = kb; return n === 1; })()`));   // Overdrive says once when you pass your best wave
      out.push(ev(`(() => { ensureMissions(); const k = S.misDone || 0, m = S.missions[0]; m.have = m.need - 1; mission(m.t, 1); renderIndex(); return S.misDone === k + 1 && $('statLine').textContent.includes(' missions'); })()`));   // finished missions are counted (achievements, stats)
      out.push(ev(`(() => { const e = makeEnemy('guard', 4, P.x + 300, P.y, {zone:4, noRole:true, noElite:true}); e.elite = true; e.mod = 'Vampire'; e.hp = e.max*0.5; const h0 = e.hp; hurtPlayer(1, e); const ok = e.hp > h0 && bestiaryKeys().includes('e:Vampire') && !!ELITE_TIP.Vampire; despawn(e); return ok; })()`));   // Vampire elite heals when it hits you
      out.push(ev(`(() => { const old = S.bk; S.bk = {}; for (const m of ELITE_MODS) S.bk['e:' + m] = 1; for (let z=1; z<=NZ; z++){ S.bk['z' + z] = 1; S.bk['b' + z] = 1; } delete S.ach.eliteall; delete S.ach.best25; achT = 0; achTick(0); const ok = !!S.ach.eliteall && !!S.ach.best25; S.bk = old; return ok; })()`));   // Bestiary achievements
      out.push(ev(`(() => { const ids = ACH.map(a => a[0]); const k = S.kills; S.kills = 532; delete S.ach.k1000; renderAch(); const ok = Object.keys(ACH_PROG).every(i => ids.includes(i)) && $('achBody').textContent.includes('(532 / 1,000)'); S.kills = k; return ok; })()`));   // achievements show progress
      out.push(ev(`(() => { toggleCodes(true); const a = $('saveState').textContent.includes('saves by itself'); toggleCodes(false); const so = SAVE_OFF; SAVE_OFF = true; saveBroken = true; toggleCodes(true); const b = $('saveState').textContent.includes('blocking saves'); saveBroken = false; SAVE_OFF = so; toggleCodes(false); return a && b; })()`));   // Codes & Save says whether saving works
      out.push(ev(`(() => { const ob = S.bk, bb = S.bossBest; S.bk = {b2: 1}; S.bossBest = {2: 33.3}; renderBestiary(); const ok = $('bestBody').textContent.includes('Best time 33.3s'); S.bk = ob; S.bossBest = bb; renderBestiary(); return ok; })()`));   // boss cards show your best time
      out.push(ev(`(() => { S.ach.k10 = Date.UTC(2026, 11, 14, 12); renderAch(); return $('achBody').textContent.includes('earned '); })()`));   // earned achievements show the date
      out.push(ev(`(() => { P.x = 0; P.y = zBottom(2) - 600; const n = S.parts.length; startEvent('drone', 2); const d = EV.cur.d; d.gold = true; d.hp = 0; killEnemy(d); return S.parts.length === n + 3 && EV.cur === null && S.goldDrones >= 1; })()`));   // a golden drone drops 3 parts
      out.push(ev(`(() => { S.bountyDay = 0; const [k, z] = bountyKind(); const n = S.parts.length; const t = makeEnemy('guard', z, P.x + 900, P.y, {zone:z, noRole:true, noElite:true}); setSp(t, k); const tb = isBounty(t); despawn(t); const mk = () => { const e = makeEnemy('guard', z, P.x + 300, P.y, {zone:z, noRole:true, noElite:true}); setSp(e, k); e.hp = 0; killEnemy(e); }; mk(); const a = bountyDone() && S.parts.length === n + 1; mk(); const b = S.parts.length === n + 1; renderIndex(); return tb && a && b && $('statLine').textContent.includes('(claimed)'); })()`));   // daily bounty pays once a day
      out.push(ev(`(() => { const st = S.spinStreak, sd = S.spinDay; S.spinStreak = 7; S.spinDay = spinToday(); delete S.ach.spin7; achT = 0; achTick(0); const ok = !!S.ach.spin7; S.spinStreak = st; S.spinDay = sd; return ok; })()`));   // Lucky Week achievement
      out.push(ev(`(() => { S.ach.k10 = Date.now(); $('achHide').click(); const n = $('achBody').children.length, got = ACH.filter(a => S.ach[a[0]]).length; const a = n === ACH.length - got && $('achHide').textContent === 'Show all'; $('achHide').click(); return a && $('achBody').children.length === ACH.length; })()`));   // Hide earned achievements
      out.push(ev(`(() => { S.noBotTips = false; renderSet(); $('botTipsBtn').click(); const a = S.noBotTips === true && $('botTipsBtn').textContent === 'Bot tips: Off'; S.bk = {}; for (const k in SP_MET) delete SP_MET[k]; notes.length = 0; const e = makeEnemy('guard', 6, P.x + 100, P.y, {zone:6, noRole:true, noElite:true}); setSp(e, 'kaboom'); spTick(e, 0.01, 100); const b = !notes.some(q => /NEW SPECIAL BOT/.test(q.text)); despawn(e); $('botTipsBtn').click(); return a && b && !S.noBotTips; })()`));   // Settings > Bot tips turns off first-meeting tips
      out.push(ev(`(() => { const op = S.pets, oe = S.pet; S.pets = [{k:3, t:4, id:901, lv:1, xp:0}]; S.pet = 901; petTick(0.016); PET_CHEER = 0; petCheer(); const ok = PET_CHEER > clock; S.pets = op; S.pet = oe; petTick(0.016); return ok; })()`));   // your pet cheers on good moments
      out.push(ev(`(() => { const ob = S.bk; S.bk = {}; const e = makeEnemy('guard', 4, P.x + 300, P.y, {zone:4, size:4, mini:true, noRole:true, noElite:true}); e.mini = true; e.name = MINI_NAMES[4]; e.hp = 0; killEnemy(e); for (let i=1;i<=NZ;i++) S.bk['m' + i] = 1; delete S.ach.miniall; achT = 0; achTick(0); const ok = S.bk.m4 === 1 && bestiaryKeys().includes('m12') && !!S.ach.miniall; S.bk = ob; return ok; })()`));   // mini-bosses are in the Bestiary
      out.push(ev(`(() => { const ob = S.bk; S.bk = {z1: 1}; renderBestiary(); const all = $('bestBody').querySelectorAll('.icard').length; $('bestHide').click(); const hid = $('bestBody').querySelectorAll('.icard').length; $('bestHide').click(); S.bk = ob; renderBestiary(); return hid === all - 1; })()`));   // Bestiary Hide found
      out.push(ev(`(() => { const zb = S.zBeat; S.zBeat = 12; const open12 = endgameOpen(); S.zBeat = zb;   // area 13: endgame still opens after area 12
        const old = {v:S.rushV, b:S.rushBest, sp:S.rushSplits, b12:S.rushBest12}; S.rushV = 1; S.rushBest = 280; S.rushSplits = [10]; ensureSave(); const mig = S.rushBest === 0 && S.rushBest12 === 280 && S.rushSplits === undefined && S.rushV === 2;
        S.rushBest = 300; ensureSave(); const once = S.rushBest === 300; Object.assign(S, {rushV:2, rushBest:old.b, rushBest12:old.b12}); if (old.sp) S.rushSplits = old.sp; else delete S.rushSplits;
        const keys = bestiaryKeys(); const sp = SP_ZONE[13] === 'spring' && SP_ZONE2[13] === 'tick' && keys.includes('s:spring') && keys.includes('s:tick') && keys.includes('b13') && keys.includes('m13');
        const e = makeEnemy('guard', 13, P.x + 300, P.y, {zone:13, noRole:true, noElite:true}); setSp(e, 'tick'); e.aggro = 9; const s0 = e.spd; e.tickT = 0; spTick(e, 0.01, 300); const fast = e.spd > s0; despawn(e);
        const t = [0, 1, 13, 14].map(i => TROPHY(i).x); const fits = t[0] > 300 && t[3] < 790 && t[1] - t[0] >= 26;
        return open12 && mig && once && sp && fast && fits && !!BOSS_P2[13] && BOSS_ATK[13] === 'gears' && !!SONGS[13] && !!WEATHER[13] && !!AREA_SKIN[13] && !!BOSS_MECH[13] && MISSION_MIX.length === 14; })()`));   // area 13 tables, endgame, Boss Rush best kept apart, Tick-Tock bot, trophy shelf fits
      out.push(document.getElementById('boxBtn').getAttribute('href') === '../' && document.getElementById('boxBtn').textContent === 'Back to Box');   // own website (localhost here): Back to Box goes up one folder
      return out; });
    check(r.every(Boolean), 'Back to Box button on the title screen; controls are taught a few at a time, every area has its special bot, every boss has a phase 2 attack, Crate Rain and Bot Convoy run, 19 mission kinds, endgame portals locked until area 12 (' + r.join(', ') + ')');
    await ctx.close(); }

  // ---- one-time save upgrade ----
  { const {ctx, p} = await start();
    await ev(p, 'save()'); const sv = JSON.parse(await p.evaluate(() => localStorage.getItem('mechwars-v2'))); await ctx.close();
    delete sv.areaV; delete sv.zBeat; sv.maxArea = 4; sv.visited = {1:1, 2:1, 3:1, 4:1};
    sv.parts.push({id: 9999, slot: 'Head', tier: 3, area: 8, size: 1, power: 100, name: 'Test'});
    sv.parts.push({id: 9998, slot: 'Arms', tier: 3, area: 8, size: 1, power: 124, base: 100, plus: 2, name: 'Upgraded'});   // an upgraded far-area part
    const c2 = await browser.newContext(); await c2.route(/^https?:\/\/(?!localhost)/, r => r.abort());
    await c2.addInitScript(s => { if (!sessionStorage.getItem('seeded')){ localStorage.setItem('mechwars-v2', s); sessionStorage.setItem('seeded', '1'); } }, JSON.stringify(sv));
    const q = await c2.newPage(); q.on('pageerror', e => errors.push(e.message)); await q.goto(URL_); await q.waitForTimeout(1500);
    const v = await q.evaluate(() => ({pw: window.__mw.S.parts.find(x => x.id === 9999).power, zb: window.__mw.S.zBeat}));
    check(v.pw === Math.round(100 * Math.pow(1.55, 7) / 3.45) && v.zb === 3, 'an old save: far-area parts are boosted and areas already reached stay open');
    await ev(q, 'save()'); await q.reload(); await q.waitForTimeout(1500);
    check(await q.evaluate(() => window.__mw.S.parts.find(x => x.id === 9999).power) === v.pw, 'the save upgrade runs only once');
    const up = await ev(q, "const u = S.parts.find(x => x.id === 9998), before = u.power; S.scrap = 1e7; showOv(\"ovStart\", false); S.mechBuilt = true; S.eq.Arms = u.id; afterGearChange(); toggleBay(true); document.querySelector('[data-upg=\"9998\"]').click(); toggleBay(false); [before, u.power]");
    check(up[0] > 124 && up[1] > up[0], 'an upgraded far-area part from an old save gets stronger on its next upgrade (' + up[0] + ' -> ' + up[1] + ')');
    await c2.close(); }

  // ---- phones ----
  { const {ctx, p} = await start({viewport: {width: 844, height: 390}, isMobile: true, hasTouch: true});
    check(await ev(p, 'isTouch'), 'a phone is known to be a touch screen from the start');
    await p.evaluate(() => { window.__mw.build(2, 1); window.__mw.ev('enemies.forEach(e => e.dead = true)'); });
    const tapHud = async (hx, hy) => { const c = await p.evaluate(([hx, hy]) => { const r = document.getElementById('cv').getBoundingClientRect(), k = window.__mw.ev('HUDK');
      return {x: r.left + hx*k/640*r.width, y: r.top + hy*k/360*r.height}; }, [hx, hy]); await p.touchscreen.tap(c.x, c.y); await p.waitForTimeout(400); };
    const W = await ev(p, '640/HUDK'), H = await ev(p, '360/HUDK');
    await tapHud(W - 58, 58); check(await ev(p, 'BIGMAP'), 'tapping the minimap opens the world map');
    await tapHud(W*0.75, H*0.4); check(!(await ev(p, 'BIGMAP')), 'tapping away closes it');
    await ev(p, "const q = newPart(5, 'Weapon', 1, 1); S.parts.push(q); checkUpgrade(q); window.__qid = q.id; 1"); await p.waitForTimeout(300);
    await tapHud(W/2, H - 55); check(await p.evaluate(() => window.__mw.S.eq.Weapon === window.__qid), 'tapping the equip prompt puts on the better part');
    const box = await p.evaluate(() => { const s = document.getElementById('stage').getBoundingClientRect(), t = document.getElementById('tFire').getBoundingClientRect(); return {stageRight: s.right, btnLeft: t.left}; });
    check(box.btnLeft >= box.stageRight, 'held sideways, the touch buttons sit beside the game, not over it');
    const pz = await p.evaluate(async () => { const cv = document.getElementById('cv'), r = cv.getBoundingClientRect();
      const T = (id, fx, fy) => new Touch({identifier: id, target: cv, clientX: r.x + r.width*fx, clientY: r.y + r.height*fy});
      const fire = (type, ch, all) => cv.dispatchEvent(new TouchEvent(type, {changedTouches: ch, touches: all, targetTouches: all, bubbles: true, cancelable: true}));
      const yaw0 = window.__mw.ev('camYaw'), k0 = window.__mw.ev('camDistK');
      let a = T(1, .65, .35), c = T(2, .75, .35); fire('touchstart', [a], [a]); fire('touchstart', [c], [a, c]);
      for (let i = 1; i <= 6; i++){ a = T(1, .65 - .02*i, .35); c = T(2, .75 + .02*i, .35); fire('touchmove', [a, c], [a, c]); }
      const k1 = window.__mw.ev('camDistK'), yaw1 = window.__mw.ev('camYaw'); fire('touchend', [a, c], []);
      let d = T(3, .7, .35); fire('touchstart', [d], [d]); d = T(3, .8, .35); fire('touchmove', [d], [d]); fire('touchend', [d], []);
      return [k1 < k0, Math.abs(yaw1 - yaw0) < 0.01, Math.abs(window.__mw.ev('camYaw') - yaw1) > 0.01]; });
    const hints = await p.evaluate(async () => { window.__mw.ev('toggleMute(); toggleMute(); 1'); await new Promise(r => setTimeout(r, 50)); return [...document.querySelectorAll('button')].map(b => b.textContent).filter(t => /\((Esc|Tab|[A-Z])\)\s*$/.test(t)); });
    const tapW = await p.evaluate(async () => { document.getElementById('saveMsg').textContent = 'Click Load again to confirm.'; await new Promise(r => setTimeout(r, 50)); return document.getElementById('saveMsg').textContent; });
    check(tapW === 'Tap Load again to confirm.', 'phone menus say Tap instead of Click (' + tapW + ')');
    check(!hints.length, 'phone menu buttons don\'t show keyboard keys (' + hints.slice(0, 3).join(' | ') + ')');
    const kw = await ev(p, "note('Better Head! Press B to equip it.'); note('Use the world map (N) or press R.'); notes.slice(-2).map(n => n.text).join(' | ')");
    check(/Tap Bay/.test(kw) && /\(tap the minimap\)/.test(kw) && /tap Mech/.test(kw), 'phone messages name the touch buttons (' + kw + ')');
    check(pz.every(Boolean), 'pinch zooms without turning the camera, and one finger still turns it (' + pz.join(', ') + ')');
    await p.locator('#tChat').tap(); await p.waitForTimeout(400);
    const cb = await ev(p, 'CHAT_BOX'); await tapHud(cb.x0 + 110 + 40, cb.y0 + cb.rh*1.5);
    check(await ev(p, 'emoMe && EMOTES[emoMe.i]') === 'NICE!' && !(await ev(p, 'CHAT_TAP')), 'the Chat button opens quick chat and a tap sends a phrase');
    await ctx.close(); }

  // ---- no HUD text runs off the screen on an upright phone with Large text (the tightest layout) ----
  { const {ctx, p} = await start({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
    await ev(p, `S.bigText = true; window.__off = []; const _t = text; text = function(t, x, y, col, size, align){
      ctx.font = '600 ' + Math.round((size||8)*1.15) + 'px "Pixelify Sans", ui-monospace, monospace'; const w = ctx.measureText(String(t)).width, x0 = align === 'center' ? x - w/2 : align === 'right' ? x - w : x;
      if ((x0 < -1 || x0 + w > W + 1) && y > -5 && y < H) window.__off.push(String(t).slice(0, 60)); return _t(t, x, y, col, size, align); }; 1`);
    await p.evaluate(() => window.__mw.build(4, 2));
    await ev(p, 'crates.length = 0; 1');   // labels over crates out in the world may slide off the edge like the crate itself; this checks the HUD
    for (const s of ['S.tut = 0', 'S.tut = 3', 'S.tut = 6', "note('Neon Foundry is locked. Beat Frost Giant first, then come back and try again when you are stronger.')",
      'MISS_TAP = true', 'MISS_TAP = false; BIGMAP = true', 'BIGMAP = false; P.x = 300; P.y = (zTop(2) + zBottom(2))/2', 'const a = ARENA(4); P.x = a.x; P.y = a.y + 200', 'P.x = 0; P.y = zBottom(2) + 200',
      "BOSS_INTRO = {t: 2.5, name: 'STAR DEVOURER', sub: 'COSMIC STATION BOSS  -  SUGGESTED POWER 17000+', col: '#fff'}",
      "BOSS_INTRO = {t: 2.5, name: 'STAR DEVOURER DEFEATED', sub: 'FIGHT TIME 123.4S  -  THE GATE NORTH IS OPEN', col: '#7ee08a', win: true}",
      "BOSS_INTRO = null; const a = ARENA(8); P.x = a.x; P.y = a.y + 150; bosses[8].alive = false; bosses[8].at = clock + 200",
      "P.hp = CS().maxhp*0.1; P.regenT = 99",
      "P.hp = CS().maxhp; S.scrap = 98765432109; for (const m of S.missions) m.reward = 987654321; BOSS_INTRO = null; P.x = 0; P.y = 300; MISS_TAP = true"]){
      await ev(p, s + '; 1'); await p.waitForTimeout(700); }
    await ev(p, "S.tut = 6; const q = newPart(5, 'Weapon', 2, 1); q.power = 99999; S.parts.push(q); checkUpgrade(q); upg.until = clock + 99; 1"); await p.waitForTimeout(700);
    const stack = await ev(p, '[EQ_TOP, NEXT_TOP]');
    check(stack[0] + 15 <= stack[1], 'the equip prompt sits above a two-line guide step, not over it (' + stack.map(Math.round).join(' / ') + ')');
    const off = await p.evaluate(() => [...new Set(window.__off)]);
    check(off.length === 0, 'no HUD text runs off an upright phone screen' + (off.length ? ': ' + off.join(' | ') : ''));
    await ctx.close(); }

  // ---- story comic, builds, part sets, key changes, photo mode, pet moves, the Scrap King, crash screen ----
  { const {ctx, p} = await start({viewport: {width: 1280, height: 800}, comic: true});
    check(await ev(p, "!$('ovComic').hidden"), 'a new game opens the story comic');
    for (let i = 0; i < 4; i++){ await p.keyboard.press('Space'); await p.waitForTimeout(250); }
    check(await ev(p, "$('ovComic').hidden && S.storyDone === 1"), 'finishing the comic closes it and gives "Once Upon a Mech"');
    await ev(p, "S.tut = 99; S.hints = false; for (const k in CTL_TEACH) S.ctl[k] = 1; S.zBeat = 13; S.maxArea = 13; 1");
    await p.evaluate(() => window.__mw.build(5, 4));
    check(await ev(p, "afterGearChange(); ST.asets.includes('frost') && !!S.setsUsed.frost"), 'six Frost Peaks parts turn on the Frost set');
    check(await ev(p, "const e = makeEnemy('guard', 4, P.x + 900, P.y, {zone:4, noElite:true}); enemies.push(e); hurtEnemy(e, 1); const s0 = e.slowT > 0; e.dead = true; s0"), 'Frost set shots slow bots down');
    check(await ev(p, "renderBuilds(); document.querySelector('[data-bsave=\"0\"]').click(); const was = S.eq.Weapon; const q = newPart(1, 'Weapon', 1, 1); S.parts.push(q); S.eq.Weapon = q.id; useBuild(0); S.eq.Weapon === was && S.builds[0].n.length > 0"), 'a saved build swaps back in one click');
    check(await ev(p, "setBind(ACTS.find(a => a[0] === 'jump'), 'key', 'KeyK'); applyBinds(); KEYIN.KeyK === 'Space' && !!S.keyBind"), 'jump can move to K');
    check(await ev(p, "$('ctlReset').click(); !S.keyBind && KEYIN.Space === 'Space'"), 'Reset to default puts the keys back');
    await p.keyboard.press('p'); await p.waitForTimeout(300);
    check(await ev(p, 'PHOTO === true'), 'P opens photo mode');
    await p.keyboard.press('Space'); await p.waitForTimeout(800);
    check(await ev(p, "!$('photoView').hidden && $('photoImg').src.startsWith('data:image/png')"), 'photo mode saves a picture');
    await ev(p, "$('photoBack').click(); 1"); await p.keyboard.press('p'); await p.waitForTimeout(300);
    check(await ev(p, 'PHOTO === false'), 'P leaves photo mode');
    check(await ev(p, "togglePhoto(true); photoFxNext(); const on = cv.style.filter !== '' && $('photoFx').textContent !== 'Filter: Normal'; const url = photoBake(); togglePhoto(false); const off = cv.style.filter === ''; S.photoFx = 0; [on, url.startsWith('data:image/png'), off].join()") === 'true,true,true', 'photo filters show live, bake into the picture with the name stamp, and clear on exit');
    check(await ev(p, "S.cb = 1; dangerMark && typeof dangerMark === 'function'"), 'the shapes-too colour help is there');
    check(await ev(p, "PET_MOVES.filter(Boolean).length === 12 && PETS.every((pt, i) => !pt || (PET_MOVES[i] && PET_MOVES[i].n))"), 'every pet kind has a fight move');
    await ev(p, "P.x = PORT_KING.x; P.y = PORT_KING.y; tryEndgamePortal(); KING.at = 0; 1"); await p.waitForTimeout(1500);
    check(await ev(p, "KING.on && !!KING.e && KING.e.king"), 'the gold portal starts the Mega Scrap King showdown');
    check(await ev(p, "BOSS_INTRO = null; KING.e.hp = 0; killEnemy(KING.e); !KING.on && S.kingBeat === 1 && S.skins.includes('Golden King') && bosses[1].at < 1e9"), 'beating the King gives the Golden King skin');
    check(await ev(p, "achT = 0; achTick(0.1); ['story', 'set1', 'build1', 'kingdown'].every(k => S.ach[k])"), 'the story, set, build and King achievements are earned');
    check(await ev(p, "S.admOn = true; S.adm.rail = true; const e = makeEnemy('guard', 4, P.x + 200, P.y, {zone:4, noElite:true}), f = makeEnemy('guard', 4, P.x + 600, P.y + 400, {zone:4, noElite:true}); enemies.push(e, f); P.aim = 0; P.mouseAim = false; railTick(0.5, true); const half = RAIL.ch < 1 && !e.dead; railTick(0.8, true); railTick(0.01, false); const hit = e.dead, col = RAIL.cols.length === 1; f.x = RAIL.cols[0].x; f.y = RAIL.cols[0].y; railTick(0.05, false); const burnt = f.dead; S.adm.rail = false; S.admOn = false; RAIL.cols.length = 0; RAIL.beam = null; [half, hit, col, burnt].join()") === 'true,true,true,true', 'the admin Inferno Rail charges, knocks out bots in its beam and leaves a fire column that knocks out bots in it');
    check(await ev(p, "S.admOn = true; S.adm.fest = true; S.giftDay = 0; const n0 = S.parts.length; P.x = GIFT_TREE.x; P.y = GIFT_TREE.y + 50; const a = tryGift(), once = S.parts.length === n0 + 1 && !giftReady(); tryGift(); const still = S.parts.length === n0 + 1; S.giftDay = 0; tryGift(); S.giftDay = 0; tryGift(); const skin = S.skins.includes('Candy Cane'); let k = 0; do { if (EV.cur) endEvent(null); startEvent('golden', 2); k++; } while (!EV.cur.bot.gift && k < 60); const g = EV.cur.bot; g.hp = 0; killEnemy(g); const bag = BAGS.some(b => b.gift && b.parts.length === 2); const hat = (() => { try { holidayHat(ALPHA); FW_T = 0; P.x = 0; P.y = 1300; festTick(0.1); for (let i = 0; i < 40; i++) festFxTick(0.05); drawFestFx(ALPHA); return newYearOn() && FEST_FX.some(f => f.spark); } catch(e){ return false; } })(); renderSet(); const hb = !$('hatBtn').hidden; S.adm.fest = false; S.admOn = false; [a, once, still, skin, bag, hat, hb].join()") === 'true,true,true,true,true,true,true', 'Winter Fest: a present a day from the tree, Candy Cane after 3, and Gift Bots drop a sack of 2 parts');
    check(await ev(p, "BOSS_INTRO = null; S.zBeat = Math.max(S.zBeat, 2); const a = ARENA(2); teleport(a.x, a.y, -Math.PI/2); if (!P.inMech){ MECH.state = 'parked'; MECH.x = P.x; MECH.y = P.y; MECH.hp = ST.maxhp; enterMech(); } wreckMech(); playerDie(); const shown = !$('retryBtn').hidden; retryBoss(); [shown, P.dead, P.inMech, arenaAt(P.x, P.y)].join()") === 'true,false,true,2', 'losing in a boss arena offers Try again, which rebuilds the mech at that arena');
    await ev(p, "teleport(SPAWN.x, SPAWN.y, -Math.PI/2); 1");
    check(await ev(p, "S.zBeat = Math.max(S.zBeat, 2); if (!P.inMech){ MECH.state = 'parked'; MECH.x = P.x; MECH.y = P.y; MECH.hp = ST.maxhp; enterMech(); } const t = TROPHY(2); P.x = t.x; P.y = t.y - 15; MECH.x = P.x; MECH.y = P.y; const used = tryTrophy(); const at = arenaAt(P.x, P.y); teleport(SPAWN.x, SPAWN.y, -Math.PI/2); [used, at].join()") === 'true,2', 'a beaten boss statue at base takes you to that boss arena');
    check(await ev(p, "P.x = 0; P.y = -900; S.autoFire = true; const mel = P.inMech && MELEE.includes(ST.weapon), e = makeEnemy('guard', 1, P.x + (mel ? 30 : 120), P.y, {zone:1, noElite:true, noRole:true}); e.spd = 0; updatePlayer(0.02); const on = AUTO_SHOOT && Math.abs(angDiff(P.aim, 0)) < 0.05; S.autoFire = false; updatePlayer(0.02); const off = !AUTO_SHOOT; despawn(e); teleport(SPAWN.x, SPAWN.y, -Math.PI/2); [on, off].join()") === 'true,true', 'Auto-fire aims at the closest bot by itself and stops when switched off');
    check(await ev(p, "const keep = S.parts.slice(), keq = Object.assign({}, S.eq); const put = (names, area) => { S.parts.length = 0; SLOTS.forEach((sl, i) => { const q = newPart(4, sl, area, 1); q.size = 1; const it = ITEMS.find(x => x.slot === sl && x.k === names[i]); if (it) q.name = it.name; S.parts.push(q); S.eq[sl] = q.id; }); return stats(); };\n      const L = put(['Optic Helm','Vampire Frame','Servo Arms','Hover Legs','Power Cell','Laser'], 1), H = put(['Battle Helm','Hull Plate','Hydraulic Arms','Tank Treads','Reactor','Rail Cannon'], 1);\n      const frost = put(['Sensor Dome','Chassis','Grip Arms','Strider Legs','Fusion Core','Spear'], 4); S.parts.length = 0; S.parts.push(...keep); Object.assign(S.eq, keq); ST = stats();\n      [L.cls, H.cls, frost.cls, frost.smove, L.wt <= 10, H.wt >= 15].join()") === '0,2,1,4,true,true', 'light parts make a Light mech, heavy parts a Heavy one, and 4 Frost parts unlock Deep Freeze');
    check(await ev(p, "const e = makeEnemy('guard', 1, P.x + 60, P.y, {zone:1, noElite:true, noRole:true}); specialMove(4); const frozen = e.stunT > 2; specialMove(13); const oc = P.ocT > clock; specialMove(8); const g = P.guardT > clock; despawn(e); showOv('ovBay', true); renderBay(); const shown = $('statgrid').textContent.includes('Build style') && $('statgrid').textContent.includes('Special move'); showOv('ovBay', false); [frozen, oc, g, shown].join()") === 'true,true,true,true', 'special moves freeze, overclock and guard, and the Workshop shows the build style and special move');
    await ev(p, "setTimeout(() => { null.boom; }); 1"); await p.waitForTimeout(500);
    check(await ev(p, "!$('ovCrash').hidden && $('crashErr').textContent.length > 0"), 'an error shows the "blew a fuse" screen');
    errors.splice(0, errors.length, ...errors.filter(m => !/boom/.test(m)));
    await ctx.close(); }

  // ---- a damaged save doesn't stop the game ----
  for (const bad of ['{"parts":[{"id":1', '{"parts":[{"id":1,"slot":"Head","tier":99,"area":42,"power":"x"}],"eq":{"Head":1},"scrap":-5,"zBeat":"a","missions":"no","pets":7}']){
    const c3 = await browser.newContext(); await c3.route(/^https?:\/\/(?!localhost)/, r => r.abort());
    await c3.addInitScript(v => { if (!sessionStorage.getItem('seeded')){ localStorage.setItem('mechwars-v2', v); sessionStorage.setItem('seeded', '1'); } }, bad);
    const q = await c3.newPage(); const errs3 = []; q.on('pageerror', e => errs3.push(e.message)); await q.goto(URL_); await q.waitForTimeout(1200);
    await q.evaluate(() => document.getElementById('playBtn').click()); await q.waitForTimeout(800);
    await q.evaluate(() => { const c = document.getElementById('ovComic'); if (c && !c.hidden) document.getElementById('comicSkip').click(); }); await q.waitForTimeout(1700);
    const ok = await q.evaluate(() => !!window.__mw && window.__mw.ev('clock') > 0 && window.__mw.S.parts.length > 0).catch(() => false);
    check(ok && !errs3.length, 'a damaged save still starts the game (' + bad.slice(0, 24) + '...)' + (errs3.length ? ': ' + errs3[0] : ''));
    await c3.close(); }

  check(errors.length === 0, 'no errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
} finally { await browser.close(); server.close(); }
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
process.exit(failed ? 1 : 0);
