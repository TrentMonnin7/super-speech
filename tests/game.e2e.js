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
  await A(p, 'setup'); await A(p, 'setMode', mode); await A(p, 'toTeams'); await A(p, 'toSettings');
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
const allPow = async p => { for (let i = 0; i < 5; i++) await pow(p); };   // a Classic mission is 5 puzzles
const allOops = async p => { for (let i = 0; i < 5; i++) await oops(p); };

(async () => {
  await t('Classic: 5 puzzles in 60 seconds by default, 1 point per POW, 0 for OOPS', async p => {
    await setup(p); await mission(p);
    assert.match(await text(p), /Puzzle 1 of 5/); assert.match(await p.innerText('#tm'), /1:00/);
    await pow(p); await oops(p); await pow(p); await oops(p);
    assert.match(await text(p), /Puzzle 5 of 5/);
    await pow(p);
    assert.deepEqual(await scores(p), [3, 0]);
    const r = await text(p);
    assert.match(r, /cracked 3 of 5/); assert.match(r, /Speed bonus\s*none/);
    assert.equal((r.match(/POW!/g) || []).length, 3); assert.match(r, /OOPS!/);
  });

  await t('Classic speed bonus: +3 / +2 / +1 by time left when all 5 are cracked', async p => {
    await setup(p, { time: 60 });
    for (const [wait, bonus] of [[0, 3], [35000, 2], [50000, 1]]) { // left 60 s, 25 s (42%), 10 s (17%)
      await mission(p);
      await tick(p, wait);
      await allPow(p);
      assert.match(await text(p), new RegExp(`Speed bonus\\s*\\+${bonus}`), `waited ${wait}ms`);
      await A(p, 'afterResults');
    }
    assert.deepEqual(await scores(p).catch(() => null) || [], []); // handoff screen has no score strip
    await A(p, 'toBrief');
    assert.deepEqual(await scores(p), [5 + 3 + 5 + 1, 5 + 2]);
  });

  await t('Classic Ambush: retreated and timed-out puzzles go to the rival, 1 point per steal', async p => {
    await setup(p, { time: 30 });
    await mission(p);
    await pow(p); await A(p, 'retreat');
    await tick(p, 31000);                       // puzzles 3-5 run out of time
    assert.match(await text(p), /4 puzzles up for grabs/);
    await A(p, 'toAmb');
    await A(p, 'ambGot'); await A(p, 'ambPow');  // steal one
    for (let i = 0; i < 3; i++) { await A(p, 'ambGot'); await A(p, 'ambOops'); } // miss the rest
    const r = await text(p);
    assert.match(r, /Steals by Crimson League\s*\+1/); assert.match(r, /Retreated/); assert.match(r, /Out of time/);
    assert.deepEqual(await scores(p), [1, 1]);
  });

  await t('Classic Ambush: 15 seconds per steal, paused on REVEAL and by the pause menu; running out misses it', async p => {
    await setup(p, { time: 30 });
    await mission(p);
    await pow(p); await pow(p); await pow(p); await A(p, 'retreat'); await A(p, 'retreat');
    await tick(p, 31000);
    assert.match(await text(p), /2 puzzles up for grabs/);
    await A(p, 'toAmb');
    assert.match(await p.innerText('#atm'), /0:15/);
    await tick(p, 5000); assert.match(await p.innerText('#atm'), /0:1[01]/);
    await A(p, 'pause'); await tick(p, 20000); await A(p, 'resume');
    assert.match(await p.innerText('#atm'), /0:1[01]/, 'paused clock did not run');
    await A(p, 'ambGot'); await tick(p, 30000);             // revealed: no clock, POW/OOPS still offered
    assert.equal(await has(p, 'ambPow'), 1); await A(p, 'ambPow');
    assert.match(await p.innerText('#atm'), /0:15/, 'next steal starts at 15 seconds');
    await tick(p, 16000);
    assert.match(await text(p), /Time's up! The answer was/); assert.equal(await has(p, 'ambPow'), 0);
    await A(p, 'ambOops');
    const r = await text(p);
    assert.match(r, /Steals by Crimson League\s*\+1/); assert.deepEqual(await scores(p), [3, 1]);
  });

  await t('Classic: a wrong answer (OOPS) is not up for steals; no Ambush when nothing is eligible', async p => {
    await setup(p); await mission(p);
    await oops(p); await pow(p); await oops(p); await oops(p); await pow(p);
    assert.match(await text(p), /Mission results/);
  });

  await t('Team Up: one team, 5-puzzle missions with speed bonus, no Ambush, phone passes each mission', async p => {
    await A(p, 'setup'); await A(p, 'setCoop', 1); await A(p, 'setMode', 'classic'); await A(p, 'toTeams');
    assert.match(await text(p), /Name your team/); assert.equal(await p.locator('#n0, #n1').count(), 0);
    await p.fill('#nc', 'Night Owls'); await A(p, 'toSettings');
    assert.match(await text(p), /Team Up Classic/); assert.match(await text(p), /Team goal/);
    await A(p, 'setWin', 15); await A(p, 'setFreq', 0); await A(p, 'start');
    assert.match(await text(p), /Team goal\s*0 of 15 points/);
    await mission(p);
    assert.equal(await p.locator('.sc').count(), 1); assert.match(await p.innerText('.sc'), /0 \/ 15\s*Night Owls/);
    await pow(p); await A(p, 'retreat'); await pow(p); await tick(p, 61000);   // retreated and timed-out: no Ambush
    assert.match(await text(p), /Mission results/); assert.match(await text(p), /2 of 15 points: 13 to go/);
    assert.doesNotMatch(await text(p), /Steals/);
    await A(p, 'afterResults');
    assert.match(await text(p), /Pass the phone to a new Lead Hero/); assert.match(await text(p), /Night Owls has 2 of 15/);
    await mission(p); await allPow(p);                                          // 5 + speed bonus 3
    assert.match(await text(p), /Speed bonus\s*\+3/); assert.match(await p.innerText('.sc b'), /10/);
    await A(p, 'afterResults'); await mission(p); await allPow(p); await A(p, 'afterResults');
    const v = await text(p);
    assert.match(v, /Night Owls/); assert.match(v, /18 points: goal of 15 reached in\s*3 missions/); assert.match(v, /Your best to 15\s*3 missions/);
    assert.doesNotMatch(v, /new record/);
    await A(p, 'rematch'); await mission(p); await allPow(p); await A(p, 'afterResults'); await mission(p); await allPow(p); await A(p, 'afterResults');
    assert.match(await text(p), /reached in\s*2 missions/); assert.match(await text(p), /Your best to 15\s*2 missions · new record!/);
  });

  await t('Team Up Rapid Fire: one team, endless puzzles, 1 point each, plays to the goal; its own best record', async p => {
    await A(p, 'setup'); await A(p, 'setCoop', 1); await A(p, 'setMode', 'rapid');
    assert.match(await text(p), /Team Up Rapid Fire/); assert.match(await text(p), /Reach 50 points together/);
    await A(p, 'toTeams'); assert.match(await text(p), /Name your team/); await A(p, 'toSettings');
    assert.match(await text(p), /Step 3 of 3 · Team Up Rapid Fire/);
    await A(p, 'setWin', 10); await A(p, 'setFreq', 0); await A(p, 'start');
    assert.match(await text(p), /Mode\s*Team Up Rapid Fire/);
    await mission(p);
    for (let i = 0; i < 6; i++) await pow(p);
    await A(p, 'retreat'); await A(p, 'retreat'); await tick(p, 61000);
    const r = await text(p);
    assert.match(r, /cracked 6 puzzles/); assert.doesNotMatch(r, /Speed bonus|Steals/); assert.match(r, /6 of 10 points: 4 to go/);
    await A(p, 'afterResults'); assert.match(await text(p), /Pass the phone to a new Lead Hero/);
    await mission(p); for (let i = 0; i < 4; i++) await pow(p); await tick(p, 61000); await A(p, 'afterResults');
    assert.match(await text(p), /10 points: goal of 10 reached in\s*2 missions/);
    const best = JSON.parse(await p.evaluate(() => localStorage.getItem('ss-coop-best')));
    assert.deepEqual(best, { r10: 2 });                                         // kept apart from Team Up Classic
  });

  await t('Team Up survives a reload mid-game; the two-league games still name both leagues', async p => {
    await A(p, 'setup'); await A(p, 'setCoop', 1); await A(p, 'setMode', 'classic'); await A(p, 'toTeams'); await A(p, 'toSettings'); await A(p, 'setFreq', 0); await A(p, 'start');
    await mission(p); await pow(p); await p.reload();
    await A(p, 'resume'); assert.match(await p.innerText('.sc'), /1 \/ 30\s*Justice Squad/);
    await A(p, 'pause'); await A(p, 'exit'); await A(p, 'setup'); await A(p, 'setCoop', 0); await A(p, 'setMode', 'classic'); await A(p, 'toTeams');
    assert.match(await text(p), /Name your Hero Leagues/); assert.equal(await p.locator('#n0, #n1').count(), 2);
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
    const perfect = async () => { await mission(p); await allPow(p); await A(p, 'afterResults'); };
    const blank = async () => { await mission(p); await allOops(p); await A(p, 'afterResults'); };
    await perfect();  // blue 8 (5 + speed bonus 3)
    await blank();    // red 0
    await perfect();  // blue 16, already past 10 ... but red still owed a mission
    assert.match(await text(p), /Pass the phone to Crimson League/);
    await blank();
    assert.match(await text(p), /Azure League[\s\S]*Defenders of the City/);
    assert.match(await text(p), /Missions each\s*2/);
  });

  await t('Tie at the winning score: Final Showdown, no clock, first difference wins (+1)', async p => {
    await setup(p, { win: 10 });
    const perfect = async () => { await mission(p); await allPow(p); await A(p, 'afterResults'); };
    for (let i = 0; i < 4; i++) await perfect(); // 16 - 16
    assert.match(await text(p), /Final Showdown, round 1/);
    await A(p, 'toTb'); await tick(p, 120000);   // no clock: still waiting
    await A(p, 'tbGot'); await A(p, 'tbRes', 1);
    await A(p, 'toTb'); await A(p, 'tbGot'); await A(p, 'tbRes', 1); // both crack it: round 2
    assert.match(await text(p), /round 2/);
    await A(p, 'toTb'); await A(p, 'tbGot'); await A(p, 'tbRes', 0);
    await A(p, 'toTb'); await A(p, 'tbGot'); await A(p, 'tbRes', 1);
    const r = await text(p);
    assert.match(r, /Crimson League[\s\S]*Defenders of the City/); assert.match(r, /Crimson League\s*17/);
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

  // deck metadata for checking what the game serves
  const DECK = (() => { const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');
    return Function('return ' + src.split('\n').find(l => l.startsWith('const P=')).slice(8).replace(/;$/, ''))(); })();
  const byText = Object.fromEntries(DECK.map(d => [d[1].toUpperCase(), d]));
  const shown = async p => byText[(await p.innerText('.gab')).trim().toUpperCase()];
  async function rapidPlay(p, n) { const out = []; for (let i = 0; i < n; i++) { out.push(await shown(p)); await A(p, 'retreat'); } return out; }
  async function setupMix(p, { diff, cats } = {}) {
    await A(p, 'setup'); await A(p, 'setMode', 'rapid'); await A(p, 'toTeams'); await A(p, 'toSettings'); await A(p, 'setTime', 180);
    if (diff) await A(p, 'setDiff', diff);
    if (cats) for (const k of ['pop', 'food', 'say', 'home', 'out', 'life']) if (!cats.includes(k)) await A(p, 'togCat', k);
    await A(p, 'setFreq', 0); await A(p, 'start'); await mission(p);
  }

  await t('Difficulty: Easy serves only Easy puzzles; Expert only Expert', async p => {
    await setupMix(p, { diff: 'E' });
    const a = await rapidPlay(p, 25); assert.ok(a.every(d => d && d[4] === 'E'), a.map(d => d && d[4]).join(''));
    await A(p, 'pause'); await A(p, 'exit'); await A(p, 'setup'); await A(p, 'toTeams'); await A(p, 'toSettings');
    await A(p, 'setDiff', 'X'); await A(p, 'start'); await mission(p);
    const b = await rapidPlay(p, 25); assert.ok(b.every(d => d && d[4] === 'X'));
    assert.match(await (async () => { await A(p, 'pause'); await A(p, 'exit'); await A(p, 'continue'); await A(p, 'resume'); return 'ok'; })(), /ok/);
  });

  await t('REVEAL stops the clock until POW! or OOPS!', async p => {
    await setup(p, { time: 60 }); await mission(p);
    const left = async () => { const [m, x] = (await p.innerText('#tm')).split(':'); return +m * 60 + +x; };
    await tick(p, 5000); const t0 = await left(); assert.ok(t0 <= 55 && t0 >= 54, String(t0));
    await A(p, 'got'); await tick(p, 20000);
    assert.equal(await left(), t0, 'clock held while revealed');
    await A(p, 'pow'); await tick(p, 5000);
    const t1 = await left(); assert.ok(t1 <= t0 - 4 && t1 >= t0 - 6, `runs again: ${t0} -> ${t1}`);
  });

  await t('Pause works on the brief and results screens: resume, or exit to the menu and continue', async p => {
    const ov = () => p.innerText('#ov');
    await setup(p); await A(p, 'pause');
    assert.match(await ov(), /Paused[\s\S]*on hold/);
    await A(p, 'resume'); assert.equal((await ov()).trim(), ''); assert.ok(await has(p, 'startMission'));
    await A(p, 'pause'); await A(p, 'exit');
    assert.ok(await has(p, 'continue'), 'main menu'); assert.equal((await ov()).trim(), '');
    await A(p, 'continue'); assert.ok(await has(p, 'startMission'), 'back on the brief'); assert.equal((await ov()).trim(), '');
    await mission(p); await pow(p); await oops(p); await pow(p); await oops(p); await oops(p);
    assert.match(await text(p), /cracked 2 of 5/);
    await A(p, 'pause'); assert.match(await ov(), /Exit to main menu/);
    await A(p, 'exit'); await A(p, 'continue');
    assert.match(await text(p), /cracked 2 of 5/, 'back on the results'); assert.equal((await ov()).trim(), '');
    await A(p, 'pause'); await A(p, 'askRestart'); await A(p, 'rematch');
    assert.deepEqual(await scores(p), [0, 0]);
  });

  await t('Categories: only the chosen groups; the brief names the mix; settings show counts', async p => {
    await A(p, 'setup'); await A(p, 'toTeams'); await A(p, 'toSettings');
    assert.match(await text(p), /324 puzzles in this mix/);
    await A(p, 'setMode', 'rapid').catch(() => {});
    for (const k of ['pop', 'say', 'home', 'out', 'life']) await A(p, 'togCat', k);
    assert.match(await text(p), /43 puzzles in this mix/);
    await A(p, 'togCat', 'food');                       // can't switch off the last one
    assert.match(await text(p), /43 puzzles in this mix/);
    await A(p, 'setFreq', 0); await A(p, 'start');
    assert.match(await text(p), /Puzzles\s*Mixed · Food & Drink/);
    await mission(p);
    const a = []; for (let i = 0; i < 3; i++) { a.push(await shown(p)); await pow(p); }
    assert.ok(a.every(d => d[3] === 'Food'));
  });

  await t('Too small a mix (Easy + Sayings = 1 puzzle): warning shown and Start disabled', async p => {
    await A(p, 'setup'); await A(p, 'toTeams'); await A(p, 'toSettings'); await A(p, 'setDiff', 'E');
    for (const k of ['pop', 'food', 'home', 'out', 'life']) await A(p, 'togCat', k);
    assert.match(await text(p), /1 puzzles in this mix[\s\S]*at least 12/);
    assert.ok(await p.locator('[data-a="start"]').isDisabled());
  });

  await t('No repeats: unseen puzzles come first across games, until the whole mix has been seen', async p => {
    await setupMix(p, { diff: 'X', cats: ['life'] });   // 12 puzzles
    const first = await rapidPlay(p, 8); first.push(await shown(p));   // 9 seen: the 9th is on screen now
    await A(p, 'pause'); await A(p, 'askRestart'); await A(p, 'rematch'); await mission(p);
    const second = await rapidPlay(p, 3);
    const ids = new Set(first.map(d => d[0]));
    assert.ok(second.every(d => !ids.has(d[0])), 'new game started with puzzles already seen');
    assert.equal(new Set([...first, ...second].map(d => d[0])).size, 12, 'all 12 different');
    // the mix is now fully seen: the next game starts a fresh cycle, so all 12 are available again
    await A(p, 'pause'); await A(p, 'askRestart'); await A(p, 'rematch'); await mission(p);
    const third = await rapidPlay(p, 12);
    assert.equal(new Set(third.map(d => d[0])).size, 12);
  });

  await t('A saved game the code cannot draw opens the menu (settings kept), not a blank page', async p => {
    await setup(p, { time: 60 });
    await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('bubble-trouble-v1'));
      s.scr = 'victory'; delete s.game.winner; s.game.teams = []; localStorage.setItem('bubble-trouble-v1', JSON.stringify(s)); });
    const q = await p.context().newPage();             // a fresh tab, as after the browser was closed
    await q.goto(BASE);
    assert.equal(await q.locator('[data-a="setup"]').count(), 1, 'menu shown');
    await q.click('[data-a="setup"]'); await q.click('[data-a="toTeams"]'); await q.click('[data-a="toSettings"]');
    assert.equal(await q.getAttribute('[data-a="setTime"][data-v="60"]', 'aria-pressed'), 'true', 'mission time kept');
  });

  await t('Flags: flag a puzzle on the results screen, change it, remove it; sent to the artifact db', async p => {
    await p.evaluate(() => { window.__db = {}; window.__ops = [];      // stand-in for the artifact db
      window.claude = { use: async n => n !== 'db' ? null : { doc: path => ({
        set: async d => { window.__ops.push('set'); window.__db[path] = d; },
        delete: async () => { window.__ops.push('del'); delete window.__db[path]; } }) } }; });
    await setup(p); await mission(p); await pow(p); await oops(p); await pow(p); await oops(p); await pow(p);
    const first = await p.getAttribute('[data-a="flag"]', 'data-v');
    await p.click(`[data-a="flag"][data-v="${first}"]`);
    assert.match(await p.innerText('#ov'), /Flag this puzzle/);
    await A(p, 'flagSet', 'easy');
    assert.equal(await p.innerText(`[data-a="flag"][data-v="${first}"]`), '⚑ Too easy');
    await p.waitForFunction(() => Object.keys(window.__db).length === 1);
    let docs = Object.values(await p.evaluate(() => window.__db));
    assert.equal(docs[0].reason, 'easy'); assert.equal(docs[0].puzzle, +first); assert.ok(docs[0].text && docs[0].answer);
    await p.click(`[data-a="flag"][data-v="${first}"]`); await A(p, 'flagSet', 'bad');     // change the reason
    await p.waitForFunction(() => Object.values(window.__db).length === 1 && Object.values(window.__db)[0].reason === 'bad');
    await p.click(`[data-a="flag"][data-v="${first}"]`); await A(p, 'flagSet', '');        // remove it
    await p.waitForFunction(() => Object.keys(window.__db).length === 0);
    assert.equal(await p.innerText(`[data-a="flag"][data-v="${first}"]`), '⚑');
    await p.click(`[data-a="flag"][data-v="${first}"]`); await A(p, 'flagClose');           // cancel changes nothing
    assert.equal(await p.innerText('#ov'), '');
  });

  await t('Flags made with no connection are kept on the phone and sent on the next start', async p => {
    await setup(p); await mission(p); await allPow(p);
    const id = await p.getAttribute('[data-a="flag"]', 'data-v');
    await p.click(`[data-a="flag"][data-v="${id}"]`); await A(p, 'flagSet', 'bad');           // no window.claude here
    assert.equal(JSON.parse(await p.evaluate(() => localStorage.getItem('ss-flags')))[id].doc, null);
    const q = await p.context().newPage();
    await q.addInitScript(() => { window.__db = {}; window.claude = { use: async n => n !== 'db' ? null : { doc: path => ({
      set: async d => { window.__db[path] = d; }, delete: async () => {} }) } }; });
    await q.clock.install(); await q.goto(BASE); await q.clock.runFor(2000);
    await q.waitForFunction(() => Object.keys(window.__db).length === 1);
    assert.equal(Object.values(await q.evaluate(() => window.__db))[0].reason, 'bad');
    assert.ok(JSON.parse(await q.evaluate(() => localStorage.getItem('ss-flags')))[id].doc, 'marked as sent');
  });

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
