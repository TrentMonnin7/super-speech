"""Candidate generation: re-segment a phoneme stream into unrelated words.

1. `pieces(T, i)` walks the phoneme trie with a weighted edit-distance row
   (Levenshtein-over-trie), finding every vocabulary word that can cover a
   stretch of the answer stream starting at phone i, with its cost.
2. `segment()` runs a beam search over those pieces until the whole stream is
   covered. Beam scores lean toward low phonetic cost, familiar words, and
   word boundaries that do NOT fall where the answer's did.
3. Results are de-duplicated by their boundary pattern so the N-best list holds
   genuinely different segmentations, not spelling variants of one.
"""
from .config import CONFIG
from .lexicon import trie
from .phonetics import dele, ins, pronunciations, sub


def pieces(root, T, i, base, slack, maxlen=14):
    K = min(len(T) - i, maxlen)
    row0 = [0.0] * (K + 1)
    for k in range(1, K + 1):
        row0[k] = row0[k - 1] + dele(T[i + k - 1])
    out = {}
    stack = [(root, row0, 0)]
    while stack:
        node, row, depth = stack.pop()
        for ph, kid in node.kids.items():
            new = [row[0] + ins(ph)] + [0.0] * K
            for k in range(1, K + 1):
                t = T[i + k - 1]
                new[k] = min(row[k - 1] + sub(ph, t), row[k] + ins(ph), new[k - 1] + dele(t))
            d = depth + 1
            for w, wph, z, nm in kid.words:
                for k in range(1, K + 1):
                    if new[k] <= base + slack * max(k, d):
                        key = (w, i + k)
                        if key not in out or new[k] < out[key][0]:
                            out[key] = (new[k], wph, z, nm)
            if min(new) <= base + slack * (d + 2) and d < maxlen:
                stack.append((kid, new, d))
    return [(w, j, c, ph, z, nm) for (w, j), (c, ph, z, nm) in out.items()]


def answer_streams(phrase, max_variants):
    """Pronunciation combinations of the answer: (phones, word-end boundaries, words)."""
    words = [w for w in phrase.replace("-", " ").split() if w.strip(".,!?")]
    prons = [pronunciations(w) for w in words]
    missing = [w for w, p in zip(words, prons) if not p]
    if missing:
        raise KeyError("not in dictionary: " + ", ".join(missing))
    variants = [((), ())]
    for p in prons:
        variants = [(seq + v, b + (len(seq) + len(v),)) for seq, b in variants for v in p[:3]]
        variants = variants[:max_variants]
    return [(list(s), b, words) for s, b in variants]


def _stem(w):
    w = w.lower().strip(".,!?'")
    for suf in ("ing", "ed", "es", "s", "er", "ly"):
        if w.endswith(suf) and len(w) - len(suf) >= 3:
            return w[: -len(suf)]
    return w


def segment(T, bounds, answer_words, beam=None, nbest=None):
    cfg = CONFIG["search"]
    beam = beam or cfg["beam"]
    nbest = nbest or cfg["candidates"]
    root = trie()
    n = len(T)
    ans = {w.lower().strip(".,!?") for w in answer_words}
    stems = {_stem(w) for w in answer_words}
    inner = set(bounds) - {n}
    cache = {}
    agenda = {0: [(0.0, ())]}
    done = []
    for i in range(n):
        states = sorted(agenda.pop(i, []), key=lambda s: s[0])[:beam]
        if not states:
            continue
        if i not in cache:
            cache[i] = pieces(root, T, i, cfg["match_base"], cfg["match_slack"])
        for score, words in states:
            for w, j, c, ph, z, nm in cache[i]:
                pen = 0.0
                if w in ans:
                    pen += 4.0
                elif _stem(w) in stems:
                    pen += 2.5
                pen += max(0.0, 4.0 - z) * 0.5 + (0.4 if nm else 0.0)
                if len(ph) <= 1:
                    pen += 0.4
                if j in inner:
                    pen += 0.3
                if words and words[-1][0] == w:
                    pen += 1.5
                st = (score + 1.6 * c + pen + 0.12, words + ((w, ph, i, j, c),))
                (done if j == n else agenda.setdefault(j, [])).append(st)
    done.sort(key=lambda s: s[0])
    per_sig, seen_words, out = {}, set(), []
    for s, ws in done:
        sig = tuple(x[3] for x in ws)
        key = tuple(x[0] for x in ws)
        if key in seen_words:
            continue
        # At most two spellings per boundary pattern, so the list stays diverse.
        if per_sig.get(sig, 0) >= 2:
            continue
        seen_words.add(key)
        per_sig[sig] = per_sig.get(sig, 0) + 1
        out.append({"words": [x[0] for x in ws], "phones": [list(x[1]) for x in ws], "beam_score": round(s, 3)})
        if len(out) >= nbest * 3:
            break
    return out


def generate(phrase, nbest=None):
    """N-best raw candidates over every answer pronunciation, before final scoring."""
    cfg = CONFIG["search"]
    pool = {}
    for T, b, words in answer_streams(phrase, cfg["max_variants"]):
        for c in segment(T, b, words, nbest=nbest):
            key = " ".join(c["words"])
            if key not in pool or c["beam_score"] < pool[key]["beam_score"]:
                pool[key] = c
    return sorted(pool.values(), key=lambda c: c["beam_score"])
