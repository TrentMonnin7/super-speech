"""Puzzle-word vocabulary and its phoneme trie (the searchable phonetic index).

A puzzle word must be a real, familiar word: in CMUdict, common in English
(wordfreq Zipf score), family-friendly, and either an ordinary lowercase
dictionary word or a well-known name (names are allowed but marked, so scoring
can charge a little for them).
"""
import functools

from english_words import get_english_words_set
from wordfreq import zipf_frequency

from .config import CONFIG
from .phonetics import CMU, as_read, norm

BLOCK = set("""
ass asses damn dammit hell crap piss pissed shit fuck sex sexy porn nazi nazis rape raped slut whore
dick dicks cock tit tits boob boobs nude naked kill killed kills killing die died dies dead death gay
negro jew jews kkk bitch bastard anal anus penis vagina semen cum hoe hoes pimp drug drugs meth heroin
cocaine weed bong suicide murder gun guns slave slaves hitler isis
""".split())

# Short tokens that CMUdict spells out but players would read as letters.
NOT_WORDS = {"mr", "mrs", "dr", "st", "co", "inc", "ltd", "vs", "etc", "tv", "uk", "us", "usa", "ok",
             "de", "le", "la", "du", "del", "von", "el", "il", "der", "die", "das", "les", "des", "lo", "mi", "mu", "nu", "xi", "pi"}

# Interjections, slang and fragments: real enough to be in a dictionary, but not the
# ordinary words a puzzle should be built from.
SLANG = set("""
huh uh um umm ah ahh aw eh er ew ha hah heh hm hmm mm oh ooh ow oy ugh ur ya yah yeah yep yup yo
nah na ne sup mun lol omg wow whoa oops hey hi bye ho hee haw boo shh ssh tsk psst gee jeez yay
ok okay em en es ex un ye thee thou thy thine nay aye ere oft tis twas ain gonna wanna gotta lemme
dunno ima imma cuz coz ma pa mom' da dat dis dem tho thru nite lite kinda sorta outta
""".split())


# One- and two-letter words a player reads as words, not as letters or abbreviations.
SHORT_OK = set("a i o an as at be by do go he if in is it me my no of on or ox so to up we ax".split())

# Three-letter tokens that pass the dictionary and frequency checks but read as
# abbreviations, plurals of letters, or fragments.
SHORT_BLOCK = set("ers ast wat ons tis nye tho cal mel ian sen ave rep sec min max app ads abs aka cos tan".split())


@functools.lru_cache(maxsize=1)
def _dictionary():
    words = get_english_words_set(["web2"], alpha=True, lower=False)
    lower = {w for w in words if w.islower()}
    names = {w.lower() for w in words if w[:1].isupper()} - lower
    return lower, names


def word_info(w):
    lower, names = _dictionary()
    return {"zipf": zipf_frequency(w, "en"), "common": w in lower, "name": w in names and w not in lower}


@functools.lru_cache(maxsize=4)
def build(min_zipf=None):
    """List of (word, phones, zipf, is_name). Homophones keep only their best spelling."""
    min_zipf = CONFIG["search"]["min_zipf"] if min_zipf is None else min_zipf
    lower, names = _dictionary()
    best = {}
    for w, prons in CMU.items():
        if not w.isalpha() or w in BLOCK or w in NOT_WORDS or w in SLANG or w in SHORT_BLOCK:
            continue
        if len(w) <= 2 and w not in SHORT_OK:
            continue
        common, name = w in lower, (w in names)
        if not (common or name):
            continue
        z = zipf_frequency(w, "en")
        if z < min_zipf or (name and not common and z < 4.0):
            continue
        if len(w) == 3 and z < 3.6:
            continue
        for p in as_read(w, prons):
            ph = norm(p)
            rank = (common, z)
            if ph not in best or rank > best[ph][0]:
                best[ph] = (rank, w, z, not common)
    return [(w, ph, z, nm) for ph, (_, w, z, nm) in best.items()]


class Node:
    __slots__ = ("kids", "words")

    def __init__(self):
        self.kids, self.words = {}, []


@functools.lru_cache(maxsize=4)
def trie(min_zipf=None):
    root = Node()
    for w, ph, z, nm in build(min_zipf):
        n = root
        for t in ph:
            n = n.kids.setdefault(t, Node())
        n.words.append((w, ph, z, nm))
    return root
