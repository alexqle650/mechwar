// Smoke test: opens the game in headless Chrome and checks that the main things work.
// Run: npm test   (needs: npm install && npx playwright install chromium)
// Nothing here talks to the internet: PeerJS is replaced by tests/fakepeer.js, which links pages through a BroadcastChannel.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// a test-only hook so the test can read and nudge game state (never shipped: added to the page in memory)
const HOOK = `window.__mw = {P, S, NET, calm:()=>{ for (const e of enemies) if (!e.dead) despawn(e); }, get R(){ return NET.RS.get(0) || NET.RS.values().next().value; }, rk:()=>rk(window.__mw.R), slots:()=>[...NET.RS.keys()].sort(), names:()=>[...NET.RS.values()].map(r => r.name).sort(), links:()=>[...PLOT_LINKS].sort((a,b)=>a-b), plots:()=>FRIEND_SIDES.slice().sort((a,b)=>a-b), title:k=>plotName(k), notes:()=>notes, pings:()=>PINGS.map(g => g.name), decor:id=>{ S.decor = S.decor || {}; S.decor[id] = 1; NET.baseT = 0; }, rdecor:s=>{ const R = NET.RS.get(s); return R && R.base ? R.base.decor.join() : ''; }, squad:()=>squadCount(), tp:(x,y)=>{P.x=x;P.y=y;},
  build:(tier,area)=>{ S.parts.length = 0; for (const sl of SLOTS){ const p = newPart(tier, sl, area, 1); if (sl === 'Weapon'){ const it = ITEMS.find(i => i.slot === 'Weapon' && i.k === 'Blaster'); p.name = it.name; p.area = it.area; } S.parts.push(p); S.eq[sl] = p.id; }   // a gun, not a random melee weapon
    S.mechBuilt = true; ST = stats(); MECH.state='parked'; MECH.x=P.x; MECH.y=P.y; enterMech(); MECH.hp = ST.maxhp; },
  fire:()=>{ const R = window.__mw.R; P.aim = Math.atan2(R.y - P.y, R.x - P.x); fire(); }, live:()=>pvpLive(window.__mw.R), emo:()=>{ const R = window.__mw.R; return R && R.emo && EMOTES[R.emo.i]; }, PADS, LOCK, pad:(i)=>{ const q = newPart(4, 'Head', 1, 1); S.parts.push(q); S.pads[i] = q.id; NET.baseT = 0; return q.name; }};
/* ================= loop ================= */`;
const page = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace('/* ================= loop ================= */', HOOK);
const server = http.createServer((req, res) => {
  if (req.url === '/' || req.url.startsWith('/index.html')){ res.writeHead(200, {'content-type': 'text/html'}); return res.end(page); }
  res.writeHead(404); res.end();
}).listen(0);
const URL_ = `http://localhost:${server.address().port}/index.html?mp=1`;   // multiplayer is switched off by default for now; ?mp=1 turns it on for this test

let failed = 0;
const check = (ok, what) => { console.log((ok ? 'PASS ' : 'FAIL ') + what); if (!ok) failed++; };
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows'] });
try {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 640 } });
  await ctx.route(/^https?:\/\/(?!localhost)/, r => r.abort());   // no internet: fonts and CDNs are blocked
  await ctx.addInitScript({ content: fs.readFileSync(path.join(ROOT, 'tests/fakepeer.js'), 'utf8') });
  const errors = [];
  const open = async tag => { const p = await ctx.newPage(); p.on('pageerror', e => errors.push(tag + ': ' + e.message));
    await p.goto(URL_); await p.waitForTimeout(600); await p.click('#playBtn'); await p.waitForTimeout(1500); await p.evaluate(() => { const c = document.getElementById('ovComic'); if (c && !c.hidden) document.getElementById('comicSkip').click(); }); return p; };

  const A = await open('A');
  check(await A.evaluate(() => !!window.__mw && window.__mw.P.hp > 0), 'game starts and the pilot is alive');
  await A.keyboard.press('Escape'); check(await A.isVisible('#ovSet'), 'Esc opens Settings'); await A.keyboard.press('Escape');
  await A.evaluate(() => { window.__mw.tp(0, -1000); window.__mw.build(3, 1); }); await A.waitForTimeout(1500);
  check(await A.evaluate(() => window.__mw.P.inMech), 'a mech can be built and entered');
  await A.screenshot({ path: path.join(ROOT, 'tests/out-mech.png') });

  // multiplayer: host on A, join on B
  await A.keyboard.press('KeyP'); await A.click('#netHostBtn'); await A.waitForTimeout(500);
  const code = (await A.textContent('#netCodeShow')).trim(); await A.keyboard.press('KeyP');
  check(/^[A-Z0-9]{6}$/.test(code), 'hosting shows a 6-character room code');
  const B = await open('B');
  await B.keyboard.press('KeyP'); await B.fill('#netCode', code); await B.click('#netJoinBtn'); await B.waitForTimeout(1500); await B.keyboard.press('KeyP');
  check(await A.evaluate(() => window.__mw.NET.status === 'online') && await B.evaluate(() => window.__mw.NET.status === 'online'), 'both players are connected');
  // PvP: both in Zone 1, A shoots B until B is knocked out
  await B.evaluate(() => window.__mw.tp(100, -1000)); await A.evaluate(() => window.__mw.tp(0, -1000));
  await A.waitForTimeout(2500);
  // bots are tougher since the Dec 2026 rebalance and could knock B out first (not a PvP knockout), so clear them during the duel
  for (let i = 0; i < 150 && !(await B.evaluate(() => (window.__mw.S.pvpDeaths||0) > 0)); i++){ if (i % 10 === 0){ await A.evaluate(() => window.__mw.calm()); await B.evaluate(() => window.__mw.calm()); } await A.evaluate(() => window.__mw.live() && window.__mw.fire()); await A.waitForTimeout(200); }
  for (let i = 0; i < 20 && !(await B.evaluate(() => (window.__mw.S.pvpDeaths||0) > 0)); i++) await A.waitForTimeout(250);   // hits are applied on the victim's side, a moment later
  check(await B.evaluate(() => (window.__mw.S.pvpDeaths||0) > 0), 'PvP hits land and knock the other player out');
  // quick chat: A holds V and presses 2, B sees "GG!"
  await A.keyboard.down('KeyV'); await A.keyboard.press('Digit2'); await A.keyboard.up('KeyV'); await B.waitForTimeout(600);
  check(await B.evaluate(() => window.__mw.emo()) === 'GG!', 'quick chat reaches the friend');
  // stealing: A puts a part on pad 0, B walks into A's base (west of B's own on B's map) and grabs it, then runs home
  await A.evaluate(() => { window.__mw.tp(0, 300); window.__mw.pad(0); }); await A.waitForTimeout(4000);
  const nB = await B.evaluate(() => window.__mw.S.parts.length);
  await B.evaluate(() => { const m = window.__mw, d = m.PADS[0]; m.P.dead = false; m.tp(d.x + m.rk()*1800, d.y); });
  await B.waitForTimeout(300); await B.keyboard.press('KeyE'); await B.waitForTimeout(800);
  check(await B.evaluate(() => !!window.__mw.P.carry) && await A.evaluate(() => window.__mw.S.pads[0] === null), 'a part on a friend\'s pad can be grabbed');
  await B.evaluate(() => window.__mw.tp(0, 300)); await B.waitForTimeout(1000);
  check(await B.evaluate(n => !window.__mw.P.carry && window.__mw.S.parts.length === n + 1, nB), 'carrying it home keeps the stolen part');
  // base lock: A locks, then B can't grab
  await A.evaluate(() => window.__mw.pad(1)); await A.keyboard.press('KeyL'); await A.waitForTimeout(4000);
  await B.evaluate(() => { const m = window.__mw, d = m.PADS[1]; m.tp(d.x + m.rk()*1800, d.y); });
  await B.waitForTimeout(300); await B.keyboard.press('KeyE'); await B.waitForTimeout(800);
  check(await A.evaluate(() => window.__mw.S.pads[1] !== null && window.__mw.LOCK.until > 0) && await B.evaluate(() => !window.__mw.P.carry), 'a locked base can\'t be robbed');
  // more plots: C, D and E join the same room; everyone gets their own plot and sees everyone else through the host
  const more = [];
  for (const tag of ['C', 'D', 'E']){ const X = await open(tag);
    await X.evaluate(t => { window.__mw.S.name = 'PILOT ' + t; }, tag);
    await X.keyboard.press('KeyP'); await X.fill('#netCode', code); await X.click('#netJoinBtn'); await X.waitForTimeout(1500); await X.keyboard.press('KeyP'); more.push(X); }
  await A.waitForTimeout(2500);
  const [C, D, E] = more;
  check(await A.evaluate(() => window.__mw.slots().join()) === '1,2,3,4', 'the host has 4 friends in 4 plots');
  check(await C.evaluate(() => window.__mw.slots().join()) === '0,1,3,4' && await E.evaluate(() => window.__mw.slots().join()) === '0,1,2,3', 'guests see every other player through the host');
  check(await A.evaluate(() => window.__mw.plots().join() === '1,2,3,4' && window.__mw.links().join() === '0,1,2,3'), 'the host sees 4 plots east, all linked by open gates');
  check(await C.evaluate(() => window.__mw.plots().join() === '-2,-1,1,2' && window.__mw.links().join() === '-2,-1,0,1'), 'the middle player sees 2 plots each side');
  check(await B.evaluate(() => window.__mw.title(1)) === "PILOT C'S BASE", 'plot signs show whose base it is');
  await D.bringToFront(); await D.evaluate(() => window.__mw.tp(-100, -1500));
  // relayed through the host: wait for it (up to 8s) instead of one fixed pause, which was flaky on slow runs
  let lined = false; for (let t = 0; t < 16 && !lined; t++){ await B.waitForTimeout(500); lined = await B.evaluate(() => { const R = window.__mw.NET.RS.get(3); return !!R && R.seen && Math.abs(R.x - -100) < 5; }); }
  check(lined, 'positions in the zones line up for everyone');
  await D.evaluate(() => window.__mw.tp(0, 300));
  let plot = false; for (let t = 0; t < 20 && !plot; t++){ await B.waitForTimeout(500); plot = await B.evaluate(() => { const R = window.__mw.NET.RS.get(3); return !!R && Math.abs(R.x - 2*1800) < 5; }); }
  check(plot, 'a player in their base shows up on their own plot');
  // guest to guest: E steals from D (the host passes the messages along)
  await D.bringToFront(); await D.evaluate(() => { window.__mw.P.dead = false; window.__mw.pad(0); }); await D.waitForTimeout(4000);
  await E.bringToFront(); await E.evaluate(() => { const m = window.__mw, d = m.PADS[0]; m.P.dead = false; m.tp(d.x - 1800, d.y); });
  // relayed through the host, so wait for it instead of a fixed pause (this check was flaky on slow runs)
  const stole = async () => await E.evaluate(() => !!window.__mw.P.carry && window.__mw.P.carry.from === 3) && await D.evaluate(() => window.__mw.S.pads[0] === null);
  let got = false;
  for (let tries = 0; tries < 2 && !got; tries++){
    await E.waitForTimeout(400); await E.keyboard.press('KeyE');
    for (let t = 0; t < 16 && !(got = await stole()); t++) await E.waitForTimeout(500);
  }
  check(got, 'one guest can steal from another guest');
  await B.bringToFront(); await B.evaluate(() => { window.__mw.tp(1300, 650); }); await B.waitForTimeout(1500);
  await B.screenshot({ path: path.join(ROOT, 'tests/out-plots.png') });
  // pings (Y) reach everyone; fighting near each other gives the squad bonus
  await D.bringToFront(); await D.keyboard.press('KeyY'); await B.waitForTimeout(1500);
  check(await B.evaluate(() => window.__mw.pings().includes('PILOT D')) && await E.evaluate(() => window.__mw.pings().includes('PILOT D')), 'a ping reaches the other players');
  await D.evaluate(() => window.__mw.tp(-100, -1500)); await E.bringToFront(); await E.evaluate(() => { window.__mw.P.carry = null; window.__mw.tp(-60, -1500); }); await D.bringToFront(); await D.waitForTimeout(1500); await E.bringToFront(); await E.waitForTimeout(1500);
  check(await E.evaluate(() => window.__mw.squad()) >= 1, 'players fighting together get the squad bonus');
  await B.bringToFront(); await B.evaluate(() => window.__mw.tp(0, 300)); await B.keyboard.down('Tab'); await B.waitForTimeout(1200);
  await B.screenshot({ path: path.join(ROOT, 'tests/out-board.png') }); await B.keyboard.up('Tab');
  // base decorations reach the other players with the base
  await E.bringToFront(); await E.evaluate(() => window.__mw.decor('rocket')); await E.waitForTimeout(1500);
  let decOk = false; for (let i = 0; i < 20 && !decOk; i++){ await B.bringToFront(); decOk = await B.evaluate(() => window.__mw.rdecor(4)) === 'rocket'; if (!decOk){ await E.bringToFront(); await E.waitForTimeout(500); } }
  check(decOk, 'base decorations show on your plot for friends');
  const F = await open('F');
  await F.keyboard.press('KeyP'); await F.fill('#netCode', code); await F.click('#netJoinBtn'); await F.waitForTimeout(2000);
  check(await F.evaluate(() => window.__mw.NET.status === 'offline' && /full/.test(window.__mw.NET.msg)), 'a 6th player is told the room is full');
  await C.bringToFront(); await C.keyboard.press('KeyP'); await C.click('#netLeave'); await A.waitForTimeout(4000);
  check(await A.evaluate(() => window.__mw.slots().join()) === '1,3,4' && await B.evaluate(() => window.__mw.slots().join()) === '0,3,4', 'a player leaving is removed for everyone');
  check(await B.evaluate(() => window.__mw.title(1)) === 'EMPTY PLOT', 'their plot becomes an empty plot');
  // a guest who loses the host gets back in by itself
  await B.bringToFront(); await B.evaluate(() => { window.__mw.NET.conn.close(); });
  let back = false; for (let i = 0; i < 30 && !back; i++){ await B.waitForTimeout(500); back = await B.evaluate(() => window.__mw.NET.status === 'online' && window.__mw.NET.role === 'guest'); }
  check(back, 'a guest who loses the connection rejoins the room by itself');
  check(errors.length === 0, 'no errors on either page' + (errors.length ? ': ' + errors.join(' | ') : ''));
} finally { await browser.close(); server.close(); }
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
process.exit(failed ? 1 : 0);
