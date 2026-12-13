// Browser tests for the theme music. Needs: python3 -m http.server 8766. Run: node tests/music.e2e.js
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const BASE = process.env.BASE || 'http://localhost:8766/';
const wait = ms => new Promise(r => setTimeout(r, ms));
let ok = 0, n = 0;
// Track the one <audio> the game creates for the song.
const hook = () => {
  const P = HTMLMediaElement.prototype, play = P.play;
  P.play = function () { if (/heroic/.test(this.src)) window.__mus = this; return play.apply(this, arguments); };
  // the song's volume lives on a Web Audio gain node
  const C = window.AudioContext || window.webkitAudioContext;
  if (C) { const cg = C.prototype.createGain; C.prototype.createGain = function () { return (window.__gain = cg.apply(this, arguments)); }; }
};
const state = p => p.evaluate(() => { const a = window.__mus, g = window.__gain; return a ? { playing: !a.paused, vol: +(g ? g.gain.value : a.volume).toFixed(2), loop: a.loop } : null; });
const A = (p, a, v) => p.click(`[data-a="${a}"]${v != null ? `[data-v="${v}"]` : ''}`);
async function t(name, fn, args = ['--autoplay-policy=no-user-gesture-required']) {
  n++; const b = await chromium.launch({ args });
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage(), errs = [];
  p.on('pageerror', e => errs.push(e.message)); await p.addInitScript(hook);
  try { await fn(p); assert.deepEqual(errs, []); ok++; console.log('ok   ' + name); }
  catch (e) { console.log('FAIL ' + name + '\n     ' + e.message.split('\n')[0]); }
  await b.close();
}
(async () => {
  await t('starts as the intro hands over to the landing page, looping', async p => {
    await p.goto(BASE); await p.waitForSelector('.ssf');
    assert.equal(await state(p), null, 'silent during the intro');
    await p.waitForSelector('.ssf', { state: 'detached' }); await wait(900);
    const s = await state(p); assert.ok(s && s.playing && s.loop && s.vol > .3, JSON.stringify(s));
    assert.match(await p.innerText('#mus button'), /On/);
  });
  await t('plays through setup screens, fades out when a game starts, back on exit to menu and at victory', async p => {
    await p.goto(BASE); await p.click('.ssf-skip'); await wait(600);
    for (const a of ['how', 'back', 'setup', 'toTeams', 'toSettings']) { await A(p, a); assert.ok((await state(p)).playing, a); }
    await A(p, 'start'); await wait(500);
    const mid = await state(p); assert.ok(mid.playing && mid.vol > 0 && mid.vol < .4, 'still fading: ' + JSON.stringify(mid));
    await wait(1400);
    assert.equal((await state(p)).playing, false, 'mission brief: game is on');
    await A(p, 'startMission'); await p.waitForSelector('[data-a="got"]');
    assert.equal((await state(p)).playing, false); assert.ok(await p.locator('#mus').isHidden());
    await A(p, 'pause'); await A(p, 'exit'); await wait(900);
    assert.ok((await state(p)).playing, 'menu with a paused game');
    await A(p, 'continue'); await wait(1900); assert.equal((await state(p)).playing, false, 'back in the game');
  });
  await t('toggle turns it off and the choice is remembered', async p => {
    await p.goto(BASE); await p.click('.ssf-skip'); await wait(600);
    await p.click('#mus button'); await wait(700);
    assert.equal((await state(p)).playing, false); assert.match(await p.innerText('#mus button'), /Off/);
    await p.reload(); await wait(800);
    const s = await state(p); assert.ok(!s || !s.playing);
    await p.click('#mus button'); await wait(700); assert.ok((await state(p)).playing);
  });
  await t('browser autoplay block: no errors, starts with the first tap', async p => {
    await p.goto(BASE); await p.click('.ssf-skip'); await wait(400);
    await A(p, 'setup'); await wait(500);
    assert.ok((await state(p)).playing);
  }, []);
  // iPhone Safari: audio volume is read-only. The music must still stop in a game.
  const iosHook = () => { Object.defineProperty(HTMLMediaElement.prototype, 'volume', { get() { return 1; }, set() {}, configurable: true }); };
  await t('iPhone-style fixed volume: still stops when a game starts and stays stopped', async p => {
    await p.addInitScript(iosHook);
    await p.goto(BASE); await p.click('.ssf-skip'); await wait(600);
    assert.ok((await state(p)).playing);
    for (const a of ['setup', 'toTeams', 'toSettings', 'start']) await A(p, a);
    await wait(1900); assert.equal((await state(p)).playing, false, 'brief');
    await A(p, 'startMission'); await p.waitForSelector('[data-a="got"]'); await A(p, 'got'); await A(p, 'pow'); await wait(500);
    assert.equal((await state(p)).playing, false, 'mid-mission, after taps');
  });
  await t('starting a game straight after the first tap: a late play does not leak into the game', async p => {
    await p.addInitScript(() => { const P = HTMLMediaElement.prototype, play = P.play; P.play = function () { const r = play.apply(this, arguments); return new Promise(res => setTimeout(() => r.then(res, res), 700)); }; });
    await p.goto(BASE); await p.click('.ssf-skip');
    for (const a of ['setup', 'toTeams', 'toSettings', 'start', 'startMission']) await A(p, a);
    await wait(1500); const s = await state(p); assert.ok(!s || !s.playing, JSON.stringify(s));
  });
  await t('volume slider: sets the level live, 0 silences, and the level is remembered', async p => {
    await p.goto(BASE); await p.click('.ssf-skip'); await wait(900);
    const full = (await state(p)).vol; assert.ok(full > .3, String(full));
    const slide = v => p.evaluate(v => { const r = document.getElementById('vol'); r.value = v; r.dispatchEvent(new Event('input', { bubbles: true })); }, v);
    await slide(30); await wait(100);
    const low = (await state(p)).vol; assert.ok(low > .1 && low < full * .6, `30%: ${low}`);
    await slide(0); await wait(700); assert.equal((await state(p)).playing, false, '0 = silent');
    assert.match(await p.innerText('#mus button'), /Off/);
    await slide(50); await wait(700); assert.ok((await state(p)).playing, 'back on');
    await p.reload(); await wait(900);
    assert.equal(await p.inputValue('#vol'), '50');
    const s = await state(p); assert.ok(s.playing && Math.abs(s.vol - .325) < .03, JSON.stringify(s));
  });
  console.log(`\n${ok} of ${n}`); process.exit(ok === n ? 0 : 1);
})();
