# Masked Meanings puzzle generator

A standalone engine that turns familiar phrases into Masked Meanings puzzles: strings of real words that, read aloud, sound like the answer (`PEE SUCK ACHE` → *Piece of cake*). It is separate from the game. It never edits `../index.html` or any approved deck; everything it writes goes to `output/` with status `pending_review`.

## How it works

| Stage | Module | What it does |
|---|---|---|
| Pronunciation | `phonetics.py` | CMUdict (ARPAbet) lookups, stress normalised, ER split into AH + R, plus connected-speech variants (*and* → AH N, *of* → AH V, *to* → T AH, *the* → DH AH). |
| Lexicon | `lexicon.py` | About 17.5k usable puzzle words: wordfreq Zipf ≥ 3.0, real dictionary words, names only if very common, and blocklists for slurs, slang, abbreviations and foreign particles. Homophones collapse to their most common spelling. Words are stored in a phoneme trie. |
| Generation | `search.py` | The answer becomes one continuous phoneme stream with its word boundaries removed. A beam search walks the trie with a fuzzy (Levenshtein-over-trie) match, so words can merge, split, trade sounds and resegment. It penalises answer words, their stems, rare words and boundaries that land where the answer's did, and keeps diverse N-best results (at most two per boundary pattern). |
| Alignment | `phonetics.align` | A weighted phonetic edit distance. Natural variation is cheap: schwa swaps, T/D flaps, voicing pairs, dropped H. Lost syllables, important consonants, changed stressed vowels and stress shifts are expensive. |
| Scoring | `scoring.py` | The 100-point rubric: phonetic accuracy 40, boundary disruption 25 (measured on phoneme positions), visual deception 20, answer familiarity 10, natural words 5. It also assigns difficulty from misdirection, not length. |
| Pipeline | `pipeline.py`, `cli.py` | Scores every candidate, removes duplicate answers and puzzles, keeps alternatives and writes JSON with full diagnostics. |

### Acceptance rules (configurable in `config.py` or `config.json`)

- Phonetic accuracy below 35/40 → rejected, whatever the total.
- Total below 70 → rejected; 70–79 → needs revision; 80–89 acceptable; 90+ exceptional.
- The answer re-spaced (SIDE KICK) → rejected.
- Answers under 3 syllables → rejected (too short to disguise; `min_answer_syllables`).
- Half or more of the answer's letters spelled inside the puzzle (CALCULATE ARE) → needs revision.
- If no candidate passes, the phrase is rejected; nothing is padded out to hit a count.

## Usage

```bash
pip install -r requirements.txt
python3 -m pytest -q                                  # 29 tests
python3 -m superspeech_gen batch --top 50 --out output/batch-002.json
python3 -m superspeech_gen batch --phrases data/phrases-2.json --top 1000 --out output/batch-003.json
python3 -m superspeech_gen alternatives "Piece of cake" -n 20
python3 -m superspeech_gen score "PEE SUCK ACHE" "Piece of cake"
```

`batch` skips answers in `data/approved.json` and never re-offers a puzzle a reviewer rejected or sent back for revision (`data/reviews/*.json`). When a rejection says the puzzle was too visually close, the words that spelled out the answer are banned for that answer. The engine reads these files but never writes them; they are written from exported review decisions.

## Reviewing

Open `review/index.html` (serve the folder, e.g. `python3 -m http.server`, or use the published review artifact). From the review page you can:

- play each puzzle aloud and reveal its answer;
- approve, revise or reject it, with the standard reasons and a note;
- edit it, swap in a stored alternative or change its difficulty;
- export the results as JSON or CSV.

A hand-edited puzzle keeps its old scores until you rescore it with the `score` command. Only approved, exported puzzles should ever be added to the game deck, and only by hand.

## Phrase sets

- `data/phrases.json`: the first 397 answers (batches 1 and 2).
- `data/phrases-2.json`: 1,000 more, spread over 20 categories (batch 3).
- `data/phrases-3.json`: 1,000 multi-word phrases of 3+ syllables (batch 4).
- `data/phrases-reserve.json`: 585 more (run in batch 5).
- `data/phrases-5.json`: 302 more (batch 5, Expert only; other passing puzzles in `output/batch-005-nonexpert.json`).
- `data/phrases-6.json`: 445 more, 376 of them famous people (batch 6, Expert only; other passing puzzles in `output/batch-006-nonexpert.json`).

Only answers rated 4 or 5 for familiarity are included, since an unfamiliar answer can't score well.
