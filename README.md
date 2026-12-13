# Masked Meanings

**Crack the phrase. Save the day.**

A superhero party game for one shared phone. Two Hero Leagues take turns reading
scrambled phrases out loud until the real phrase pops out:
`KNOW EYE DEER` → **NO IDEA**. Meanwhile the villain, The Silencer, tries to
sabotage them.

## Play it

It's a single static page with no build step, backend or accounts.

- Open `index.html` in a browser, or
- serve the folder locally: `python3 -m http.server`, then visit http://localhost:8000, or
- turn on GitHub Pages for this repository (Settings → Pages → deploy from `main`, root).

Game progress and settings are saved in the browser's local storage.

## Game modes

- **Classic Missions:** 5 phrases per mission, 60 seconds by default, speed bonus for solving all five
  (+3 / +2 / +1 by time left), and an Ambush phase where the rival league can steal phrases
  that were retreated from or not reached, with 15 seconds per steal (the clock stops on REVEAL;
  if it runs out, the steal is missed). First to 30.
- **Rapid Fire:** as many phrases as possible in 60 seconds, no steals or bonuses. First to 50.
- **Team Up:** cooperative versions of both modes. Pick *Two leagues* or *Team Up* at the top of the
  mode screen. Everyone is one team (one name, one score) and the phone goes to a new Lead Hero each
  mission until the team reaches its goal. *Team Up Classic* plays Classic missions without Ambush
  (goal 30); *Team Up Rapid Fire* plays Rapid Fire rounds (goal 50). The win screen shows how many
  missions it took and the best so far for that mode and goal (kept on the phone).

In both modes the clock stops once REVEAL is tapped and starts again on POW! or OOPS!.

Both leagues always play the same number of missions. Ties go to a Final Showdown.

### Puzzle mix

In settings, players pick a **difficulty** (Mixed, Easy, Medium, Hard or Expert) and any number of
**categories**. The categories are grouped as Heroes & Pop Culture, Food & Drink, Sayings, Around the House, Places & Nature,
and Jobs, School & Fun. Each choice shows how many puzzles it holds. A mix needs at least 12 puzzles
(`MIN_POOL`), so Start is disabled below that. Puzzles without a rating only appear in Mixed.

**No repeats:** the browser remembers which puzzles have been shown (`ss-seen` in local storage).
New games deal unseen puzzles first, and the memory resets once every puzzle in the mix has been seen.

### Flagging puzzles

After each mission the results screen lists every puzzle played, each with a ⚑ button. Tapping it
asks for a reason: **Bad puzzle** or **Too easy** (the flag can be changed or removed later from the
same screen). Each phone remembers its own flags (`ss-flags` in local storage) and sends them on, one record
per flag: `{id, puzzle, text, answer, category, difficulty, reason, at}`. Flags made offline are sent
the next time the game opens. Flags are for review only: nothing in the deck changes because of one.

- **On Vercel** the game sends flags to `api/flags.js`, a serverless function that stores them in the
  project's Upstash Redis. The Redis credentials stay on the server. The function reads
  `KV_REST_API_URL` / `KV_REST_API_TOKEN` (set by Vercel's Upstash integration) or
  `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`. In Redis: hash `flags` (id → JSON),
  sorted set `flags:by-time`, and `flags:count:<puzzle>` (reason → count). It allows 30 flags a minute
  per address. To list every flag, set `FLAGS_ADMIN_KEY` in Vercel and call
  `GET /api/flags` with `Authorization: Bearer <FLAGS_ADMIN_KEY>`.
- **As a Claude artifact** (no `/api`), flags go to the artifact's database, collection `flags`.

### Page-turn transitions (prototype)

A quick, silent comic-book page riffle plays when a game starts and when the phone is passed between
missions. It can be turned On/Off in settings, is skipped under reduced motion, and only plays once the
pages are already built, so it never waits on loading.

### Encounters

Between puzzles (never during one) there is a chance of an encounter: Off 0%, Rare 10% (default),
Occasional 20%, Frequent 35% or Chaotic 50%. An encounter is a 50/50 coin flip between a
Silencer card and a Powerup card. A card that can't apply to the next puzzle is redrawn from the
same side, and if none fits, the encounter is skipped. There are never two encounters in a row. The
clock stops while the card is on screen. The effect starts when the puzzle appears and lasts that one
puzzle, including in the Ambush steal phase, which never carries an effect.

| Silencer (9) | Rule | Enforced by |
|---|---|---|
| Silent Treatment | Whisper the puzzle | Honor |
| Broken Record | Read it 3 times before any guesses | Honor |
| One and Done | Read it aloud only once | Honor |
| Tongue Tied | Teeth together (gently) while reading | Honor |
| Sound Barrier | One hand over your mouth | Honor |
| Lone Hero | Only the Lead Hero guesses | Honor |
| Muted Hero | Lead Hero reads, Sidekicks guess | Honor |
| No Escape | RETREAT! is locked | Game |
| Time Bomb | 10-second countdown; if it runs out the puzzle is lost (steal-eligible in Classic) | Game |

| Powerup (7) | Effect |
|---|---|
| X-Ray Vision | First letter of each word (`A • B • I • D`) |
| Mind Reader | One non-filler word of the answer |
| Super Intelligence | The answer's category |
| Telepathy | The first word (multi-word answers only) |
| Super Scanner | First and last letter of each word (`W__H G___T`) |
| Double Impact | Puzzle points ×2 if cracked |
| Super Speed | +2 if REVEAL is tapped within 5 seconds and the answer is right |

The Silencer's "device takeover" glitch effect can be switched off in settings or from the pause
menu. It is shorter with reduced motion, and you can tap it to skip it.

To add or remove a card, edit `CARDS` in `encounters.js`. Each card has an id, name, type,
description, effect, params, eligibility rule, enforcement, art and icon.

## Files

| Path | What it is |
|---|---|
| `index.html` | The game: markup, styles, logic and the puzzle deck |
| `flipbook.js` | Comic-book page-flip component: the intro (once per browser session, skippable, reduced-motion aware) and short riffles for transitions, e.g. `SSFlip.play({count:4, duration:650, cover:false, finale:false})` |
| `sfx/heroic-arrival.mp3` | Theme music "Heroic Arrival" (made with Suno, supplied by the game's owner). Loops on the landing, How to play, setup and victory screens, never during a game. Top right: tap ♪ to mute, slide to set the volume (both remembered). Fades out over 1.5 s when a game starts. Plays through a Web Audio gain node, since iPhone Safari ignores `audio.volume` |
| `api/flags.js` | Vercel serverless function: stores puzzle flags in Upstash Redis |
| `encounters.js` | Encounter engine: the 16 cards, roll, eligibility, hints, timers, scoring (no DOM) |
| `tests/` | `tests/run-all.sh` runs everything: the engine tests (`node --test`), then the browser suites `game.e2e.js` (scoring, steals, modes, puzzle mix), `e2e.js` (encounters), `intro.e2e.js`, `music.e2e.js`, `riffle.e2e.js` and `layout.e2e.js` (every screen's buttons fit on 9 phones/tablets, portrait and landscape). `loadtime.js` measures a first visit on throttled 4G and slow networks |
| `landing.jpg`, `landing-1024.jpg` | Landing-page art (title, both Hero Leagues and The Silencer); the 1024px copy is served to phones |
| `intro/` | Lighter copies of the art used by the intro, so it starts sooner |
| `silencer.jpg`, `silencer-ray.jpg`, `silencer-shh.jpg` | The Silencer: portrait and encounter poses |
| `team-red.jpg`, `team-blue.jpg`, `teams.jpg` | League art from the red-vs-blue group illustration |
| `h/` | Individual hero poses (`r-` red league, `b-` blue league) |
| `league-blue.jpg`, `league-red.jpg` | Group art on the Name your Hero Leagues screen. The Blue League (team 1) is on the left and goes first |

## Editing puzzles

The deck is the `P` array near the top of the script in `index.html`. Each entry is
`[id, 'Scrambled phrase', 'Answer', 'Category', 'Difficulty']`, where difficulty is `E`, `M`, `H`, `X` (Expert) or `''` for unrated, for example:

```js
[106,'Pee Suck Ache','Piece of cake','Expression','X'],
```

The category comes from the generator's metadata and feeds Super Intelligence (display names are in
`CATEGORY_NAMES` in `encounters.js`). A puzzle with no category is simply never given that card.

IDs must be unique and never reused. A saved game that points to a puzzle no longer in the deck is discarded on load. The deck holds 324 puzzles, all made by the generator in `generator/` and approved by hand (see `generator/data/approved.json`), and reshuffles if a game runs through all of them.
