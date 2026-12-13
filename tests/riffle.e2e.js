// Riffle transitions: plays over the new screen when on and pages are built; skipped when off.
const { chromium } = require('playwright');
const assert = require('assert');
const URL = process.env.URL || 'http://localhost:8766/index.html';
(async () => {
  const b = await chromium.launch(); let pass = 0, fail = 0;
  async function t(name, fn) { const c = await b.newContext({ viewport: { width: 390, height: 844 } });
    const p = await c.newPage(); await p.addInitScript(() => sessionStorage.setItem('ss-intro', '1'));
    try { await fn(p); pass++; console.log('ok', name); } catch (e) { fail++; console.log('FAIL', name, e.message); } await c.close(); }
  async function toSettings(p) {
    await p.goto(URL); await p.click('[data-a="setup"]');
    await p.waitForFunction(() => SSFlip.isReady(), null, { timeout: 15000 });
    while (!(await p.$('[data-a="start"]'))) { const n = await p.$('[data-a="next"],[data-a="toTeams"],[data-a="toSettings"],[data-a="go"]');
      if (!n) break; await n.click(); }
  }
  const flipOn = p => p.evaluate(() => !!document.querySelector('.ssf'));
  await t('riffle plays when starting a game', async p => {
    await toSettings(p); assert(await p.$('[data-a="start"]'), 'reached settings');
    await p.click('[data-a="start"]'); await p.waitForTimeout(100);
    assert(await flipOn(p), 'flip overlay present'); await p.waitForTimeout(1200);
    assert(!(await flipOn(p)), 'overlay gone'); });
  await t('riffle skipped when turned off', async p => {
    await toSettings(p); await p.click('[data-a="setRiffle"][data-v="0"]');
    await p.click('[data-a="start"]'); await p.waitForTimeout(100);
    assert(!(await flipOn(p)), 'no overlay'); });
  await b.close(); console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
