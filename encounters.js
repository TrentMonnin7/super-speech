/* Masked Meanings: Silencer and Powerup encounter engine.
 *
 * Pure logic, no DOM: card definitions, encounter roll, type split, eligibility,
 * activation, hints, secondary countdowns and scoring. The game (index.html)
 * owns presentation, the main mission clock and cleanup, and calls into this.
 * Loaded in the page as window.SSEnc and in Node (tests) via require().
 *
 * To add or remove a card, edit CARDS below. Nothing else needs to change
 * unless the card introduces a new `effect` kind.
 */
(function (root) {
  'use strict';

  /* ---------- shared helpers ---------- */
  const FILLER = new Set(['a', 'an', 'the', 'of', 'to', 'in', 'and', 'is', 'it']);
  const words = a => String(a || '').trim().split(/\s+/).filter(w => /[A-Za-z]/.test(w));
  const letters = w => w.replace(/[^A-Za-z]/g, '');
  const meaningful = w => !FILLER.has(letters(w).toLowerCase());
  const norm = s => String(s || '').toUpperCase().replace(/[^A-Z]/g, '');

  /* Display names for the category metadata stored on every deck puzzle.
     A puzzle whose category is missing or not in this table is simply
     ineligible for Super Intelligence: no category is ever invented. */
  const CATEGORY_NAMES = {
    Expression: 'Common Expression', Proverb: 'Proverb', Movie: 'Movie Title',
    Television: 'Television', Song: 'Song Title', Superhero: 'Superhero',
    Person: 'Famous Person or Character', Place: 'Place', Food: 'Food and Drink',
    Household: 'Household Item', Object: 'Everyday Object', Occupation: 'Occupation',
    Culture: 'Culture and Traditions', Animal: 'Animal', Sport: 'Sports',
    Nature: 'Nature and Weather', Body: 'The Body', School: 'School',
    Transportation: 'Transportation', Clothing: 'Clothing'
  };

  /* ---------- hints ---------- */
  const hints = {
    // "A • B • I • D"
    xray(answer) {
      const w = words(answer);
      return w.length ? w.map(x => letters(x)[0].toUpperCase()).join(' • ') : null;
    },
    // "W__H G___T P___R": 1-letter words once, 2-letter words in full,
    // punctuation kept where it sits so the word shape stays honest.
    scanner(answer) {
      const w = words(answer);
      if (!w.length) return null;
      return w.map(x => {
        const idx = [...x].map((c, i) => /[A-Za-z]/.test(c) ? i : -1).filter(i => i >= 0);
        if (idx.length <= 2) return x.toUpperCase();
        const a = idx[0], z = idx[idx.length - 1];
        return [...x].map((c, i) => i === a || i === z ? c.toUpperCase() : /[A-Za-z]/.test(c) ? '_' : c).join('');
      }).join(' ');
    },
    // first word, only when more than one word and something meaningful is left to find
    telepathy(answer) {
      const w = words(answer);
      if (w.length < 2 || !w.slice(1).some(meaningful)) return null;
      return w[0].toUpperCase();
    },
    // candidate words for Mind Reader: non-filler, and at least one other
    // non-filler word must remain hidden so the hint never gives away everything
    mindCandidates(answer) {
      const w = words(answer), m = w.filter(meaningful);
      return w.length >= 2 && m.length >= 2 ? m : [];
    },
    category(cat) { return CATEGORY_NAMES[cat] || null; }
  };

  /* A hint gives away the answer if it carries every letter of it in order
     with nothing masked. */
  const revealsAll = (hint, answer) => hint != null && !hint.includes('_') && norm(hint) === norm(answer);

  /* ---------- card definitions ---------- */
  // effect kinds: honor | noSkip | bomb | hint | multiplier | speed
  // eligibility(ctx): ctx = {answer, category, mode, left, teamSize, canSkip}
  const always = () => true;
  const CARDS = [
    // Silencer cards (9)
    { id: 'silent', name: 'Silent Treatment', type: 'silencer', effect: 'honor', enforcement: 'honor', art: 'shh', icon: '🤫',
      description: 'Whisper the next puzzle. No normal speaking voice while you read it.', short: 'Whisper the puzzle.',
      params: {}, duration: 'puzzle', eligibility: always },
    { id: 'broken', name: 'Broken Record', type: 'silencer', effect: 'honor', enforcement: 'honor', art: 'shh', icon: '🔁',
      description: 'Read the scrambled phrase out loud three times before anyone guesses. The clock keeps running.', short: 'Read it 3 times before any guesses.',
      params: {}, duration: 'puzzle', eligibility: always },
    { id: 'once', name: 'One and Done', type: 'silencer', effect: 'honor', enforcement: 'honor', art: 'shh', icon: '☝️',
      description: 'The Lead Hero may read the phrase out loud only once. Make it count!', short: 'Read it aloud only once.',
      params: {}, duration: 'puzzle', eligibility: always },
    { id: 'tongue', name: 'Tongue Tied', type: 'silencer', effect: 'honor', enforcement: 'honor', art: 'shh', icon: '😬',
      description: 'Keep your teeth together while you read. Gently: no clenching, and stop if it is uncomfortable.', short: 'Teeth together (gently) while reading.',
      params: {}, duration: 'puzzle', eligibility: always },
    { id: 'barrier', name: 'Sound Barrier', type: 'silencer', effect: 'honor', enforcement: 'honor', art: 'shh', icon: '✋',
      description: 'Cover your mouth with one hand while you read.', short: 'One hand over your mouth while reading.',
      params: {}, duration: 'puzzle', eligibility: always },
    { id: 'lone', name: 'Lone Hero', type: 'silencer', effect: 'honor', enforcement: 'honor', art: 'shh', icon: '🦸',
      description: 'Only the Lead Hero may guess. Sidekicks, not a peep!', short: 'Only the Lead Hero may guess.',
      params: {}, duration: 'puzzle', eligibility: always },
    { id: 'muted', name: 'Muted Hero', type: 'silencer', effect: 'honor', enforcement: 'honor', art: 'shh', icon: '🙊',
      description: 'The Lead Hero reads the phrase but may not guess. The Sidekicks must crack it.', short: 'Lead Hero reads, Sidekicks guess.',
      params: { minTeam: 2 }, duration: 'puzzle',
      // the game has no player count; a league is a Lead Hero plus Sidekicks, so unknown means 2+
      eligibility: c => c.teamSize == null || c.teamSize >= 2 },
    { id: 'noescape', name: 'No Escape', type: 'silencer', effect: 'noSkip', enforcement: 'automatic', art: 'ray', icon: '🔒',
      description: 'RETREAT! is locked. Keep trying until you crack it or the clock runs out.', short: 'RETREAT! is locked.',
      params: {}, duration: 'puzzle', eligibility: c => !!c.canSkip },
    { id: 'bomb', name: 'Time Bomb', type: 'silencer', effect: 'bomb', enforcement: 'automatic', art: 'ray', icon: '💣',
      description: 'A 10-second bomb starts when the puzzle appears. Crack it before it blows or the puzzle is lost. The mission clock keeps running too.',
      short: 'Crack it before the bomb blows.',
      params: { seconds: 10, minLeft: 5 }, duration: 'puzzle', eligibility: (c, card) => c.left >= card.params.minLeft },

    // Powerup cards (7)
    { id: 'xray', name: 'X-Ray Vision', type: 'powerup', effect: 'hint', enforcement: 'automatic', art: 'xray', icon: '👓',
      description: 'You can see the first letter of every word in the answer.', short: 'First letter of each word:',
      params: { hint: 'xray' }, duration: 'puzzle',
      eligibility: c => { const h = hints.xray(c.answer); return !!h && !revealsAll(h, c.answer); } },
    { id: 'mind', name: 'Mind Reader', type: 'powerup', effect: 'hint', enforcement: 'automatic', art: 'mind', icon: '🔮',
      description: 'One word of the answer floats into your mind.', short: 'One word of the answer:',
      params: { hint: 'mind' }, duration: 'puzzle',
      eligibility: c => hints.mindCandidates(c.answer).length > 0 },
    { id: 'intel', name: 'Super Intelligence', type: 'powerup', effect: 'hint', enforcement: 'automatic', art: 'intel', icon: '🧠',
      description: 'Your super brain knows what kind of answer it is.', short: 'Category:',
      params: { hint: 'category' }, duration: 'puzzle',
      eligibility: c => { const h = hints.category(c.category); return !!h && !revealsAll(h, c.answer); } },
    { id: 'tele', name: 'Telepathy', type: 'powerup', effect: 'hint', enforcement: 'automatic', art: 'tele', icon: '📡',
      description: 'You read the first word of the answer straight from The Silencer’s mind.', short: 'First word:',
      params: { hint: 'telepathy' }, duration: 'puzzle',
      eligibility: c => !!hints.telepathy(c.answer) },
    { id: 'scan', name: 'Super Scanner', type: 'powerup', effect: 'hint', enforcement: 'automatic', art: 'scan', icon: '📟',
      description: 'Your scanner picks up the first and last letter of every word.', short: 'First and last letters:',
      params: { hint: 'scanner' }, duration: 'puzzle',
      eligibility: c => { const h = hints.scanner(c.answer); return !!h && !revealsAll(h, c.answer); } },
    { id: 'double', name: 'Double Impact', type: 'powerup', effect: 'multiplier', enforcement: 'automatic', art: 'dbl', icon: '✖️',
      description: 'Crack this puzzle and its points are doubled.', short: 'Worth double points if you crack it.',
      params: { factor: 2 }, duration: 'puzzle', eligibility: always },
    { id: 'speed', name: 'Super Speed', type: 'powerup', effect: 'speed', enforcement: 'automatic', art: 'speed', icon: '⚡',
      description: 'Crack it within 5 seconds for 2 bonus points. The mission clock keeps running.', short: 'Crack it fast for +2.',
      params: { seconds: 5, bonus: 2, minLeft: 5 }, duration: 'puzzle', eligibility: (c, card) => c.left >= card.params.minLeft }
  ];
  const BY_ID = Object.fromEntries(CARDS.map(c => [c.id, c]));
  const TYPES = ['silencer', 'powerup'];

  /* ---------- probability and selection ---------- */
  const FREQ = [['Off', 0], ['Rare', 10], ['Occasional', 20], ['Frequent', 35], ['Chaotic', 50]];
  const DEFAULT_FREQ = 10;

  const isEligible = (card, ctx) => { try { return !!card.eligibility(ctx, card); } catch (e) { return false; } };

  // Should an encounter happen after this puzzle? Never two in a row.
  function rolls(freq, lastEnc, rng) {
    return freq > 0 && !lastEnc && rng() < freq / 100;
  }
  // 50/50 regardless of how many cards each side has.
  const chooseType = rng => rng() < 0.5 ? 'silencer' : 'powerup';

  // Random eligible card of a type: draw, and if ineligible redraw from the
  // rest of that type. Null when none of that type fits.
  function pickCard(type, ctx, rng, cards) {
    const pool = (cards || CARDS).filter(c => c.type === type);
    while (pool.length) {
      const c = pool.splice(Math.floor(rng() * pool.length), 1)[0];
      if (isEligible(c, ctx)) return c;
    }
    return null;
  }

  // Full step: roll, then type, then card. Returns the card or null (no encounter).
  function encounter(ctx, opts) {
    const rng = opts.rng || Math.random;
    if (!rolls(opts.freq, opts.lastEnc, rng)) return null;
    return pickCard(chooseType(rng), ctx, rng, opts.cards);
  }

  /* ---------- activation ---------- */
  // Returns the per-puzzle effect state the game stores on the mission.
  function activate(card, ctx, rng) {
    rng = rng || Math.random;
    const fx = { id: card.id, t: 0, gotAt: null, hint: null };
    if (card.effect === 'hint') {
      const k = card.params.hint;
      if (k === 'mind') { const m = hints.mindCandidates(ctx.answer); fx.hint = m.length ? m[Math.floor(rng() * m.length)].toUpperCase() : null; }
      else if (k === 'category') fx.hint = hints.category(ctx.category);
      else fx.hint = hints[k](ctx.answer);
    }
    return fx;
  }

  /* ---------- timers ---------- */
  // Advance the effect's own clock by dt seconds. It runs only while the
  // puzzle is face up and unanswered (ph === 'puz'); the game stops calling
  // this while paused or while an announcement is showing.
  // Returns 'bomb' once, the moment a Time Bomb runs out.
  function tick(fx, dt, ph) {
    if (!fx || ph !== 'puz' || fx.boom) return null;
    fx.t += dt;
    const card = BY_ID[fx.id];
    if (card && card.effect === 'bomb' && fx.t >= card.params.seconds) { fx.boom = true; return 'bomb'; }
    return null;
  }
  // Seconds left on the effect's own countdown, capped by the mission clock
  // (a bomb can never outlast the mission). Null for cards with no countdown.
  function countdown(fx, missionLeft) {
    const card = fx && BY_ID[fx.id];
    if (!card || (card.effect !== 'bomb' && card.effect !== 'speed')) return null;
    const left = Math.max(0, card.params.seconds - (fx.gotAt != null ? fx.gotAt : fx.t));
    return card.effect === 'bomb' ? Math.min(left, Math.max(0, missionLeft)) : left;
  }

  /* ---------- scoring ---------- */
  // Points for the puzzle the effect was attached to.
  // base: the puzzle's normal value. Returns {pts, bonus}: pts is the puzzle
  // score (doubled by Double Impact), bonus is the Super Speed extra.
  function score(fx, result, base) {
    base = base == null ? 1 : base;
    if (result !== 'ok') return { pts: 0, bonus: 0 };
    const card = fx && BY_ID[fx.id];
    if (!card) return { pts: base, bonus: 0 };
    if (card.effect === 'multiplier') return { pts: base * card.params.factor, bonus: 0 };
    if (card.effect === 'speed') return { pts: base, bonus: fx.gotAt != null && fx.gotAt <= card.params.seconds ? card.params.bonus : 0 };
    return { pts: base, bonus: 0 };
  }

  const canSkip = fx => { const c = fx && BY_ID[fx.id]; return !(c && c.effect === 'noSkip'); };

  const api = { CARDS, BY_ID, TYPES, FREQ, DEFAULT_FREQ, FILLER, CATEGORY_NAMES, hints, revealsAll,
    isEligible, rolls, chooseType, pickCard, encounter, activate, tick, countdown, score, canSkip,
    card: id => BY_ID[id] || null };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SSEnc = api;
})(typeof window !== 'undefined' ? window : this);
