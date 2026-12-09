"""100-point puzzle scoring, difficulty prediction and diagnostics.

  Phonetic accuracy        40  weighted edit distance between puzzle and answer
                               phonemes per answer phone, plus syllable mismatches
  Word-boundary disruption 25  measured on phoneme positions: answer boundaries
                               removed, new ones added, words merged or split,
                               sounds moved across a boundary
  Visual deception         20  shared words and stems, homophone-for-word swaps,
                               shared spelling fragments, overall look-alike
  Answer familiarity       10  from the phrase database (editorial 1 to 5 rating)
  Natural puzzle words      5  familiar, real words that are easy to read aloud
"""
import difflib
import itertools

from .config import CONFIG
from .lexicon import word_info
from .phonetics import align, as_read, is_vowel, pronunciations, syllables
from .search import _stem, answer_streams

FUNCTION = set("a an the of to and or in on at for with by is it as be are was i you he she we they my your his her its our their this that".split())


def _map_bounds(pairs, p_bounds):
    """Puzzle word boundaries (puzzle phone indices) -> answer phone indices."""
    out = []
    for b in p_bounds:
        t_pos = 0
        for pi, ti, _ in pairs:
            if pi is not None and pi >= b:
                break
            if ti is not None:
                t_pos = ti + 1
        out.append(t_pos)
    return out


def _best_alignment(puzzle_words, phrase, puzzle_phones=None):
    cfg = CONFIG["search"]
    if puzzle_phones:
        p_options = [[tuple(p)] for p in puzzle_phones]
    else:
        p_options = [as_read(w, pronunciations(w, reduced=True))[:3] for w in puzzle_words]
        if not all(p_options):
            missing = [w for w, p in zip(puzzle_words, p_options) if not p]
            raise KeyError("not in dictionary: " + ", ".join(missing))
    best = None
    for combo in itertools.islice(itertools.product(*p_options), 48):
        P = [t for p in combo for t in p]
        p_bounds, acc = [], 0
        for p in combo:
            acc += len(p)
            p_bounds.append(acc)
        for T, a_bounds, words in answer_streams(phrase, cfg["max_variants"]):
            cost, pairs = align(P, T)
            syl = abs(syllables(P) - syllables(T))
            key = cost + syl * 0.5
            if best is None or key < best[0]:
                best = (key, cost, pairs, P, T, list(combo), p_bounds, list(a_bounds), words, syl)
    return best


def score(puzzle, phrase, familiarity=3, puzzle_phones=None):
    sc = CONFIG["scoring"]
    pw = [w for w in puzzle.lower().split()]
    try:
        _, cost, pairs, P, T, combo, p_bounds, a_bounds, a_words, syl = _best_alignment(pw, phrase, puzzle_phones)
    except KeyError as e:
        return {"puzzle": puzzle.upper(), "answer": phrase, "difficulty": None, "qualityScore": 0,
                "scores": None, "puzzleWordCount": len(pw), "answerWordCount": len(phrase.split()),
                "status": "rejected",
                "diagnostics": {"verdict": "invented or unknown word", "reasons": [str(e).strip("'")]}}
    reasons = []

    # --- phonetic accuracy (40)
    per_phone = cost / max(1, len(T))
    phon = 40 - sc["phonetic_per_phone"] * per_phone - sc["syllable_mismatch"] * syl
    # dropping the first consonant of an answer word loses something listeners rely on
    starts = {0} | set(a_bounds[:-1])
    lost_onsets = sum(1 for pi, ti, c in pairs if pi is None and ti in starts and not is_vowel(T[ti]))
    phon -= 3.0 * lost_onsets
    if lost_onsets:
        reasons.append(f"drops {lost_onsets} word-initial consonant(s)")
    # a stressed answer vowel heard as a clearly different vowel changes the word
    bad_stressed = sum(1 for pi, ti, c in pairs if ti is not None and pi is not None
                       and is_vowel(T[ti]) and T[ti][2] == "1" and c >= 1.0)
    phon -= 2.5 * bad_stressed
    if bad_stressed:
        reasons.append(f"{bad_stressed} stressed vowel(s) changed")
    phon = max(0.0, min(40.0, phon))
    if syl:
        reasons.append(f"syllable count differs by {syl}")
    worst = sorted((c for _, _, c in pairs if c > 0.9), reverse=True)
    if worst:
        reasons.append(f"{len(worst)} strong sound mismatch(es)")

    # --- word-boundary disruption (25), on answer phoneme positions
    n = len(T)
    A = set(a_bounds[:-1])
    Bp = set(_map_bounds(pairs, p_bounds[:-1])) - {0, n}
    kept = A & Bp
    removed = 1 - len(kept) / len(A) if A else (1.0 if Bp else 0.0)
    new = len(Bp - A)
    shifted = sum(1 for b in Bp - A if any(abs(b - a) <= 2 for a in A))
    edges = [0] + sorted(Bp) + [n]
    spans = list(zip(edges, edges[1:]))
    a_edges = [0] + a_bounds
    a_spans = list(zip(a_edges, a_edges[1:]))
    merged = sum(1 for s, e in spans if any(s < a < e for a in A))
    split = sum(1 for s, e in a_spans if any(s < b < e for b in Bp))
    nw = max(1, len(a_words))
    disr = 25 * (0.45 * removed + 0.2 * min(1, new / nw) + 0.35 * min(1, (merged + split) / (2 * nw)))
    if kept:
        reasons.append(f"keeps {len(kept)} of {len(A)} answer word boundaries")

    # --- visual deception (20)
    vis = 20.0
    ans_l = [w.lower().strip(".,!?") for w in a_words]
    shared = [w for w in pw if w in ans_l]
    for w in shared:
        vis -= 1.5 if w in FUNCTION else 6.0
    stems = {_stem(w) for w in ans_l if w not in FUNCTION}
    stem_hits = [w for w in pw if w not in ans_l and _stem(w) in stems]
    vis -= 4.0 * len(stem_hits)
    # homophone swap: a puzzle word sitting exactly on one answer word
    a_set = set(a_spans)
    swaps = [pw[k] for k, sp in enumerate(spans) if sp in a_set and k < len(pw) and pw[k] not in ans_l]
    vis -= 3.0 * len(swaps)
    # keeping the answer's own word breaks makes it read like a transliteration
    if A:
        vis -= 7.0 * len(kept) / len(A)
    # spelling fragments: each puzzle word that is a chunk of an answer word's spelling
    # (SIDE KICK for sidekick, HAM BERG for hamburger) gives the answer away
    frags = 0
    content = [a for a in ans_l if a not in FUNCTION]
    for w in pw:
        if w in ans_l or len(w) < 3:
            continue
        for a in content:
            if w in a or (len(a) >= 3 and a in w):
                frags += 2
                break
            m = difflib.SequenceMatcher(None, a, w).find_longest_match(0, len(a), 0, len(w))
            if m.size >= 4:
                frags += 1
                break
    vis -= 3.5 * frags
    # share of the answer's letters that sit, spelled the same, inside puzzle words
    covered = 0
    for a in content:
        hit = 0
        for w in pw:
            m = difflib.SequenceMatcher(None, a, w, autojunk=False).find_longest_match(0, len(a), 0, len(w))
            if m.size >= 3:
                hit += m.size
        covered += min(hit, len(a))
    coverage = covered / max(1, sum(len(a) for a in content))
    if "".join(pw) == "".join(ans_l):
        vis -= 10.0
        reasons.append("puzzle is the answer re-spaced")
    look = difflib.SequenceMatcher(None, "".join(ans_l), "".join(pw)).ratio()
    vis -= max(0.0, look - 0.4) * 12
    vis = max(0.0, vis)
    if shared:
        reasons.append("reuses answer word(s): " + ", ".join(shared))
    if swaps:
        reasons.append("one-for-one homophone swap(s): " + ", ".join(swaps))
    if stem_hits or frags:
        reasons.append("shares spelling fragments with the answer")

    # --- familiarity (10)
    fam = max(0.0, min(10.0, familiarity * 2.0))

    # --- natural puzzle words (5)
    nat = 5.0
    infos = [word_info(w) for w in pw]
    for w, inf in zip(pw, infos):
        nat -= max(0.0, 3.8 - inf["zipf"]) * 1.2
        if inf["name"]:
            nat -= 0.6
        if not (inf["common"] or inf["name"]):
            nat -= 1.5
    nat = max(0.0, nat)

    total = round(phon + disr + vis + fam + nat, 1)

    # --- difficulty: misdirection, not length, and never poor sound
    vp = [(P[pi], T[ti]) for pi, ti, _ in pairs if pi is not None and ti is not None and is_vowel(P[pi]) and is_vowel(T[ti])]
    stress_mis = sum(1 for a, b in vp if a[2] != b[2]) / max(1, len(vp))
    dc = CONFIG["difficulty"]
    breaks = min(1.0, (len(ans_l) - 1) / 2)
    parts = [(dc["w_disruption"], disr / 25), (dc["w_visual"], vis / 20),
             (dc["w_stress"], min(1.0, stress_mis * 2)), (dc["w_answer_breaks"], breaks)]
    d_index = sum(w * v for w, v in parts) / sum(w for w, _ in parts)
    level = "Expert" if d_index >= dc["expert"] else "Hard" if d_index >= dc["hard"] else "Medium" if d_index >= dc["medium"] else "Easy"

    if "".join(pw) == "".join(ans_l):
        status, verdict = "rejected", "the puzzle is the answer with new spaces"
    elif sum(1 for t in T if is_vowel(t)) < sc.get("min_answer_syllables", 0):
        status, verdict = "rejected", "the answer is too short to disguise"
    elif phon < sc["min_phonetic"]:
        status, verdict = "rejected", f"phonetic accuracy {phon:.1f} is below {sc['min_phonetic']:.0f}"
    elif total < sc["revise"]:
        status, verdict = "rejected", f"total {total} is below {sc['revise']:.0f}"
    elif coverage >= 0.5:
        status, verdict = "needs_revision", f"{coverage:.0%} of the answer is spelled out inside the puzzle"
    elif total < sc["accept"]:
        status, verdict = "needs_revision", f"total {total} is in the revise band"
    else:
        status = "pending_review"
        verdict = ("exceptional" if total >= 90 else "acceptable") + f" ({total})"

    def show(pairs):
        out = []
        for pi, ti, c in pairs:
            a = P[pi] if pi is not None else "-"
            b = T[ti] if ti is not None else "-"
            out.append(f"{a}:{b}" + (f"({c:g})" if c else ""))
        return " ".join(out)

    return {
        "puzzle": " ".join(w.upper() for w in pw),
        "answer": phrase,
        "difficulty": level,
        "qualityScore": total,
        "scores": {
            "phoneticAccuracy": round(phon, 1),
            "wordBoundaryDisruption": round(disr, 1),
            "visualDeception": round(vis, 1),
            "answerFamiliarity": round(fam, 1),
            "naturalPuzzleWords": round(nat, 1),
        },
        "puzzleWordCount": len(pw),
        "answerWordCount": len(a_words),
        "status": status,
        "diagnostics": {
            "verdict": verdict,
            "reasons": reasons,
            "answerPhonemes": " ".join(T),
            "puzzlePhonemes": " | ".join(" ".join(p) for p in combo),
            "alignment": show(pairs),
            "editDistance": round(cost, 3),
            "answerBoundaries": sorted(A),
            "puzzleBoundaries": sorted(Bp),
            "merged": merged, "split": split, "shifted": shifted,
            "stressMismatch": round(stress_mis, 2),
            "difficultyIndex": round(d_index, 3),
            "spellingCoverage": round(coverage, 2),
        },
    }
