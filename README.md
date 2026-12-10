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

**Random encounters** (Off / 10 / 20 / 35 / 50%) can trigger between phrases:

- Superpowers: Super Speed, Time Warp, Heroic Boost, Double Trouble
- Silencer encounters: Silence Ray, Power Drain, Cat Got Your Tongue?, Slow Motion,
  Broken Record, Solo Mission

The Silencer's "device takeover" glitch effect can be switched off in settings or from the pause menu.

## Files

| Path | What it is |
|---|---|
| `index.html` | The whole game: markup, styles, logic and the puzzle deck |
| `silencer.jpg`, `silencer-ray.jpg`, `silencer-shh.jpg` | The Silencer: menu portrait and encounter poses |
| `team-red.jpg`, `team-blue.jpg`, `teams.jpg` | League art from the red-vs-blue group illustration |
| `h/` | Individual hero poses (`r-` red league, `b-` blue league) |

## Editing puzzles

The deck is the `P` array near the top of the script in `index.html`. Each entry is
`[id, 'Scrambled phrase', 'Answer']`, for example:

```js
[106,'Pee Suck Ache','Piece of cake'],
```

IDs must be unique and never reused. A saved game that points to a puzzle no longer in the deck is discarded on load. The deck holds 254 puzzles, all made by the generator in `generator/` and approved by hand (see `generator/data/approved.json`), and reshuffles if a game runs through all of them.
