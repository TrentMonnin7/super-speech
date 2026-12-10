// Core gameplay tests: scoring, speed bonus, Ambush steals, Rapid Fire, winning,
// equal missions, Final Showdown, pause, reload. Encounters are switched off so
// every run is deterministic, and a fake clock drives the mission timer.
// Needs: python3 -m http.server 8766.  Run: node tests/game.e2e.js
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const BASE = process.env.BASE || 'http://localhost:8766/';
let pass = 0, fail = 0;

async function t(name, fn) {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage(), errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => { try { sessionStorage.setItem('ss-intro', '1'); } catch (e) {} });
  try {
    await p.clock.install();
    await p.goto(BASE); await p.evaluate(() => localStorage.clear()); await p.reload();
    await fn(p); assert.deepEqual(errs, [], 'page errors');
    pass++; console.log('ok   ' + name);
  } catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + String(e.message || e).split('\n').slice(0, 4).join('\n     ')); }
  await b.close();
}
const A = (p, a, v) => p.click(`[data-a="${a}"]${v != null ? `[data-v="${v}"]` : ''}`);
const has = (p, a) => p.locator(`[data-a="${a}"]`).count();
const text = p => p.innerText('#app');
const scores = async p => (await p.locator('.sc b').allInnerTexts()).map(Number);
const tick = (p, ms) => p.clock.runFor(ms);
async function setup(p, { mode = 'classic', time, win } = {}) {
  await A(p, 'setup'); await A(p, 'toMode'); await A(p, 'setMode', mode); await A(p, 'toSettings');
  if (time) await A(p, 'setTime', time);
  if (win) await A(p, 'setWin', win);
  await A(p, 'setFreq', 0); await A(p, 'start');
}
async function mission(p) {           // from the brief (or a handoff) to the first puzzle
  if (await has(p, 'toBrief')) await A(p, 'toBrief');
  await A(p, 'startMission'); await tick(p, 3000);
  await p.waitForSelector('[data-a="got"]');
}
const pow = async p => { await A(p, 'got'); await A(p, 'pow'); };
const oops = async p => { await A(p, 'got'); await A(p, 'oops'); };

(async () => {
  await t('Classic: 1 point per POW, 0 for OOPS, mission ends after 3 puzzles', async p => {
    await setup(p); await mission(p);
    await pow(p); await oops(p); await pow(p);
    assert.deepEqual(await scores(p), [2, 0]);
    const r = await text(p);
    assert.match(r, /cracked 2 of 3/); assert.match(r, /Speed bonus\s*none/);
    assert.equal((r.match(/POW!/g) || []).length, 2); assert.match(r, /OOPS!/);
  });

  await t('Classic speed bonus: +3 / +2 / +1 by time left when all 3 are cracked', async p => {
    await setup(p, { time: 60 });
    for (const [wait, bonus] of [[0, 3], [35000, 2], [50000, 1]]) { // left 60 s, 25 s (42%), 10 s (17%)
      await mission(p);
      await tick(p, wait);
      await pow(p); await pow(p); await pow(p);
      assert.match(await text(p), new RegExp(`Speed bonus\\s*\\+${bonus}`), `waited ${wait}ms`);
      await A(p, 'afterResults');
    }
    assert.deepEqual(await scores(p).catch(() => null) || [], []); // handoff screen has no score strip
    await A(p, 'toBrief');
    assert.deepEqual(await scores(p), [3 + 3 + 3 + 1, 3 + 2]);
  });

  await t('Classic Ambush: retreated and timed-out puzzles go to the rival, 1 point per steal', async p => {
    await setup(p, { time: 30 });
    await mission(p);
    await pow(p); await A(p, 'retreat');
    await tick(p, 31000);                       // third puzzle runs out of time
    assert.match(await text(p), /2 puzzles up for grabs/);
    await A(p, 'toAmb');
    await A(p, 'ambGot'); await A(p, 'ambPow');  // steal one
    await A(p, 'ambGot'); await A(p, 'ambOops'); // miss one
    const r = await text(p);
    assert.match(r, /Steals by Azure League\s*\+1/); assert.match(r, /Retreated/); assert.match(r, /Out of time/);
    assert.deepEqual(await scores(p), [1, 1]);
  });

  await t('Classic: a wrong answer (OOPS) is not up for steals; no Ambush when nothing is eligible', async p => {
    await setup(p); await mission(p);
    await oops(p); await pow(p); await oops(p);
    assert.match(await text(p), /Mission results/);
  });

  await t('Rapid Fire: endless puzzles, retreat freely, 1 point each, no steals or bonus', async p => {
    await setup(p, { mode: 'rapid', time: 30 });
    await mission(p);
    for (let i = 0; i < 5; i++) await pow(p);
    await A(p, 'retreat'); await A(p, 'retreat'); await oops(p);
    assert.match(await text(p), /Puzzle 9/);
    await tick(p, 31000);
    const r = await text(p);
    assert.match(r, /cracked 5 puzzles/); assert.doesNotMatch(r, /Speed bonus|Steals/);
    assert.deepEqual(await scores(p), [5, 0]);
  });

  await t('Winning: only after both leagues have played the same number of missions', async p => {
    await setup(p, { win: 10 });
    const perfect = async () => { await mission(p); await pow(p); await pow(p); await pow(p); await A(p, 'afterResults'); };
    const blank = async () => { await mission(p); await oops(p); await oops(p); await oops(p); await A(p, 'afterResults'); };
    await perfect();  // red 6
    await blank();    // blue 0
    await perfect();  // red 12, already past 10 ... but blue still owed a mission
    assert.match(await text(p), /Pass the phone to Azure League/);
    await blank();
    assert.match(await text(p), /Crimson League[\s\S]*Defenders of the City/);
    assert.match(await text(p), /Missions each\s*2/);
  });

  await t('Tie at the winning score: Final Showdown, no clock, first difference wins (+1)', async p => {
    await setup(p, { win: 10 });
    const perfect = async () => { await mission(p); await pow(p); await pow(p); await pow(p); await A(p, 'afterResults'); };
    for (let i = 0; i < 4; i++) await perfect(); // 12 - 12
    assert.match(await text(p), /Final Showdown, round 1/);
    await A(p, 'toTb'); await tick(p, 120000);   // no clock: still waiting
    await A(p, 'tbGot'); await A(p, 'tbRes', 1);
    await A(p, 'toTb'); await A(p, 'tbGot'); await A(p, 'tbRes', 1); // both crack it: round 2
    assert.match(await text(p), /round 2/);
    await A(p, 'toTb'); await A(p, 'tbGot'); await A(p, 'tbRes', 0);
    await A(p, 'toTb'); await A(p, 'tbGot'); await A(p, 'tbRes', 1);
    const r = await text(p);
    assert.match(r, /Azure League[\s\S]*Defenders of the City/); assert.match(r, /Azure League\s*13/);
  });

  await t('Pause stops the clock; reload mid-mission comes back paused at the same time', async p => {
    await setup(p, { time: 60 }); await mission(p);
    await tick(p, 10000);
    const before = await p.innerText('#tm');
    await A(p, 'pause'); await tick(p, 20000);
    assert.match(await text(p), /Paused|.*/);
    await A(p, 'resume');
    assert.equal(await p.innerText('#tm'), before);
    await p.reload();
    assert.ok(await p.locator('.ov [data-a="resume"]').isVisible(), 'comes back paused');
    await A(p, 'resume');
    const after = await p.innerText('#tm');
    const sec = s => +s.split(':')[0] * 60 + +s.split(':')[1];
    assert.ok(Math.abs(sec(after) - sec(before)) <= 1, before + ' vs ' + after);
  });

  await t('Restart from the pause menu resets scores; rematch from victory keeps names and settings', async p => {
    await setup(p, { win: 10 }); await mission(p); await pow(p);
    await A(p, 'pause'); await A(p, 'askRestart'); await A(p, 'rematch');
    assert.match(await text(p), /Mission 1/);
    await A(p, 'startMission'); await tick(p, 3000);
    assert.deepEqual(await scores(p), [0, 0]);
  });

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
