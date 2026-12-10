/* Super Speech: comic-book page-flip component.
 *
 * SSFlip.play(options) riffles a vintage comic open from right to left, page
 * by page, speeding up as it goes, and can finish on the yellow starburst
 * logo reveal. Pages are composed once on canvas from the game's own art
 * (panels, Ben-Day dots, aged paper, bubbles, action words), then each page
 * is cut into vertical strips that bend in 3D so the paper curls as it turns.
 *
 *   SSFlip.play()                                   full intro, about 3 s
 *   SSFlip.play({count:4, duration:650, finale:false, cover:false})
 *                                                   quick riffle for a transition
 *   SSFlip.preload()                                build pages ahead of time
 *
 * Options: count (pages to turn), duration (ms for the page turns), cover
 * (open the stiff cover first), finale (starburst + logo), tagline, skippable,
 * reducedMotion (default: the user's setting), parent, loadTimeout, onDone.
 * play() returns {skip(), el}. Nothing here depends on the game's code.
 */
(function (root) {
  'use strict';
  const doc = root.document;
  const PW = 640, PH = 960;
  const INK = '#19171F';
  const THEMES = {
    blue:   { ink: '#1f5fbf', light: '#7fa6e6', pop: '#f6c026', paper: '#ece3c8' },
    red:    { ink: '#d7262e', light: '#f08a7e', pop: '#f6c026', paper: '#efe1c3' },
    purple: { ink: '#51277D', light: '#9a6cc4', pop: '#c8f04a', paper: '#e6dcc6', dark: true }
  };

  /* ---------- page designs (data) ----------
     Rects are [x, y, w, h] as fractions of the page. A panel shows an image
     (cover-cropped around fx/fy) or speed lines; bubbles, captions and action
     words sit on top. Add, remove or reorder pages freely. */
  const PAGES = [
    { theme: 'blue', panels: [
        { r: [.04, .04, .92, .52], img: 'team-blue.jpg', fy: .2 },
        { r: [.04, .585, .44, .375], img: 'h/b-winged-runner.jpg', fy: .25 },
        { r: [.52, .585, .44, .375], lines: true, word: 'ZOOM!' }],
      caption: { r: [.06, .06, .5], text: 'Meanwhile, high above the city…' },
      bubbles: [{ c: [.7, .47], s: [.22, .06], text: 'Hero League,\nassemble!', tail: [.62, .38] }] },
    { theme: 'red', panels: [
        { r: [.04, .04, .92, .3], img: 'team-red.jpg', fy: .12 },
        { r: [.04, .365, .44, .595], img: 'h/r-aviator.jpg', fy: .2 },
        { r: [.52, .365, .44, .28], img: 'h/r-gadget.jpg', fy: .18 },
        { r: [.52, .67, .44, .29], lines: true, word: 'POW!' }],
      bubbles: [{ c: [.26, .45], s: [.19, .058], text: 'Pee suck\nache?!', tail: [.3, .54] }] },
    { theme: 'purple', panels: [
        { r: [.04, .04, .92, .62], img: 'silencer.jpg', fy: .2 },
        { r: [.04, .685, .92, .275], lines: true, word: 'SHHH!' }],
      bubbles: [{ c: [.68, .14], s: [.25, .07], text: 'Your words\nare MINE!', tail: [.55, .25], dark: true }] },
    { theme: 'blue', panels: [
        { r: [.04, .04, .55, .45], img: 'h/b-goggles-reach.jpg', fy: .2 },
        { r: [.615, .04, .345, .45], lines: true, word: 'WHAM!' },
        { r: [.04, .515, .92, .445], img: 'team-blue.jpg', fy: .62 }],
      bubbles: [{ c: [.3, .6], s: [.2, .055], text: 'Know eye\ndeer!', tail: [.38, .68] }] },
    { theme: 'red', panels: [
        { r: [.04, .04, .92, .45], img: 'h/r-hooded-crouch.jpg', fy: .3 },
        { r: [.04, .515, .44, .445], img: 'team-red.jpg', fy: .7 },
        { r: [.52, .515, .44, .445], lines: true, word: 'BAM!' }],
      caption: { r: [.06, .06, .45], text: 'The Red League strikes back!' } },
    { theme: 'purple', panels: [
        { r: [.04, .04, .44, .6], img: 'silencer-ray.jpg', fy: .1 },
        { r: [.52, .04, .44, .3], lines: true, word: 'ZZZAP!' },
        { r: [.52, .365, .44, .275], img: 'silencer-shh.jpg', fy: .08 },
        { r: [.04, .665, .92, .295], img: 'teams.jpg', fy: .4, tint: true }],
      bubbles: [{ c: [.5, .75], s: [.24, .055], text: 'BLAH BLAH BLAH!', tail: [.42, .84], dark: true }] },
    { theme: 'blue', panels: [
        { r: [.04, .04, .92, .36], img: 'h/b-winged-runner.jpg', fy: .35 },
        { r: [.04, .425, .44, .535], img: 'team-blue.jpg', fy: .35 },
        { r: [.52, .425, .44, .535], lines: true, word: 'KAPOW!' }] },
    { theme: 'red', panels: [
        { r: [.04, .04, .44, .55], img: 'h/r-gadget.jpg', fy: .3 },
        { r: [.52, .04, .44, .55], img: 'h/r-aviator.jpg', fy: .45 },
        { r: [.04, .615, .92, .345], lines: true, word: 'BOOM!' }],
      bubbles: [{ c: [.72, .1], s: [.2, .05], text: 'Crack it!', tail: [.66, .18] }] },
    { theme: 'purple', panels: [
        { r: [.04, .04, .92, .92], img: 'silencer-shh.jpg', fy: .1 }],
      words: [{ c: [.7, .78], size: 120, text: 'SHHH!', rot: -10 }] },
    { theme: 'red', panels: [
        { r: [.04, .04, .92, .6], img: 'teams.jpg', fy: .35 },
        { r: [.04, .665, .44, .295], img: 'h/b-goggles-reach.jpg', fy: .25 },
        { r: [.52, .665, .44, .295], img: 'h/r-hooded-crouch.jpg', fy: .35 }],
      words: [{ c: [.5, .58], size: 110, text: 'POW!', rot: -6 }] }
  ];
  const COVER = { img: 'silencer.jpg', insets: ['h/b-goggles-reach.jpg', 'h/r-aviator.jpg'] };

  /* ---------- sound ----------
     One small sprite of real page sounds: a heavier swish for the stiff cover
     and six single-page flicks, rotated and slightly re-pitched so a fast
     riffle never sounds like one sample on repeat. Offsets are [start, length]
     in seconds. Each flick is scheduled on the audio clock at its page turn,
     so it stays in sync however fast the pages go. Browsers block sound until
     the player has tapped or pressed a key, so a first visit may be silent;
     any tap during the riffle switches the sound on for the rest of it. */
  const SOUND = { src: 'sfx/page-flip.mp3', cover: [0, .7], flips: [[.75, .32], [1.12, .3], [1.47, .28], [1.8, .26], [2.11, .27], [2.43, .27]] };
  let actx = null, sfxBuf = null, sfxLoad = null;
  function audio() {
    if (!actx) { const C = root.AudioContext || root.webkitAudioContext; if (!C) return null; try { actx = new C(); } catch (e) { return null; } }
    return actx;
  }
  function loadSound() {
    if (sfxLoad) return sfxLoad;
    const ctx = audio(); if (!ctx || !root.fetch) return (sfxLoad = Promise.resolve(null));
    sfxLoad = fetch(SOUND.src).then(r => r.ok ? r.arrayBuffer() : null)
      .then(b => b && new Promise((res, rej) => { const p = ctx.decodeAudioData(b, res, rej); if (p && p.then) p.then(res, rej); }))
      .then(buf => (sfxBuf = buf), () => null);
    return sfxLoad;
  }
  const images = () => [...new Set([...PAGES.flatMap(p => p.panels.map(x => x.img).filter(Boolean)), COVER.img, ...COVER.insets])];

  /* ---------- canvas drawing ---------- */
  const rnd = seed => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const patternCache = {};
  function dotPattern(ctx, color, step, r) {
    const k = color + step + r;
    if (!patternCache[k]) {
      const c = doc.createElement('canvas'), h = Math.round(step * 1.732);
      c.width = step; c.height = h;
      const x = c.getContext('2d'); x.fillStyle = color;
      for (const [px, py] of [[0, 0], [step, 0], [0, h], [step, h], [step / 2, h / 2]]) { x.beginPath(); x.arc(px, py, r, 0, 7); x.fill(); }
      patternCache[k] = c;
    }
    return ctx.createPattern(patternCache[k], 'repeat');
  }
  function paper(ctx, t, seed) {
    const R = rnd(seed);
    ctx.fillStyle = t.paper; ctx.fillRect(0, 0, PW, PH);
    ctx.globalAlpha = .22; ctx.fillStyle = dotPattern(ctx, t.light, 11, 2.2); ctx.fillRect(0, 0, PW, PH); ctx.globalAlpha = 1;
    for (let i = 0; i < 6; i++) { // coffee-yellow stains
      const x = R() * PW, y = R() * PH, r = 60 + R() * 160, g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(170,120,40,.10)'); g.addColorStop(1, 'rgba(170,120,40,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, PW, PH);
    }
    ctx.fillStyle = 'rgba(70,50,20,.18)';
    for (let i = 0; i < 380; i++) { ctx.fillRect(R() * PW, R() * PH, 1 + R() * 1.5, 1 + R() * 1.5); }
  }
  function age(ctx) { // yellowed edges, applied last so it covers ink too
    const g = ctx.createRadialGradient(PW / 2, PH / 2, PH * .3, PW / 2, PH / 2, PH * .72);
    g.addColorStop(0, 'rgba(150,100,30,0)'); g.addColorStop(1, 'rgba(150,100,30,.32)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, PW, PH);
    ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = 'rgba(243,226,189,.35)'; ctx.fillRect(0, 0, PW, PH);
    ctx.globalCompositeOperation = 'source-over';
  }
  function cover(ctx, img, x, y, w, h, fx, fy) {
    const s = Math.max(w / img.naturalWidth, h / img.naturalHeight), sw = w / s, sh = h / s;
    ctx.drawImage(img, (img.naturalWidth - sw) * (fx == null ? .5 : fx), (img.naturalHeight - sh) * (fy == null ? .3 : fy), sw, sh, x, y, w, h);
  }
  function burstPath(ctx, cx, cy, r1, r2, n, R) {
    ctx.beginPath();
    for (let i = 0; i < n * 2; i++) {
      const a = Math.PI * i / n - Math.PI / 2, r = i % 2 ? r2 * (.85 + R() * .3) : r1 * (.9 + R() * .2);
      ctx[i ? 'lineTo' : 'moveTo'](cx + r * Math.cos(a), cy + r * Math.sin(a) * .82);
    }
    ctx.closePath();
  }
  function word(ctx, cx, cy, size, text, fill, rot, burstCol, R) {
    ctx.save(); ctx.translate(cx, cy); ctx.rotate((rot || 0) * Math.PI / 180);
    ctx.font = `${size}px Bangers, Impact, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width;
    if (burstCol) { burstPath(ctx, 0, 0, w * .78 + 20, w * .5 + 10, 13, R); ctx.fillStyle = burstCol; ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = INK; ctx.stroke(); }
    ctx.lineJoin = 'round';
    ctx.fillStyle = INK; ctx.fillText(text, size * .06, size * .07);           // drop shadow
    ctx.lineWidth = size * .13; ctx.strokeStyle = INK; ctx.strokeText(text, 0, 0);
    ctx.fillStyle = fill; ctx.fillText(text, 0, 0);
    ctx.restore();
  }
  function bubble(ctx, b, t) {
    const cx = b.c[0] * PW, cy = b.c[1] * PH, rx = b.s[0] * PW, ry = b.s[1] * PH * 1.5, tx = b.tail[0] * PW, ty = b.tail[1] * PH;
    const a = Math.atan2(ty - cy, tx - cx), d = .28;
    const p1 = [cx + rx * Math.cos(a - d), cy + ry * Math.sin(a - d)], p2 = [cx + rx * Math.cos(a + d), cy + ry * Math.sin(a + d)];
    const fill = b.dark ? INK : '#fffaf0', ink = b.dark ? t.light : INK;
    ctx.lineWidth = 5; ctx.lineJoin = 'round'; ctx.strokeStyle = INK; ctx.fillStyle = fill;
    ctx.beginPath(); ctx.moveTo(...p1); ctx.lineTo(tx, ty); ctx.lineTo(...p2); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, 7); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(...p1); ctx.lineTo(tx, ty); ctx.lineTo(...p2); ctx.closePath(); ctx.fill();
    const lines = b.text.split('\n'), fs = Math.min(34, ry * 1.5 / lines.length);
    ctx.fillStyle = b.dark ? '#fff' : ink; ctx.font = `${fs}px Bangers, Impact, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    lines.forEach((l, i) => ctx.fillText(l.toUpperCase(), cx, cy + (i - (lines.length - 1) / 2) * fs * 1.05));
  }
  function caption(ctx, c) {
    const x = c.r[0] * PW, y = c.r[1] * PH, w = c.r[2] * PW;
    ctx.font = '700 20px "Comic Neue", "Comic Sans MS", sans-serif';
    const words = c.text.toUpperCase().split(' '), lines = [''];
    for (const wd of words) { const t = (lines[lines.length - 1] + ' ' + wd).trim(); if (ctx.measureText(t).width > w - 20) lines.push(wd); else lines[lines.length - 1] = t; }
    const h = lines.length * 23 + 14;
    ctx.fillStyle = '#f6c026'; ctx.fillRect(x, y, w, h); ctx.lineWidth = 4; ctx.strokeStyle = INK; ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = INK; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    lines.forEach((l, i) => ctx.fillText(l, x + 10, y + 8 + i * 23));
  }
  function speedLines(ctx, x, y, w, h, t, R) {
    ctx.fillStyle = t.dark ? INK : t.ink; ctx.fillRect(x, y, w, h);
    const cx = x + w / 2, cy = y + h / 2, L = Math.hypot(w, h);
    for (let i = 0; i < 46; i++) {
      const a = (i / 46) * Math.PI * 2 + R() * .05, s = .025 + R() * .03;
      ctx.fillStyle = i % 2 ? (t.dark ? t.ink : t.light) : t.pop;
      ctx.globalAlpha = i % 2 ? .7 : .9;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + L * Math.cos(a - s), cy + L * Math.sin(a - s)); ctx.lineTo(cx + L * Math.cos(a + s), cy + L * Math.sin(a + s)); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  function drawPage(ctx, p, imgs, seed) {
    const t = THEMES[p.theme], R = rnd(seed);
    paper(ctx, t, seed);
    for (const pn of p.panels) {
      const [x, y, w, h] = [pn.r[0] * PW, pn.r[1] * PH, pn.r[2] * PW, pn.r[3] * PH];
      ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
      if (pn.img && imgs[pn.img]) {
        cover(ctx, imgs[pn.img], x, y, w, h, pn.fx, pn.fy);
        if (pn.tint) { ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = t.light; ctx.globalAlpha = .55; ctx.fillRect(x, y, w, h); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; }
      } else speedLines(ctx, x, y, w, h, t, R);
      ctx.globalCompositeOperation = 'multiply'; ctx.globalAlpha = .28; // Ben-Day dots printed over the art
      ctx.fillStyle = dotPattern(ctx, t.ink, 7, 1.6); ctx.fillRect(x, y, w, h);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      ctx.restore();
      if (pn.word) word(ctx, x + w / 2, y + h / 2, Math.min(w, h) * .36, pn.word, t.dark ? t.pop : '#fff', -8 + R() * 10, t.dark ? t.ink : t.pop, R);
      ctx.lineWidth = 7; ctx.strokeStyle = INK; ctx.strokeRect(x, y, w, h);
    }
    (p.bubbles || []).forEach(b => bubble(ctx, b, t));
    if (p.caption) caption(ctx, p.caption);
    (p.words || []).forEach(wd => word(ctx, wd.c[0] * PW, wd.c[1] * PH, wd.size, wd.text, t.dark ? t.pop : '#fff', wd.rot, t.dark ? t.ink : t.pop, R));
    age(ctx);
  }
  function drawCover(ctx, imgs) {
    const t = THEMES.purple, R = rnd(99);
    ctx.fillStyle = '#f6c026'; ctx.fillRect(0, 0, PW, PH);
    ctx.save(); ctx.beginPath(); ctx.rect(0, 190, PW, PH - 190); ctx.clip();
    speedLines(ctx, 0, 190, PW, PH - 190, t, R);
    if (imgs[COVER.img]) cover(ctx, imgs[COVER.img], 70, 230, PW - 140, PH - 300, .5, .15);
    ctx.globalCompositeOperation = 'multiply'; ctx.globalAlpha = .25; ctx.fillStyle = dotPattern(ctx, t.ink, 7, 1.6); ctx.fillRect(0, 190, PW, PH); ctx.restore();
    ctx.lineWidth = 6; ctx.strokeStyle = INK; ctx.strokeRect(70, 230, PW - 140, PH - 300);
    COVER.insets.forEach((src, i) => {
      const cx = i ? PW - 105 : 105, cy = PH - 150;
      ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, 78, 0, 7); ctx.clip();
      if (imgs[src]) cover(ctx, imgs[src], cx - 78, cy - 78, 156, 156, .5, .12);
      ctx.restore(); ctx.beginPath(); ctx.arc(cx, cy, 78, 0, 7); ctx.lineWidth = 7; ctx.strokeStyle = i ? '#d7262e' : '#1f5fbf'; ctx.stroke();
      ctx.lineWidth = 3; ctx.strokeStyle = INK; ctx.beginPath(); ctx.arc(cx, cy, 82, 0, 7); ctx.stroke();
    });
    // masthead: the game's red/blue Bangers logo
    ctx.save(); ctx.translate(PW / 2 + 20, 95); ctx.rotate(-.06);
    ctx.font = '112px Bangers, Impact, sans-serif'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    const a = 'SUPER ', b = 'SPEECH', wa = ctx.measureText(a).width, wb = ctx.measureText(b).width, x0 = -(wa + wb) / 2;
    [[a, x0, '#d7262e'], [b, x0 + wa, '#1f5fbf']].forEach(([s, x, c]) => {
      ctx.textAlign = 'left'; ctx.fillStyle = INK; ctx.fillText(s, x + 7, 7); ctx.lineWidth = 12; ctx.strokeStyle = INK; ctx.strokeText(s, x, 0); ctx.fillStyle = c; ctx.fillText(s, x, 0);
    });
    ctx.restore();
    ctx.fillStyle = '#fffaf0'; ctx.fillRect(16, 16, 78, 70); ctx.lineWidth = 4; ctx.strokeStyle = INK; ctx.strokeRect(16, 16, 78, 70);
    ctx.fillStyle = INK; ctx.textAlign = 'center'; ctx.font = '22px Bangers, Impact'; ctx.fillText('No. 1', 55, 40); ctx.font = '30px Bangers, Impact'; ctx.fillText('10¢', 55, 70);
    word(ctx, PW / 2, PH - 48, 52, 'THE SILENCER STRIKES!', '#fff', -2, null, R);
    age(ctx);
  }
  function drawInside(ctx) {
    paper(ctx, THEMES.blue, 7);
    ctx.lineWidth = 6; ctx.strokeStyle = INK; ctx.strokeRect(60, 140, PW - 120, PH - 280);
    ctx.fillStyle = INK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '64px Bangers, Impact'; ctx.fillText('BE A HERO!', PW / 2, 250);
    ctx.font = '700 26px "Comic Neue", "Comic Sans MS", sans-serif';
    ['Crack scrambled phrases', 'with your Hero League!', '', 'Read it out loud.', 'Again. And again.', '', 'Only 10¢ a mission!'].forEach((l, i) => ctx.fillText(l, PW / 2, 350 + i * 44));
    word(ctx, PW / 2, PH - 200, 70, 'POW!', '#fff', -6, '#d7262e', rnd(3));
    age(ctx);
  }

  /* ---------- asset build (once) ---------- */
  let built = null;
  function loadImg(src) {
    return new Promise(res => { const i = new Image(); i.decoding = 'async'; i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
  }
  const toURL = c => new Promise((res, rej) => { try { c.toBlob(b => b ? res(URL.createObjectURL(b)) : rej(new Error('blob')), 'image/jpeg', .86); } catch (e) { rej(e); } });
  function preload() {
    if (built) return built;
    built = (async () => {
      const fonts = doc.fonts ? Promise.race([Promise.all(['64px Bangers', '700 20px "Comic Neue"'].map(f => doc.fonts.load(f))), new Promise(r => setTimeout(r, 1200))]) : null;
      loadSound();
      const list = images(), loaded = await Promise.all(list.map(loadImg));
      await fonts;
      const imgs = {}; list.forEach((s, i) => { if (loaded[i]) imgs[s] = loaded[i]; });
      const make = fn => { const c = doc.createElement('canvas'); c.width = PW; c.height = PH; fn(c.getContext('2d')); return toURL(c); };
      const urls = { cover: await make(c => drawCover(c, imgs)), inside: await make(drawInside), pages: [] };
      for (let i = 0; i < PAGES.length; i++) urls.pages.push(await make(c => drawPage(c, PAGES[i], imgs, i * 31 + 5)));
      await Promise.all([urls.cover, urls.inside, ...urls.pages].map(u => { const i = new Image(); i.src = u; return i.decode ? i.decode().catch(() => {}) : null; }));
      return urls;
    })();
    built.catch(() => { built = null; });
    return built;
  }

  /* ---------- styles ---------- */
  const CSS = `
.ssf{position:fixed;inset:0;z-index:1000;overflow:hidden;background:#231c29 radial-gradient(ellipse at 50% 42%,#4b3a55 0,#1b161f 72%);touch-action:none;-webkit-user-select:none;user-select:none}
.ssf::before{content:'';position:absolute;inset:0;background:radial-gradient(rgba(255,255,255,.05) 28%,transparent 31%) 0 0/9px 9px;pointer-events:none}
.ssf-cam{position:absolute;inset:0;transform-origin:50% 50%}
.ssf-book{position:absolute;left:var(--x);top:var(--y);width:var(--w);height:var(--h)}
.ssf-base{position:absolute;left:0;top:0;width:100%;height:100%;background-size:100% 100%;box-shadow:0 18px 40px rgba(0,0,0,.55)}
.ssf-base::after{content:'';position:absolute;inset:0;background:linear-gradient(90deg,rgba(40,25,10,.35),rgba(40,25,10,0) 9%)}
.ssf-edge{position:absolute;top:2px;bottom:2px;width:var(--n,0px);background:repeating-linear-gradient(90deg,#efe5cb 0 1px,#b7a37a 1px 2px);box-shadow:0 18px 30px rgba(0,0,0,.4)}
.ssf-edge.r{left:100%;border-radius:0 3px 3px 0}.ssf-edge.l{right:100%;border-radius:3px 0 0 3px}
.ssf-leaf{position:absolute;left:0;top:0;width:100%;height:100%;perspective:var(--p);perspective-origin:var(--po) 50%;pointer-events:none}
.ssf-s{position:absolute;left:0;top:0;width:var(--sw);height:100%;transform-style:preserve-3d;transform-origin:0 50%}
.ssf-s .ssf-s{left:100%}
.ssf-f{position:absolute;top:0;left:0;bottom:0;width:calc(var(--sw) + 1px);-webkit-backface-visibility:hidden;backface-visibility:hidden;background-repeat:no-repeat;background-size:var(--w) var(--h)}
.ssf-f.b{transform:rotateY(180deg)}
.ssf-f i{position:absolute;inset:0;background:#120c06;opacity:0}
.ssf-s.last>.ssf-f.a{box-shadow:inset -2px 0 0 #d8c9a2}
.ssf-cast{position:absolute;top:0;height:100%;width:100%;opacity:0;pointer-events:none;z-index:150}
.ssf-fin{position:absolute;inset:0;display:grid;place-items:center;pointer-events:none;visibility:hidden}
.ssf-fin>*{grid-area:1/1}.ssf-burst,.ssf-title{position:relative}
.ssf-rays{position:absolute;left:50%;top:50%;margin:-120vmax 0 0 -120vmax;width:240vmax;height:240vmax;background:repeating-conic-gradient(#f6c026 0 5deg,#ffd955 5deg 10deg);opacity:0}
.ssf-flash{position:fixed;inset:0;background:#fffaf0;opacity:0}
.ssf-dots{position:fixed;inset:0;background:radial-gradient(rgba(215,38,46,.22) 30%,transparent 33%) 0 0/14px 14px;opacity:0}
.ssf-burst{--bw:min(150vw,118vh,980px);position:absolute!important;width:var(--bw);left:calc(50% - var(--bw) / 2);top:calc(50% - var(--bw) * .39);opacity:0}
.ssf-burst svg{display:block;width:100%;height:auto;overflow:visible}
.ssf-title{display:flex;flex-direction:column;align-items:center;gap:clamp(10px,2.5vh,22px);opacity:0;padding:0 16px}
.ssf-title .logo{font-size:clamp(70px,21vw,150px);margin:0}
.ssf-title .tag{font-size:clamp(17px,4.4vw,28px);margin:0}
.ssf-skip{position:absolute;right:max(14px,env(safe-area-inset-right));top:max(14px,env(safe-area-inset-top));z-index:5;font:400 22px/1 Bangers,Impact,sans-serif;letter-spacing:.06em;background:#fffaf0;color:#19171F;border:3px solid #19171F;box-shadow:4px 4px 0 #19171F;padding:9px 14px 7px;cursor:pointer;transform:rotate(2deg)}
.ssf-skip:focus-visible{outline:4px solid #1f5fbf;outline-offset:3px}
.ssf-skip:active{transform:rotate(2deg) translate(3px,3px);box-shadow:1px 1px 0 #19171F}
.ssf-wait{position:absolute;left:0;right:0;top:50%;text-align:center;font:400 28px Bangers,Impact,sans-serif;letter-spacing:.06em;color:#f6c026;opacity:0}
.ssf.loading .ssf-wait{opacity:1;transition:opacity .3s .5s}
.ssf.fin .ssf-fin{visibility:visible}
.ssf.fin .ssf-cam{transition:opacity .25s,transform .35s;opacity:0;transform:scale(.9)}
.ssf.fin .ssf-flash{animation:ssf-flash .32s ease-out both}
.ssf.fin .ssf-rays{animation:ssf-in .15s both,ssf-spin 1.6s linear both}
.ssf.fin .ssf-dots{animation:ssf-in .2s .1s both}
.ssf.fin .ssf-burst{animation:ssf-burst .42s cubic-bezier(.2,1.5,.45,1) both}
.ssf.fin .ssf-title{animation:ssf-logo .36s .12s cubic-bezier(.2,1.6,.4,1) both}
.ssf.fin .ssf-title .tag{animation:ssf-tag .3s .32s ease-out both}
.ssf.out{transition:opacity .38s ease-in;opacity:0}
.ssf.out .ssf-burst,.ssf.out .ssf-title{transition:transform .38s ease-in;transform:scale(1.25)}
.ssf.skip{transition-duration:.2s}
.ssf.rm .ssf-cam{display:none}
.ssf.rm .ssf-fin{visibility:visible}
.ssf.rm .ssf-rays,.ssf.rm .ssf-burst,.ssf.rm .ssf-title,.ssf.rm .ssf-dots{animation:none;opacity:1}
.ssf.rm{animation:ssf-in .25s both}
@keyframes ssf-in{from{opacity:0}to{opacity:1}}
@keyframes ssf-flash{0%{opacity:0}25%{opacity:.95}100%{opacity:0}}
@keyframes ssf-spin{from{transform:rotate(0)}to{transform:rotate(14deg)}}
@keyframes ssf-burst{from{opacity:1;transform:scale(0) rotate(-35deg)}to{opacity:1;transform:none}}
@keyframes ssf-logo{from{opacity:0;transform:scale(.25)}to{opacity:1;transform:none}}
@keyframes ssf-tag{from{opacity:0;transform:translateY(24px) rotate(1.5deg)}to{opacity:1;transform:rotate(1.5deg)}}
`;
  function injectCSS() {
    if (doc.getElementById('ssf-css')) return;
    const s = doc.createElement('style'); s.id = 'ssf-css'; s.textContent = CSS; doc.head.appendChild(s);
  }
  function burstSVG() {
    const R = rnd(42); let a = [], b = [];
    for (let i = 0; i < 44; i++) {
      const ang = Math.PI * i / 22 - Math.PI / 2, o = i % 2 ? 300 * (.62 + R() * .1) : 300 * (.9 + R() * .1), n = i % 2 ? 250 * (.58 + R() * .1) : 250 * (.86 + R() * .12);
      a.push((320 + o * Math.cos(ang)).toFixed(1) + ',' + (250 + o * Math.sin(ang) * .78).toFixed(1));
      b.push((320 + n * Math.cos(ang + .07)).toFixed(1) + ',' + (250 + n * Math.sin(ang + .07) * .78).toFixed(1));
    }
    return `<svg viewBox="0 0 640 500" aria-hidden="true"><polygon points="${a.join(' ')}" fill="#d7262e" stroke="#19171F" stroke-width="8" stroke-linejoin="round" transform="translate(10 12)" opacity=".9"/><polygon points="${a.join(' ')}" fill="#f6c026" stroke="#19171F" stroke-width="8" stroke-linejoin="round"/><polygon points="${b.join(' ')}" fill="#ffe27a" opacity=".7"/></svg>`;
  }

  /* ---------- play ---------- */
  const ease = p => p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
  const STRIPS = 5, JOINT = [0, .5, .8, 1, 1.25];

  function play(opts) {
    const o = Object.assign({ count: PAGES.length - 1, duration: 1570, cover: true, finale: true, tagline: 'Crack the phrase. Save the day.',
      skippable: true, sound: true, volume: .8, reducedMotion: null, parent: doc.body, loadTimeout: 2600, hold: 1150, onDone: null }, opts || {});
    const reduced = o.reducedMotion != null ? o.reducedMotion : !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
    injectCSS();
    const el = doc.createElement('div');
    el.className = 'ssf loading' + (reduced ? ' rm' : '');
    el.setAttribute('role', 'presentation');
    el.innerHTML = `<div class="ssf-cam"><div class="ssf-book"></div></div><div class="ssf-wait" aria-hidden="true">Opening issue #1…</div>
      ${o.finale ? `<div class="ssf-fin" role="img" aria-label="Super Speech. ${o.tagline}"><div class="ssf-rays"></div><div class="ssf-dots"></div><div class="ssf-burst">${burstSVG()}</div>
      <div class="ssf-title"><div class="logo">Super <span>Speech</span></div><p class="tag">${o.tagline}</p></div><div class="ssf-flash"></div></div>` : ''}
      ${o.skippable ? '<button class="ssf-skip" type="button">Skip ▸▸</button>' : ''}`;
    o.parent.appendChild(el);
    const book = el.querySelector('.ssf-book'), cam = el.querySelector('.ssf-cam');
    let over = false, raf = 0, timers = [];
    const later = (f, ms) => timers.push(setTimeout(f, ms));
    let bus = null, voices = [];
    function hush() { // stop anything still scheduled, with a short fade so it never clicks
      if (!bus) return; const t = actx.currentTime;
      try { bus.gain.cancelScheduledValues(t); bus.gain.setValueAtTime(bus.gain.value, t); bus.gain.linearRampToValueAtTime(0, t + .08); } catch (e) {}
      voices.forEach(v => { try { v.stop(t + .1); } catch (e) {} }); voices = [];
    }
    let soundFrom = null; // set once the riffle starts: schedules the flicks still to come
    function unlock() { if (actx && actx.state !== 'running') actx.resume().then(() => soundFrom && soundFrom(), () => {}); }
    if (o.sound) { addEventListener('pointerdown', unlock, true); addEventListener('keydown', unlock, true); }
    function finish() {
      if (over === 'done') return; over = 'done';
      cancelAnimationFrame(raf); timers.forEach(clearTimeout); removeEventListener('keydown', key); removeEventListener('resize', layout);
      removeEventListener('pointerdown', unlock, true); removeEventListener('keydown', unlock, true);
      el.remove(); if (o.onDone) o.onDone();
    }
    function exit(fast) {
      if (over) return; over = true; cancelAnimationFrame(raf); hush();
      el.classList.add('out'); if (fast) el.classList.add('skip');
      later(finish, fast ? 220 : 400);
    }
    function key(e) { if (e.key === 'Escape' || (e.key === 'Enter' && doc.activeElement === skipBtn)) { e.preventDefault(); exit(true); } }
    const skipBtn = el.querySelector('.ssf-skip');
    if (skipBtn) { skipBtn.addEventListener('click', () => exit(true)); addEventListener('keydown', key); try { skipBtn.focus({ preventScroll: true }); } catch (e) {} }
    later(() => exit(true), o.loadTimeout + o.duration + o.hold + 2500); // never strand the player

    if (reduced) { // no flipping, no zooms: the title card fades in and out
      el.classList.remove('loading');
      if (!o.finale) { later(finish, 0); return { skip: () => exit(true), el }; }
      later(() => exit(false), 1500);
      return { skip: () => exit(true), el };
    }

    let W, H;
    function layout() {
      const vw = innerWidth, vh = innerHeight, portrait = vw < vh * 1.05;
      H = portrait ? Math.min(vh * .74, vw * .84 * 1.5) : Math.min(vh * .82, vw * .42 * 1.5);
      W = H / 1.5;
      const x = portrait ? (vw - W) / 2 : vw / 2;
      const s = el.style;
      s.setProperty('--w', W + 'px'); s.setProperty('--h', H + 'px'); s.setProperty('--sw', (W / STRIPS) + 'px');
      s.setProperty('--x', x + 'px'); s.setProperty('--y', (vh - H) / 2 + 'px');
      s.setProperty('--p', Math.max(vw, vh) * 1.6 + 'px'); s.setProperty('--po', portrait ? '50%' : '0%');
      el.dataset.portrait = portrait ? 1 : 0;
    }
    layout(); addEventListener('resize', layout);

    const ready = Promise.race([preload(), new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), o.loadTimeout))]);
    ready.then(urls => { if (!over) start(urls); }, () => exit(true));

    function makeLeaf(front, back, k, n) {
      const leaf = doc.createElement('div'); leaf.className = 'ssf-leaf';
      let parent = leaf; const strips = [];
      for (let j = 0; j < STRIPS; j++) {
        const s = doc.createElement('div'); s.className = 'ssf-s' + (j === STRIPS - 1 ? ' last' : '');
        s.innerHTML = `<div class="ssf-f a" style="background-image:url(${front});background-position:calc(var(--sw) * -${j}) 0"><i></i></div><div class="ssf-f b" style="background-image:url(${back});background-position:calc(var(--sw) * -${STRIPS - 1 - j}) 0"><i></i></div>`;
        parent.appendChild(s); parent = s;
        strips.push({ s, fa: s.firstChild.firstChild, fb: s.lastChild.firstChild });
      }
      leaf.style.zIndex = 100 - k;
      return { leaf, strips, k, n };
    }
    function pose(L, e, bendMax) {
      const base = -180 * e, bend = -bendMax * Math.sin(Math.PI * e);
      let c = 0;
      L.strips.forEach((st, j) => {
        const a = j ? bend * JOINT[j] : base; c += a;
        st.s.style.transform = `rotateY(${a.toFixed(2)}deg)`;
        const f = Math.max(0, Math.min(1, -c / 90)), b = Math.max(0, Math.min(1, (180 + c) / 90));
        st.fa.style.opacity = (.55 * Math.pow(f, 1.4)).toFixed(3);
        st.fb.style.opacity = (.5 * Math.pow(b, 1.4)).toFixed(3);
      });
    }

    function start(urls) {
      el.classList.remove('loading');
      const P = urls.pages, n = Math.max(1, Math.min(o.count, P.length - 1));
      const fronts = [], backs = [];
      if (o.cover) { fronts.push(urls.cover); backs.push(urls.inside); }
      for (let i = 0; i < n; i++) { fronts.push(P[i]); backs.push(P[(i + 4) % (P.length - 1)]); }
      const baseURL = P[Math.min(n, P.length - 1)];
      book.innerHTML = `<div class="ssf-edge l"></div><div class="ssf-base" style="background-image:url(${baseURL})"><div class="ssf-edge r"></div></div><div class="ssf-cast"></div>`;
      const edgeL = book.querySelector('.ssf-edge.l'), edgeR = book.querySelector('.ssf-edge.r'), cast = book.querySelector('.ssf-cast');
      const leaves = fronts.map((f, k) => { const L = makeLeaf(f, backs[k], k, fronts.length); book.appendChild(L.leaf); return L; });
      // schedule: slow first turns, then each one sooner and quicker than the last
      const sched = []; let t = 0;
      leaves.forEach((L, k) => {
        const isCover = o.cover && k === 0, i = o.cover ? k - 1 : k;
        if (isCover) sched.push({ s: 0, d: 560, bend: 3 });
        else { if (k) t += (o.cover && i === 0) ? 330 : 300 * Math.pow(.74, i - (o.cover ? 1 : 0)); sched.push({ s: t, d: Math.max(190, 620 * Math.pow(.8, i)), bend: 12 }); }
      });
      const end0 = Math.max(...sched.map(x => x.s + x.d)), k = o.duration / end0;
      sched.forEach(x => { x.s *= k; x.d *= k; });
      const total = o.duration, thick = Math.min(10, fronts.length * 1.1);
      const portrait = () => el.dataset.portrait === '1';
      // sound: one flick per turn, landing just after the page lifts. Scheduled
      // only once audio is running; turns already past are left silent.
      let t0 = 0, sounded = false;
      soundFrom = () => {
        if (sounded || over || !o.sound || !sfxBuf || !actx || actx.state !== 'running') return;
        sounded = true;
        const T = t0 ? performance.now() - t0 : 0, R = rnd(7);
        bus = actx.createGain(); bus.gain.value = o.volume; bus.connect(actx.destination);
        sched.forEach((x, i) => {
          const isCover = o.cover && i === 0, seg = isCover ? SOUND.cover : SOUND.flips[i % SOUND.flips.length];
          const when = x.s + (isCover ? 0 : x.d * .15), rate = isCover ? 1 : .94 + R() * .16 + Math.min(.12, i * .012), vol = isCover ? 1 : .62 + R() * .2;
          if (when < T - 30) return;
          const src = actx.createBufferSource(), g = actx.createGain();
          src.buffer = sfxBuf; src.playbackRate.value = rate; g.gain.value = vol;  // pages get a touch brighter as they speed up
          src.connect(g).connect(bus);
          try { src.start(actx.currentTime + .02 + Math.max(0, when - T) / 1000, seg[0], seg[1]); voices.push(src); } catch (e) {}
        });
      };
      if (o.sound && sfxBuf && audio()) { if (actx.state === 'running') soundFrom(); else unlock(); }
      t0 = performance.now();
      let finaleAt = o.finale ? total - 70 : Infinity;
      function frame(now) {
        const T = now - t0; let landed = 0, active = null;
        leaves.forEach((L, i) => {
          const sc = sched[i], p = Math.max(0, Math.min(1, (T - sc.s) / sc.d)), e = ease(p);
          if (L.e !== e) { pose(L, e, sc.bend); L.e = e; }
          if (p >= 1) { landed++; L.leaf.style.zIndex = 200 + i; }
          else if (p > 0) { L.leaf.style.zIndex = 500 + Math.round(90 - Math.abs(180 * e - 90)); if (!active || i > active.i) active = { i, e }; }
        });
        // paper thickness moves from the right stack to the left one
        edgeR.style.setProperty('--n', (thick * (1 - landed / leaves.length)) + 'px');
        edgeL.style.setProperty('--n', landed ? (thick * landed / leaves.length + 1) + 'px' : '0px');
        edgeL.style.display = landed ? '' : 'none';
        // shadow the lifting page throws across the stack beneath it
        if (active) {
          const a = active.e * 180, right = a < 90, spread = Math.abs(Math.cos(a * Math.PI / 180));
          cast.style.left = right ? '0' : '-100%';
          cast.style.background = `linear-gradient(${right ? 90 : 270}deg,rgba(15,8,4,.5),rgba(15,8,4,0) ${Math.max(8, spread * 100)}%)`;
          cast.style.opacity = (Math.sin(Math.PI * active.e) * .9).toFixed(3);
        } else cast.style.opacity = 0;
        // camera: a closed book is centred, then slides so the spine is centred; slow push-in
        const ce = o.cover ? ease(Math.min(1, T / sched[0].d)) : 1;
        const tx = portrait() ? 0 : -W / 2 * (1 - ce);
        cam.style.transform = `translateX(${tx.toFixed(1)}px) scale(${(1 + .05 * Math.min(1, T / total)).toFixed(4)}) rotate(${(-1.5 + 1.5 * Math.min(1, T / total)).toFixed(3)}deg)`;
        if (T >= finaleAt) { finaleAt = Infinity; el.classList.add('fin'); later(() => exit(false), o.hold); }
        if (!o.finale && T >= total) return exit(true);
        if (!over) raf = requestAnimationFrame(frame);
      }
      raf = requestAnimationFrame(frame);
    }
    return { skip: () => exit(true), el };
  }

  const api = { play, preload, PAGES, THEMES, SOUND, images };
  root.SSFlip = api;
})(window);
