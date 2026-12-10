"""Phonemes, pronunciations and the weighted phonetic distance.

Phones are ARPAbet. Vowels are tokens like "AH0" / "AH1": the stress digit is kept
as 0 (unstressed) or 1 (primary or secondary stress), so stress takes part in
matching. ER is split into AH + R so that "her" and "a r..." can line up.
"""
import functools
import re

import cmudict

from .config import CONFIG

VOWELS = {"AA", "AE", "AH", "AO", "AW", "AY", "EH", "ER", "EY", "IH", "IY", "OW", "OY", "UH", "UW"}
WEAK = {"AH", "IH", "UH"}  # vowels that collapse to schwa when unstressed
LAX = {"AH", "IH", "UH", "EH", "AE"}

CMU = cmudict.dict()

# Connected-speech forms that CMUdict lacks. Each answer word gets these as well as
# its dictionary pronunciations, so "and" may be heard as "n" and "of" as "uh".
REDUCED = {
    "and": [["AH0", "N", "D"], ["AH0", "N"], ["N"]],
    "the": [["DH", "AH0"], ["DH", "IY0"]],
    "a": [["AH0"]], "an": [["AH0", "N"]],
    "to": [["T", "AH0"], ["T", "UW1"]],
    "of": [["AH0", "V"], ["AH0"]],
    "for": [["F", "ER0"], ["F", "AO1", "R"]],
    "you": [["Y", "AH0"], ["Y", "UW1"]],
    "your": [["Y", "ER0"], ["Y", "AO1", "R"]],
    "or": [["ER0"], ["AO1", "R"]],
    "at": [["AH0", "T"]], "from": [["F", "R", "AH0", "M"]],
    "them": [["DH", "AH0", "M"]], "can": [["K", "AH0", "N"]],
    "was": [["W", "AH0", "Z"]], "as": [["AH0", "Z"]], "than": [["DH", "AH0", "N"]],
    "that": [["DH", "AH0", "T"]], "in": [["IH0", "N"], ["AH0", "N"]],
    "is": [["IH0", "Z"]], "it": [["IH0", "T"]], "on": [["AA1", "N"], ["AO1", "N"]],
    "with": [["W", "IH1", "TH"], ["W", "IH1", "DH"]],
    "going": [["G", "OW1", "IH0", "NG"]], "gonna": [["G", "AH1", "N", "AH0"]],
    "him": [["IH0", "M"], ["HH", "IH1", "M"]], "her": [["ER0"], ["HH", "ER1"]],
    "his": [["IH0", "Z"], ["HH", "IH1", "Z"]],
}

# Words CMUdict does not know, so they can appear in answers.
EXTRA = {
    "mcdonald's": [["M", "AH0", "K", "D", "AA1", "N", "AH0", "L", "D", "Z"]],
    "incredibles": [["IH2", "N", "K", "R", "EH1", "D", "AH0", "B", "AH0", "L", "Z"]],
    "thrones": [["TH", "R", "OW1", "N", "Z"]],
    "squarepants": [["S", "K", "W", "EH1", "R", "P", "AE2", "N", "T", "S"]],
    "zookeeper": [["Z", "UW1", "K", "IY2", "P", "ER0"]],
    "sharpener": [["SH", "AA1", "R", "P", "AH0", "N", "ER0"]],
    # CMUdict has her-MEE-oh-nee; the Harry Potter name is her-MY-oh-nee.
    "hermione": [["HH", "ER0", "M", "AY1", "AH0", "N", "IY0"], ["HH", "ER0", "M", "AY1", "OW0", "N", "IY0"]],
    "supervillain": [["S", "UW1", "P", "ER0", "V", "IH2", "L", "AH0", "N"]],
    # Celebrity names missing from CMUdict (batch 6). Used for answers only, never as puzzle words.
    "zendaya": [["Z", "EH0", "N", "D", "EY1", "AH0"]],
    "gosling": [["G", "AA1", "Z", "L", "IH0", "NG"]],
    "hemsworth": [["HH", "EH1", "M", "Z", "W", "ER0", "TH"]],
    "shania": [["SH", "AH0", "N", "AY1", "AH0"]],
    "dogg": [["D", "AA1", "G"]],
    "kanye": [["K", "AA1", "N", "Y", "EY0"]],
    "eilish": [["AY1", "L", "IH0", "SH"]],
    "usain": [["Y", "UW0", "S", "EY1", "N"]],
    "messi": [["M", "EH1", "S", "IY0"]],
    "elon": [["IY1", "L", "AA0", "N"]],
    "bezos": [["B", "EY1", "Z", "OW0", "S"]],
    "seacrest": [["S", "IY1", "K", "R", "EH2", "S", "T"]],
    "momoa": [["M", "OW0", "M", "OW1", "AH0"]],
    "gadot": [["G", "AH0", "D", "OW1", "T"]],
    "latifah": [["L", "AH0", "T", "IY1", "F", "AH0"]],
    "salma": [["S", "AA1", "L", "M", "AH0"]],
    "rogen": [["R", "OW1", "G", "AH0", "N"]],
    "carell": [["K", "AH0", "R", "EH1", "L"]],
    "cena": [["S", "IY1", "N", "AH0"]],
    "minaj": [["M", "IH0", "N", "AA1", "ZH"]],
    "trebek": [["T", "R", "AH0", "B", "EH1", "K"]],
    "hiddleston": [["HH", "IH1", "D", "AH0", "L", "S", "T", "AH0", "N"]],
    "idris": [["IH1", "D", "R", "IH0", "S"]],
    "elba": [["EH1", "L", "B", "AH0"]],
    "dench": [["D", "EH1", "N", "CH"]],
    "mckellen": [["M", "AH0", "K", "EH1", "L", "AH0", "N"]],
    "idina": [["IH0", "D", "IY1", "N", "AH0"]],
    "groban": [["G", "R", "OW1", "B", "AH0", "N"]],
    "buble": [["B", "UW1", "B", "L", "EY0"]],
    "bocelli": [["B", "OW0", "CH", "EH1", "L", "IY0"]],
    "lohan": [["L", "OW1", "AH0", "N"]],
    "kahlo": [["K", "AA1", "L", "OW0"]],
    "sacagawea": [["S", "AE2", "K", "AH0", "JH", "AH0", "W", "IY1", "AH0"]],
    "lizzo": [["L", "IH1", "Z", "OW0"]],
    "cardi": [["K", "AA1", "R", "D", "IY0"]],
    "doja": [["D", "OW1", "JH", "AH0"]],
    "dua": [["D", "UW1", "AH0"]],
    "weeknd": [["W", "IY1", "K", "EH0", "N", "D"]],
}


def _spelled_out(word, phones):
    """True for a letter-by-letter reading (TAC as T-A-C): a short word with a vowel per letter."""
    letters = len(re.sub(r"[^a-z]", "", word))
    return letters <= 4 and sum(1 for t in phones if t[:2] in VOWELS) >= letters


def is_vowel(t):
    return t[:2] in VOWELS


def tok(p):
    base = re.sub(r"\d", "", p)
    if base in VOWELS:
        return base + ("0" if p.endswith("0") else "1")
    return base


def norm(phones):
    """CMUdict pronunciation -> tuple of tokens (stress 0/1, ER -> AH R)."""
    out = []
    for p in phones:
        t = tok(p)
        if t.startswith("ER"):
            out += ["AH" + t[2], "R"]
        else:
            out.append(t)
    return tuple(out)


def clean(word):
    return word.lower().strip(".,!?;:\"()")


def pronunciations(word, reduced=True):
    """All pronunciations of a word, reduced connected-speech forms first."""
    w = clean(word)
    out = []
    srcs = (REDUCED.get(w, []) if reduced else []) + EXTRA.get(w, []) + CMU.get(w, [])
    for p in srcs:
        n = norm(p)
        if n not in out:
            out.append(n)
    if len(out) > 1:
        kept = [n for n in out if not _spelled_out(w, n)]
        out = kept or out
    return out


def as_read(word, prons):
    """How a reader sounds out a puzzle word: a written H is said when the dictionary allows it
    (HERB as "herb", not "erb")."""
    if clean(word).startswith("h") and clean(word) not in REDUCED:
        said = [p for p in prons if p and p[0] == "HH"]
        if said:
            return said
    return prons


def syllables(phones):
    return sum(1 for t in phones if is_vowel(t))


# ------------------------------------------------------------ similarity
def _table():
    t = {}
    for key, c in CONFIG["similarity"].items():
        a, b = key.split("~")
        t[(a, b)] = t[(b, a)] = c
    return t


SIM = _table()
W = CONFIG["weights"]


@functools.lru_cache(maxsize=None)
def sub(a, b):
    """Cost of puzzle phone `a` being heard where the answer has phone `b`."""
    if a == b:
        return 0.0
    va, vb = is_vowel(a), is_vowel(b)
    if va != vb:
        return W["vowel_consonant"]
    if not va:
        return SIM.get((a, b), W["consonant_default"])
    ba, bb = a[:2], b[:2]
    sa, sb = a[2] == "1", b[2] == "1"
    if ba == bb:
        # same vowel, stress differs. Losing the answer's stress hurts more.
        return W["stress_lost"] if sb and not sa else W["stress_added"]
    if not sa and not sb and ba in WEAK and bb in WEAK:
        return W["schwa_schwa"]
    base = SIM.get((ba, bb), W["vowel_default"])
    # An unstressed schwa can be heard as a short lax vowel, but not as a full
    # tense vowel or diphthong ("I", "O" do not stand in for "a").
    if (not sa or not sb) and (ba in WEAK or bb in WEAK) and ba in LAX and bb in LAX:
        base = min(base, W["schwa_vowel"])
    elif (not sb) and bb in WEAK:
        base = min(base, W["schwa_tense"])
    if sb and not sa:
        base += W["stress_lost"]
    return base


def dele(b):
    """Cost of an answer phone that the puzzle leaves out."""
    if is_vowel(b):
        return W["drop_schwa"] if b[2] == "0" and b[:2] in WEAK else W["drop_vowel"]
    return CONFIG["drop_consonant"].get(b, W["drop_consonant"])


def ins(a):
    """Cost of an extra phone that the puzzle adds."""
    if is_vowel(a):
        return W["add_schwa"] if a[2] == "0" and a[:2] in WEAK else W["add_vowel"]
    return CONFIG["add_consonant"].get(a, W["add_consonant"])


def align(P, T):
    """Weighted edit-distance alignment of puzzle phones P to answer phones T.

    Returns (cost, pairs) where pairs is a list of (p_index|None, t_index|None, cost).
    """
    n, m = len(P), len(T)
    INF = float("inf")
    D = [[INF] * (m + 1) for _ in range(n + 1)]
    B = [[None] * (m + 1) for _ in range(n + 1)]
    D[0][0] = 0.0
    for i in range(n + 1):
        for j in range(m + 1):
            d = D[i][j]
            if d == INF:
                continue
            if i < n and j < m:
                c = d + sub(P[i], T[j])
                if c < D[i + 1][j + 1]:
                    D[i + 1][j + 1], B[i + 1][j + 1] = c, (i, j, "s")
            if i < n:
                c = d + ins(P[i])
                if c < D[i + 1][j]:
                    D[i + 1][j], B[i + 1][j] = c, (i, j, "i")
            if j < m:
                c = d + dele(T[j])
                if c < D[i][j + 1]:
                    D[i][j + 1], B[i][j + 1] = c, (i, j, "d")
    pairs, i, j = [], n, m
    while (i, j) != (0, 0):
        pi, pj, op = B[i][j]
        if op == "s":
            pairs.append((pi, pj, round(sub(P[pi], T[pj]), 3)))
        elif op == "i":
            pairs.append((pi, None, round(ins(P[pi]), 3)))
        else:
            pairs.append((None, pj, round(dele(T[pj]), 3)))
        i, j = pi, pj
    pairs.reverse()
    return D[n][m], pairs
