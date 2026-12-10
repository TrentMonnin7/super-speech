# Super Speech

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

- **Classic Missions:** 3 phrases per mission, 90 seconds, speed bonus for solving all three
  (+3 / +2 / +1 by time left), and an Ambush phase where the rival league can steal phrases
  that were retreated from or not reached. First to 30.
- **Rapid Fire:** as many phrases as possible in 60 seconds, no steals or bonuses. First to 50.

Both leagues always play the same number of missions. Ties go to a Final Showdown.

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
| Super Speed | +2 if I GOT IT! is tapped within 5 seconds and the answer is right |

The Silencer's "device takeover" glitch effect can be switched off in settings or from the pause
menu. It is shorter with reduced motion, and you can tap it to skip it.

To add or remove a card, edit `CARDS` in `encounters.js`. Each card has an id, name, type,
description, effect, params, eligibility rule, enforcement, art and icon.

## Files

| Path | What it is |
|---|---|
| `index.html` | The game: markup, styles, logic and the puzzle deck |
| `flipbook.js` | Comic-book page-flip component: the intro (once per browser session, skippable, reduced-motion aware) and short riffles for transitions, e.g. `SSFlip.play({count:4, duration:650, cover:false, finale:false})` |
| `sfx/page-flip.mp3` | Page-flip sound sprite for the intro (cover swish + six page flicks), cut from "Flipping pages of a book" by freesound_community (Pixabay) |
| `sfx/heroic-arrival.mp3` | Theme music "Heroic Arrival" (made with Suno, supplied by the game's owner). Loops on the landing, How to play, setup and victory screens, never during a game; toggle top right, remembered |
| `encounters.js` | Encounter engine: the 16 cards, roll, eligibility, hints, timers, scoring (no DOM) |
| `tests/` | `node --test tests/encounters.test.js` (engine) and `node tests/e2e.js`, `node tests/intro.e2e.js` and `node tests/music.e2e.js` (browser, need `python3 -m http.server 8766`) |
| `landing.jpg` | Landing-page art (title, both Hero Leagues and The Silencer) |
| `silencer.jpg`, `silencer-ray.jpg`, `silencer-shh.jpg` | The Silencer: portrait and encounter poses |
| `team-red.jpg`, `team-blue.jpg`, `teams.jpg` | League art from the red-vs-blue group illustration |
| `h/` | Individual hero poses (`r-` red league, `b-` blue league) |

## Editing puzzles

The deck is the `P` array near the top of the script in `index.html`. Each entry is
`[id, 'Scrambled phrase', 'Answer', 'Category']`, for example:

```js
[106,'Pee Suck Ache','Piece of cake','Food'],
```

The category comes from the generator's metadata and feeds Super Intelligence (display names are in
`CATEGORY_NAMES` in `encounters.js`). A puzzle with no category is simply never given that card.

IDs must be unique and never reused. A saved game that points to a puzzle no longer in the deck is discarded on load. The deck holds 279 puzzles, all made by the generator in `generator/` and approved by hand (see `generator/data/approved.json`), and reshuffles if a game runs through all of them.
