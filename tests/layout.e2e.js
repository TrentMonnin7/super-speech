// Layout: on every phone/tablet, portrait and landscape, each screen's main buttons are
// on screen without scrolling (menu, brief, REVEAL/RETREAT!, POW!/OOPS!, Ambush, results, handoff).
// Needs: python3 -m http.server 8766.  Run: node tests/layout.e2e.js
const { chromium, devices } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8766/';
let bad = 0;
const DEV = ['iPhone SE', 'iPhone 14', 'iPhone 14 Pro Max', 'Pixel 7', 'Galaxy S9+', 'iPad Mini', 'iPhone SE landscape', 'iPhone 14 landscape', 'iPad Mini landscape'];
(async () => { const b = await chromium.launch();
  await Promise.all(DEV.map(async dev => {
    const c = await b.newContext({ ...devices[dev] }); const p = await c.newPage(); const out = {};
    await p.addInitScript(() => sessionStorage.setItem('ss-intro', '1')); await p.clock.install();
    await p.goto(BASE);
    const bot = async (sel, k) => { await p.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished.catch(() => {})))); const r = await p.evaluate(s => { const e = document.querySelector(s); return e ? [e.getBoundingClientRect().bottom, innerHeight] : null; }, sel);
      if (r) out[k] = Math.max(out[k] ?? -1e9, Math.round(r[0] - r[1])); };
    await bot('[data-a="how"]', 'menu');
    for (const a of ['setup', 'toTeams']) await p.click(`[data-a="${a}"]`);
    await p.click('[data-a="toSettings"]'); await p.click('[data-a="setTime"][data-v="30"]');
    await p.click('[data-a="setRiffle"][data-v="0"]'); await p.click('[data-a="setFreq"][data-v="0"]'); await p.click('[data-a="start"]');
    await bot('[data-a="startMission"]', 'brief');
    await p.click('[data-a="startMission"]'); await p.clock.runFor(3500);
    for (let i = 0; i < 40; i++) {
      if (i === 1) { await p.click('[data-a="retreat"]'); await p.clock.runFor(31000); break; }
      if (await p.locator('[data-a="encOk"]').count()) { await bot('[data-a="encOk"]', 'encounter'); await p.click('[data-a="encOk"]'); await p.clock.runFor(1500); continue; }
      if (!(await p.locator('[data-a="got"]').count())) break;
      await bot('[data-a="retreat"]', 'retreat'); await bot('[data-a="got"]', 'got');
      await p.click('[data-a="got"]'); await bot('[data-a="oops"]', 'judge'); await p.click('[data-a="pow"]'); await p.clock.runFor(50);
    }
    if (await p.locator('[data-a="toAmb"]').count()) { await bot('[data-a="toAmb"]', 'ambIntro'); await p.click('[data-a="toAmb"]'); while (await p.locator('[data-a="ambGot"]').count()) { await p.click('[data-a="ambGot"]'); await p.click('[data-a="ambOops"]'); } }
    await bot('[data-a="afterResults"]', 'results'); if (await p.locator('[data-a="afterResults"]').count()) await p.click('[data-a="afterResults"]');
    await bot('[data-a="toBrief"]', 'handoff');
    // Team Up: mode picker, single-team name, handoff and the team victory screen
    await p.evaluate(() => localStorage.clear()); await p.reload();
    await p.click('[data-a="setup"]'); await p.click('[data-a="setCoop"][data-v="1"]'); await p.click('[data-a="setMode"][data-v="classic"]'); await bot('[data-a="toTeams"]', 'mode');
    await p.click('[data-a="toTeams"]'); await bot('[data-a="toSettings"]', 'coopName'); await p.click('[data-a="toSettings"]');
    await p.click('[data-a="setWin"][data-v="10"]'); await p.click('[data-a="setRiffle"][data-v="0"]'); await p.click('[data-a="setFreq"][data-v="0"]'); await p.click('[data-a="start"]');
    for (let k = 0; k < 2; k++) {
      if (k) { await bot('[data-a="toBrief"]', 'coopHandoff'); await p.click('[data-a="toBrief"]'); }
      await p.click('[data-a="startMission"]'); await p.clock.runFor(3500);
      for (let i = 0; i < 5; i++) { await p.click('[data-a="got"]'); await p.click('[data-a="pow"]'); }
      await bot('[data-a="afterResults"]', 'coopResults'); await p.click('[data-a="afterResults"]');
    }
    await bot('[data-a="rematch"]', 'coopVictory');
    const over = Object.entries(out).filter(([, v]) => v > 0);
    if (Object.keys(out).length < 12) over.push(['flow', 'only reached ' + Object.keys(out).join(',')]);
    bad += over.length;
    console.log((over.length ? 'FAIL ' : 'ok   ') + dev + (over.length ? '  ' + over.map(([k, v]) => `${k} ${v}px below`).join(', ') : ''));
    await c.close(); }));
  await b.close(); console.log(bad ? `${bad} problems` : 'all screens fit'); process.exit(bad ? 1 : 0); })();
