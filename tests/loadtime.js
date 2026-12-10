// Measures first-visit loading on throttled phone networks: when the intro can
// start, when the landing page is fully shown, and how much is downloaded.
// Needs: python3 -m http.server 8766.  Run: node tests/loadtime.js
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8766/';
const NETS = { '4G': { down: 9e6, up: 3e6, rtt: 85 }, 'Slow 3G-ish': { down: 1.6e6, up: 750e3, rtt: 300 } };
(async () => {
  for (const [name, n] of Object.entries(NETS)) {
    const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 390, height: 844 } }), p = await ctx.newPage();
    const cdp = await ctx.newCDPSession(p);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: n.rtt, downloadThroughput: n.down / 8, uploadThroughput: n.up / 8 });
    let bytes = 0; const log = [];
    cdp.on('Network.loadingFinished', e => { bytes += e.encodedDataLength; });
    cdp.on('Network.responseReceived', e => log.push(e.response.url.replace(BASE, '')));
    const t0 = Date.now();
    await p.goto(BASE, { waitUntil: 'commit' });
    const r = { net: name };
    await p.waitForSelector('#app button', { timeout: 60000 }); r.firstButtons = Date.now() - t0;
    try { await p.waitForSelector('.ssf:not(.loading)', { timeout: 8000 }); r.introStart = Date.now() - t0; } catch (e) { r.introStart = 'skipped (slow)'; }
    await p.waitForSelector('.ssf', { state: 'detached', timeout: 20000 }).catch(() => {});
    await p.waitForFunction(() => { const i = document.querySelector('.land-art img'); return i && i.complete && i.naturalWidth; }, null, { timeout: 60000 });
    r.landingReady = Date.now() - t0; r.mbAtLanding = +(bytes / 1e6).toFixed(2);
    await p.waitForTimeout(5000); r.mbAfter5s = +(bytes / 1e6).toFixed(2);
    console.log(JSON.stringify(r));
    if (process.env.VERBOSE) console.log('  ' + log.join('\n  '));
    await b.close();
  }
})();
