// Browser tests for the encounter system, run against the real game.
// Needs a static server on the repo root:  python3 -m http.server 8766
// Then:  node tests/e2e.js   (BASE=http://... to point elsewhere)
// Encounters are forced by swapping SSEnc.encounter for one call; the card is
// still checked for eligibility, exactly as the engine would.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const BASE = process.env.BASE || 'http://localhost:8766/';
const SHOTS = process.env.SHOTS || '';
let pass = 0, fail = 0;
const wait = ms => new Promise(r => setTimeout(r, ms));

async function t(name, fn) {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, ...(fn.ctx || {}) });
  const p = await ctx.newPage(), errs = [];
  p.on('pageerror', e => errs.push(e.message));
  try {
    await p.goto(BASE); await p.evaluate(() => localStorage.clear()); await p.reload();
    await fn(p); assert.deepEqual(errs, [], 'page errors');
    pass++; console.log('ok   ' + name);
  } catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + (e.message || e).split('\n').slice(0, 6).join('\n     ')); }
  await b.close();
}
const A = (p, a, v) => p.click(`[data-a="${a}"]${v != null ? `[data-v="${v}"]` : ''}`);
const body = p => p.innerText('#app');
const score = async (p, i = 0) => +(await p.locator('.sc b').nth(i).innerText());
const clock = async p => { const [m, s] = (await p.innerText('#tm')).split(':'); return +m * 60 + +s; };
async function startGame(p, { mode = 'classic', freq = 0, tk = 0, time } = {}) {
  await A(p, 'setup'); await A(p, 'setMode', mode); await A(p, 'toTeams'); await A(p, 'toSettings');
  if (time) await A(p, 'setTime', time);
  await A(p, 'setFreq', freq); await A(p, 'setTk', tk); await A(p, 'start'); await A(p, 'startMission');
  await p.waitForSelector('[data-a="got"]', { timeout: 5000 });
}
// Make the next puzzle conclusion draw this card (if it is eligible for the next puzzle).
const force = (p, id) => p.evaluate(id => {
  const E = window.SSEnc, o = E.__o || (E.__o = E.encounter);
  window.__hit = null;
  E.encounter = (c) => { E.encounter = o; const k = E.card(id); window.__hit = E.isEligible(k, c); return window.__hit ? k : null; };
}, id);
const solve = async p => { await A(p, 'got'); await A(p, 'pow'); };
const miss = async p => { await A(p, 'got'); await A(p, 'oops'); };

(async () => {
  await t('settings: default Rare, choice persists across reload', async p => {
    await A(p, 'setup'); await A(p, 'toTeams'); await A(p, 'toSettings');
    assert.match(await p.innerText('[data-a="setFreq"][aria-pressed="true"]'), /Rare/);
    for (const l of ['Off', 'Rare', 'Occasional', 'Frequent', 'Chaotic']) assert.match(await body(p), new RegExp(l));
    await A(p, 'setFreq', 50); await A(p, 'menu').catch(() => {}); await p.reload();
    if (await p.locator('[data-a="setup"]').count()) { await A(p, 'setup'); await A(p, 'toTeams'); await A(p, 'toSettings'); }
    assert.match(await p.innerText('[data-a="setFreq"][aria-pressed="true"]'), /Chaotic/);
    await A(p, 'start');
    assert.match(await body(p), /Encounters\s*Chaotic/);
  });

  await t('Classic: Silencer takeover is skippable, clock paused during the card, Time Bomb runs out, steal phase carries no effect', async p => {
    await startGame(p, { tk: 1 });
    await force(p, 'bomb'); await solve(p);
    await p.waitForSelector('#tk'); await p.click('#tk');
    await p.waitForSelector('[data-a="encOk"]');
    const t1 = await body(p);
    assert.match(t1, /THE SILENCER STRIKES!/); assert.match(t1, /Time Bomb/); assert.match(t1, /ACCEPT THE CHALLENGE!/);
    const paused = +t1.match(/Clock paused at (\d+):(\d+)/).slice(1).reduce((m, s) => m * 60 + +s);
    await wait(2500);
    assert.equal(await p.innerText('#tk').catch(() => ''), '');
    await A(p, 'encOk');
    assert.equal(await score(p), 1);
    const c0 = await clock(p);
    assert.ok(paused - c0 <= 1, `clock moved during the card: ${paused} -> ${c0}`);
    assert.match(await p.innerText('.fx'), /Time Bomb/);
    assert.match(await p.innerText('#fxcd'), /💣 1?\ds/);
    // pausing freezes the bomb too
    await A(p, 'pause'); await wait(2500); await A(p, 'resume');
    assert.ok(+(await p.innerText('#fxcd')).match(/(\d+)s/)[1] >= 9, 'bomb kept ticking while paused');
    await p.waitForFunction(() => /Puzzle 3 of 5/.test(document.querySelector('#app').innerText), null, { timeout: 13000 });
    const c1 = await clock(p);
    assert.ok(c0 - c1 >= 9 && c0 - c1 <= 12, `main clock should keep running beside the bomb: ${c0} -> ${c1}`);
    assert.equal(await p.locator('.fx').count(), 0, 'effect cleared');
    assert.equal(await score(p), 1, 'no points for the bombed puzzle');
    await A(p, 'retreat'); await A(p, 'retreat'); await A(p, 'retreat');
    assert.match(await body(p), /4 puzzles up for grabs/);
    await A(p, 'toAmb');
    assert.equal(await p.locator('.fx').count(), 0);
    for (let i = 0; i < 4; i++) await A(p, 'ambOops');
    assert.match(await body(p), /Bomb went off/);
  });

  await t('Powerup: POWER SURGE! card in team colours, Double Impact doubles, no bonus on a miss', async p => {
    await startGame(p);
    await force(p, 'double'); await solve(p);
    const t1 = await body(p);
    assert.match(t1, /POWER SURGE!/); assert.match(t1, /Double Impact/); assert.match(t1, /POWER UP!/);
    assert.equal(await p.locator('.enc.surge img').count(), 1, 'team hero art');
    // the frame has a real width (iPhone Safari once collapsed it to a thin bar)
    const fr = await p.locator('.enc.surge .sil-art').boundingBox();
    assert.ok(fr.width > 120 && fr.width < fr.height, `art frame ${fr.width}x${fr.height}`);
    await A(p, 'encOk');
    assert.match(await p.innerText('.fx'), /Double Impact/);
    await solve(p);
    assert.equal(await score(p), 3);
    await miss(p); await miss(p);                // puzzles 3 and 4
    await force(p, 'double'); await A(p, 'got'); await A(p, 'oops');
    assert.equal(await p.locator('[data-a="encOk"]').count(), 0, 'Classic: no encounter after the last puzzle');
    await A(p, 'afterResults');
    assert.match(await body(p), /Pass the phone/);
  });

  await t('Double Impact on a missed puzzle scores nothing', async p => {
    await startGame(p, { mode: 'rapid' });
    await miss(p); await force(p, 'double'); await miss(p); await A(p, 'encOk'); await miss(p);
    assert.equal(await score(p), 0);
  });

  await t('Super Speed: +2 inside 5 s, normal points after, window closing does not end the puzzle', async p => {
    await startGame(p, { mode: 'rapid' });
    await force(p, 'speed'); await miss(p); await A(p, 'encOk');
    assert.match(await p.innerText('#fxcd'), /⚡ 5s/);
    await solve(p); assert.equal(await score(p), 3);
    await miss(p);
    await force(p, 'speed'); await miss(p); await A(p, 'encOk');
    await wait(6000);
    assert.match(await p.innerText('#fxcd'), /Bonus window closed/);
    assert.ok(await p.locator('[data-a="got"]').isVisible(), 'puzzle still open');
    await solve(p); assert.equal(await score(p), 4);
  });

  await t('No Escape: RETREAT! locked, REVEAL / OOPS! still work, unlocked next puzzle', async p => {
    await startGame(p, { mode: 'rapid' });
    await force(p, 'noescape'); await miss(p); await A(p, 'encOk');
    assert.equal(await p.locator('[data-a="retreat"]').count(), 0);
    assert.ok(await p.locator('button[disabled]', { hasText: 'NO ESCAPE' }).isVisible());
    await miss(p);
    assert.equal(await p.locator('[data-a="retreat"]').count(), 1);
  });

  await t('hint cards show correct, partial hints (checked against the revealed answer)', async p => {
    await startGame(p, { mode: 'rapid', time: 180 });
    const seen = {};
    for (let n = 0; n < 60 && Object.keys(seen).length < 5; n++) {
      const id = ['xray', 'mind', 'intel', 'tele', 'scan'].filter(k => !seen[k])[n % (5 - Object.keys(seen).length)];
      await force(p, id); await miss(p);
      if (!(await p.evaluate(() => window.__hit))) { continue; }
      await A(p, 'encOk');
      const hint = await p.innerText('.fx .hint');
      await A(p, 'got');
      const ans = (await p.innerText('.ans b')).trim();
      const W = ans.split(/\s+/);
      if (id === 'xray') assert.equal(hint, W.map(w => w.replace(/[^A-Za-z]/g, '')[0].toUpperCase()).join(' • '));
      if (id === 'tele') assert.equal(hint, W[0].toUpperCase());
      if (id === 'mind') assert.ok(W.map(w => w.toUpperCase()).includes(hint) && W.length > 1, hint + ' / ' + ans);
      if (id === 'scan') assert.ok(new RegExp('^' + hint.replace(/_/g, '[A-Z]').replace(/ /g, ' ') + '$', 'i').test(ans.toUpperCase()) && hint.includes('_'), hint + ' / ' + ans);
      if (id === 'intel') assert.ok(hint.length > 2 && hint.toUpperCase() !== ans.toUpperCase());
      assert.notEqual(hint.toUpperCase(), ans.toUpperCase());
      seen[id] = hint + '  <-  ' + ans;
      await A(p, 'oops');
      await A(p, 'got'); await A(p, 'oops'); // a puzzle with no forced card in between
    }
    assert.equal(Object.keys(seen).length, 5, JSON.stringify(seen));
    console.log('     ' + Object.entries(seen).map(([k, v]) => k + ': ' + v).join('\n     '));
  });

  await t('every honor Silencer card announces and shows its rule for one puzzle only', async p => {
    await startGame(p, { mode: 'rapid', time: 180 });
    for (const [id, name] of [['silent', 'Silent Treatment'], ['broken', 'Broken Record'], ['once', 'One and Done'], ['tongue', 'Tongue Tied'], ['barrier', 'Sound Barrier'], ['lone', 'Lone Hero'], ['muted', 'Muted Hero']]) {
      await force(p, id); await miss(p);
      assert.match(await body(p), new RegExp(name)); assert.match(await body(p), /Honor system/);
      await A(p, 'encOk');
      assert.match(await p.innerText('.fx'), new RegExp(name));
      assert.equal(await p.locator('#fxcd').count(), 0);
      await miss(p);
      assert.equal(await p.locator('.fx').count(), 0, name + ' lasted past its puzzle');
    }
  });

  await t('cleanup: exit to menu clears the effect; reload mid-announcement keeps the card and the clock paused', async p => {
    await startGame(p, { mode: 'rapid' });
    await force(p, 'xray'); await miss(p);
    if (!(await p.evaluate(() => window.__hit))) { await force(p, 'double'); await miss(p); }
    await p.reload();
    await p.waitForSelector('[data-a="encOk"]');
    assert.match(await body(p), /POWER SURGE!/);
    await A(p, 'resume').catch(() => {});
    await A(p, 'encOk');
    assert.equal(await p.locator('.fx').count(), 1);
    await A(p, 'pause'); await A(p, 'exit'); await A(p, 'continue');
    assert.equal(await p.locator('.fx').count(), 0);
    await A(p, 'resume');
    await A(p, 'pause'); await A(p, 'askRestart'); await A(p, 'rematch');
    assert.match(await body(p), /Mission 1/);
  });

  await t('real roll: Chaotic, both modes, several turns, never two encounters in a row, no stray effects', async p => {
    for (const mode of ['classic', 'rapid']) {
      await p.evaluate(() => localStorage.clear()); await p.reload();
      await startGame(p, { mode, freq: 50, time: 30 });
      let prev = false, enc = 0, puzzles = 0;
      for (let k = 0; k < 400 && puzzles < 60; k++) {
        const txt = await body(p);
        if (await p.locator('[data-a="encOk"]').count()) { assert.ok(!prev, 'consecutive encounters'); prev = true; enc++; await A(p, 'encOk'); continue; }
        if (await p.locator('[data-a="got"]').count()) {
          puzzles++; if (!(await p.locator('.fx').count())) prev = false;
          if (Math.random() < .5 && await p.locator('[data-a="retreat"]').count()) await A(p, 'retreat'); else { await A(p, 'got'); await A(p, Math.random() < .5 ? 'pow' : 'oops'); }
          continue;
        }
        const btn = await p.$('[data-a="startMission"],[data-a="toBrief"],[data-a="toAmb"],[data-a="ambGot"],[data-a="afterResults"],[data-a="toTb"],[data-a="tbGot"],[data-a="tbRes"],[data-a="ambOops"]');
        if (!btn) { await wait(300); continue; }
        await btn.click(); await wait(50);
        if (await p.locator('.big').count()) { await p.waitForSelector('[data-a="got"]', { timeout: 5000 }); prev = false; }
      }
      assert.ok(enc > 3, `${mode}: only ${enc} encounters in ${puzzles} puzzles at 50%`);
      console.log(`     ${mode}: ${enc} encounters over ${puzzles} puzzles`);
    }
  });

  await t('reduced motion + takeover off: Silencer card still appears, no flicker overlay', Object.assign(async p => {
    await startGame(p, { tk: 0 });
    await force(p, 'silent'); await solve(p);
    assert.equal(await p.locator('#tk').count(), 0);
    assert.match(await body(p), /THE SILENCER STRIKES!/);
    if (SHOTS) await p.screenshot({ path: SHOTS + '/sil.png' });
    await A(p, 'encOk');
    await force(p, 'tele'); await solve(p);
    if (await p.locator('[data-a="encOk"]').count()) {
      if (SHOTS) await p.screenshot({ path: SHOTS + '/surge.png' });
      await A(p, 'encOk'); if (SHOTS) await p.screenshot({ path: SHOTS + '/strip.png' });
    }
  }, { ctx: { reducedMotion: 'reduce' } }));

  await t('Time Bomb on a phone: strip and countdown fit without covering the puzzle or buttons', Object.assign(async p => {
    await startGame(p, { mode: 'rapid' });
    await force(p, 'bomb'); await miss(p); await A(p, 'encOk');
    if (SHOTS) await p.screenshot({ path: SHOTS + '/bomb.png' });
    const box = async s => p.locator(s).first().boundingBox();
    const fx = await box('.fx'), bub = await box('.bubble'), got = await box('[data-a="got"]'), tm = await box('#tm');
    assert.ok(fx.y >= tm.y + tm.height - 1 && fx.y + fx.height <= bub.y + 1, 'strip sits between clock and puzzle');
    assert.ok(got.y + got.height <= 844 + 1, 'buttons on screen');
    assert.ok(fx.x >= 0 && fx.x + fx.width <= 390);
  }, { ctx: { viewport: { width: 360, height: 740 } } }));

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
