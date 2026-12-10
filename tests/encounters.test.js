// Unit tests for the encounter engine. Run: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const E = require('../encounters.js');

// seeded RNG so statistical checks are repeatable
const rng = seed => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const ctx = (o = {}) => Object.assign({ answer: 'Piece of cake', category: 'Food', mode: 'classic', left: 60, teamSize: null, canSkip: true }, o);
const card = id => E.card(id);

// the deck as the game ships it
const deck = (() => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const line = src.split('\n').find(l => l.startsWith('const P='));
  return Function('return ' + line.slice(8).replace(/;$/, ''))();
})();

test('exactly 9 Silencer and 7 Powerup cards with every required field', () => {
  const s = E.CARDS.filter(c => c.type === 'silencer'), p = E.CARDS.filter(c => c.type === 'powerup');
  assert.deepEqual(s.map(c => c.name), ['Silent Treatment', 'Broken Record', 'One and Done', 'Tongue Tied', 'Sound Barrier', 'Lone Hero', 'Muted Hero', 'No Escape', 'Time Bomb']);
  assert.deepEqual(p.map(c => c.name), ['X-Ray Vision', 'Mind Reader', 'Super Intelligence', 'Telepathy', 'Super Scanner', 'Double Impact', 'Super Speed']);
  assert.equal(new Set(E.CARDS.map(c => c.id)).size, 16);
  for (const c of E.CARDS) {
    for (const f of ['id', 'name', 'type', 'description', 'short', 'effect', 'params', 'duration', 'eligibility', 'enforcement', 'art', 'icon']) assert.ok(c[f] != null, c.id + ' ' + f);
    assert.equal(c.duration, 'puzzle');
  }
  const auto = E.CARDS.filter(c => c.type === 'silencer' && c.enforcement === 'automatic').map(c => c.id);
  assert.deepEqual(auto, ['noescape', 'bomb']);
});

test('encounter probability follows the setting and never fires twice in a row', () => {
  for (const f of [0, 10, 20, 35, 50]) {
    const r = rng(f + 7); let hits = 0; const N = 200000;
    for (let i = 0; i < N; i++) if (E.rolls(f, false, r)) hits++;
    assert.ok(Math.abs(hits / N - f / 100) < 0.005, `freq ${f}: ${hits / N}`);
    assert.equal(E.rolls(f, true, () => 0), false);
  }
  assert.equal(E.DEFAULT_FREQ, 10);
  assert.deepEqual(E.FREQ, [['Off', 0], ['Rare', 10], ['Occasional', 20], ['Frequent', 35], ['Chaotic', 50]]);
});

test('type split is 50/50 even though the decks are 9 and 7 cards', () => {
  const r = rng(3); let sil = 0, n = 0;
  for (let i = 0; i < 200000; i++) { const c = E.encounter(ctx(), { freq: 100, lastEnc: false, rng: r }); n++; if (c.type === 'silencer') sil++; }
  assert.ok(Math.abs(sil / n - 0.5) < 0.005, String(sil / n));
});

test('every card can be drawn, and each is drawn about equally within its type', () => {
  const r = rng(11), count = {};
  for (let i = 0; i < 160000; i++) { const c = E.encounter(ctx({ answer: 'Piece of cake' }), { freq: 100, lastEnc: false, rng: r }); count[c.id] = (count[c.id] || 0) + 1; }
  assert.equal(Object.keys(count).length, 16);
  for (const c of E.CARDS) {
    const expect = 160000 * 0.5 / (c.type === 'silencer' ? 9 : 7);
    assert.ok(Math.abs(count[c.id] - expect) / expect < 0.05, c.id + ' ' + count[c.id]);
  }
});

test('an ineligible draw is redrawn from the same type, and no eligible card skips safely', () => {
  // single-word answer, no category: Mind Reader, Telepathy, Super Intelligence out
  const c = ctx({ answer: 'Refrigerator', category: undefined });
  const r = rng(5);
  for (let i = 0; i < 5000; i++) {
    const p = E.pickCard('powerup', c, r);
    assert.equal(p.type, 'powerup');
    assert.ok(!['mind', 'tele', 'intel'].includes(p.id));
  }
  const never = [{ id: 'x', type: 'powerup', eligibility: () => false }, { id: 'y', type: 'powerup', eligibility: () => false }];
  assert.equal(E.pickCard('powerup', c, r, never), null);
  assert.equal(E.encounter(c, { freq: 100, lastEnc: false, rng: () => 0.9, cards: never }), null);
  // a card whose eligibility throws is treated as ineligible, never crashes
  assert.equal(E.isEligible({ eligibility: () => { throw new Error('x'); } }, c), false);
});

test('eligibility rules', () => {
  assert.equal(E.isEligible(card('muted'), ctx({ teamSize: 1 })), false);
  assert.equal(E.isEligible(card('muted'), ctx({ teamSize: 2 })), true);
  assert.equal(E.isEligible(card('muted'), ctx()), true);
  assert.equal(E.isEligible(card('noescape'), ctx({ canSkip: false })), false);
  assert.equal(E.isEligible(card('intel'), ctx({ category: undefined })), false);
  assert.equal(E.isEligible(card('intel'), ctx({ category: 'Made Up' })), false);
  assert.equal(E.isEligible(card('tele'), ctx({ answer: 'Bicycle' })), false);
  assert.equal(E.isEligible(card('tele'), ctx({ answer: 'Middle of the' })), false, 'only filler left after the first word');
  assert.equal(E.isEligible(card('intel'), ctx({ answer: 'Superhero', category: 'Superhero' })), false, 'category is the answer');
  assert.equal(E.isEligible(card('mind'), ctx({ answer: 'Bicycle' })), false);
  assert.equal(E.isEligible(card('mind'), ctx({ answer: 'The Simpsons' })), false, 'revealing Simpsons leaves only filler');
  assert.equal(E.isEligible(card('mind'), ctx({ answer: 'Piece of cake' })), true);
  assert.equal(E.isEligible(card('scan'), ctx({ answer: 'Go up' })), false, 'all words two letters: whole answer');
  assert.equal(E.isEligible(card('scan'), ctx({ answer: 'Cell phone' })), true);
  assert.equal(E.isEligible(card('xray'), ctx({ answer: 'I' })), false);
  assert.equal(E.isEligible(card('bomb'), ctx({ left: 4 })), false);
  assert.equal(E.isEligible(card('bomb'), ctx({ left: 5 })), true);
  assert.equal(E.isEligible(card('speed'), ctx({ left: 4 })), false);
  for (const id of ['silent', 'broken', 'once', 'tongue', 'barrier', 'lone', 'double']) assert.equal(E.isEligible(card(id), ctx({ answer: 'X', category: undefined, left: 1 })), true, id);
});

test('hint text', () => {
  assert.equal(E.hints.xray('A Bird In Distress'), 'A • B • I • D');
  assert.equal(E.hints.scanner('Wish Great Power'), 'W__H G___T P___R');
  assert.equal(E.hints.scanner('Piece of a cake'), 'P___E OF A C__E');
  assert.equal(E.hints.scanner("Principal's office"), "P________'S O____E");
  assert.equal(E.hints.telepathy('Piece of cake'), 'PIECE');
  assert.equal(E.hints.category('Expression'), 'Common Expression');
  const r = rng(9);
  for (let i = 0; i < 200; i++) {
    const fx = E.activate(card('mind'), ctx({ answer: 'Cost an arm and a leg' }), r);
    assert.ok(['COST', 'ARM', 'LEG'].includes(fx.hint), fx.hint);
  }
});

test('the deck: every puzzle has a known category and no eligible hint gives away an answer', () => {
  assert.equal(deck.length, 307);
  for (const [id, , answer, cat] of deck) {
    assert.ok(E.CATEGORY_NAMES[cat], `${id} ${cat}`);
    const c = ctx({ answer, category: cat });
    for (const k of E.CARDS.filter(k => k.effect === 'hint')) {
      if (!E.isEligible(k, c)) continue;
      for (let s = 1; s < 6; s++) {
        const h = E.activate(k, c, rng(s)).hint;
        assert.ok(h, `${k.id} ${answer}`);
        assert.ok(!E.revealsAll(h, answer), `${k.id} gives away ${answer}: ${h}`);
        assert.notEqual(h.replace(/[^A-Z]/g, ''), answer.toUpperCase().replace(/[^A-Z]/g, ''), `${k.id} ${answer}`);
      }
    }
  }
});

test('Time Bomb: own 10 s countdown, fires once, capped by the mission clock, stops at the reveal', () => {
  const fx = E.activate(card('bomb'), ctx());
  assert.equal(E.countdown(fx, 60), 10);
  assert.equal(E.countdown(fx, 4), 4, 'lesser of 10 s and the mission clock');
  for (let i = 0; i < 99; i++) assert.equal(E.tick(fx, 0.1, 'puz'), null);
  assert.ok(E.countdown(fx, 60) > 0);
  assert.equal(E.tick(fx, 0.2, 'puz'), 'bomb');
  assert.equal(E.tick(fx, 0.2, 'puz'), null, 'fires only once');
  const f2 = E.activate(card('bomb'), ctx());
  E.tick(f2, 3, 'puz'); f2.gotAt = f2.t;
  assert.equal(E.tick(f2, 20, 'rev'), null, 'answer shown: the bomb is frozen');
  assert.equal(E.countdown(f2, 60), 7);
});

test('Super Speed and Double Impact scoring', () => {
  const sp = E.activate(card('speed'), ctx());
  E.tick(sp, 4.9, 'puz'); sp.gotAt = sp.t;
  assert.deepEqual(E.score(sp, 'ok', 1), { pts: 1, bonus: 2 });
  assert.deepEqual(E.score(sp, 'no', 1), { pts: 0, bonus: 0 });
  assert.deepEqual(E.score(sp, 'pass', 1), { pts: 0, bonus: 0 });
  const slow = E.activate(card('speed'), ctx());
  E.tick(slow, 5.2, 'puz'); slow.gotAt = slow.t;
  assert.deepEqual(E.score(slow, 'ok', 1), { pts: 1, bonus: 0 });
  assert.equal(E.tick(slow, 100, 'puz'), null, 'window closing never ends the puzzle');
  const d = E.activate(card('double'), ctx());
  assert.deepEqual(E.score(d, 'ok', 1), { pts: 2, bonus: 0 });
  for (const r of ['no', 'pass', 'left', 'bomb']) assert.deepEqual(E.score(d, r, 1), { pts: 0, bonus: 0 });
  assert.deepEqual(E.score(null, 'ok', 1), { pts: 1, bonus: 0 });
  assert.deepEqual(E.score(E.activate(card('silent'), ctx()), 'ok', 1), { pts: 1, bonus: 0 });
});

test('No Escape is the only card that blocks RETREAT!', () => {
  for (const c of E.CARDS) assert.equal(E.canSkip(E.activate(c, ctx())), c.id !== 'noescape', c.id);
  assert.equal(E.canSkip(null), true);
});
