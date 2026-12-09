"""Tunable weights. Defaults live here; generator/config.json overrides any of them."""
import json
import os

DEFAULTS = {
    "weights": {
        "vowel_consonant": 2.5,
        "consonant_default": 1.6,
        "vowel_default": 2.0,
        "schwa_schwa": 0.15,
        "schwa_vowel": 0.5,
        "schwa_tense": 1.1,
        "stress_lost": 0.35,
        "stress_added": 0.1,
        "drop_schwa": 0.6,
        "drop_vowel": 2.0,
        "drop_consonant": 1.4,
        "add_schwa": 0.7,
        "add_vowel": 2.0,
        "add_consonant": 1.4,
    },
    # Consonants that are commonly dropped or added in connected speech cost less.
    "drop_consonant": {"HH": 0.45, "T": 0.65, "D": 0.6, "Y": 0.9, "R": 1.0, "N": 1.0},
    "add_consonant": {"HH": 0.45, "T": 0.8, "D": 0.75, "Y": 0.9},
    # Pairwise substitution costs (symmetric). Vowels compare without stress digits.
    "similarity": {
        "T~D": 0.3, "P~B": 0.6, "K~G": 0.6, "S~Z": 0.3, "F~V": 0.6, "TH~DH": 0.2,
        "CH~JH": 0.55, "SH~ZH": 0.4, "TH~F": 0.85, "DH~D": 0.75, "TH~T": 0.85,
        "N~NG": 0.5, "M~N": 0.75, "S~SH": 0.85, "CH~SH": 0.75, "JH~ZH": 0.6,
        "W~HH": 1.0, "L~R": 1.2,
        "AA~AO": 0.2, "AH~AA": 0.7, "AH~UH": 0.45, "AH~IH": 0.5, "AH~EH": 0.6,
        "AH~AO": 0.75, "IH~IY": 0.6, "EH~AE": 0.6, "EH~IH": 0.6, "EH~EY": 0.7,
        "UH~UW": 0.55, "OW~AO": 0.75, "AA~AE": 0.9, "AE~AH": 0.75, "AW~AA": 1.0,
        "AW~OW": 1.0, "IY~EY": 1.1, "AY~AA": 1.1,
    },
    "search": {
        "min_zipf": 3.0,          # wordfreq Zipf floor for puzzle words
        "match_base": 0.5,        # per-word phonetic budget: base + slack * phones
        "match_slack": 0.25,
        "beam": 120,
        "candidates": 20,
        "max_variants": 16,       # answer pronunciation combinations to try
    },
    "scoring": {
        "phonetic_per_phone": 52.0,   # points lost per unit of cost per answer phone
        "syllable_mismatch": 3.0,     # points lost per syllable gained or lost
        "min_phonetic": 35.0, "min_answer_syllables": 3,
        "accept": 80.0,
        "revise": 70.0,
    },
    # Weights fitted to the first human review (batch-001): a one-word answer has no
    # word breaks to hide, so the "answer_breaks" term keeps it from rating as Expert.
    "difficulty": {"medium": 0.52, "hard": 0.65, "expert": 0.75,
                   "w_disruption": 0.30, "w_visual": 0.30, "w_stress": 0.20, "w_answer_breaks": 0.10},
}


def _merge(a, b):
    for k, v in b.items():
        if isinstance(v, dict) and isinstance(a.get(k), dict):
            _merge(a[k], v)
        else:
            a[k] = v
    return a


def load(path=None):
    cfg = json.loads(json.dumps(DEFAULTS))
    path = path or os.path.join(os.path.dirname(__file__), "..", "config.json")
    if os.path.exists(path):
        _merge(cfg, json.load(open(path)))
    return cfg


CONFIG = load()
