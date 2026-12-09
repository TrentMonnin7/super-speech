"""Tests for phonetic matching, segmentation and scoring.

Run from generator/:  python3 -m pytest -q
"""
import pytest

from superspeech_gen.lexicon import build
from superspeech_gen.phonetics import align, dele, ins, norm, pronunciations, sub, syllables
from superspeech_gen.pipeline import candidates_for
from superspeech_gen.scoring import score
from superspeech_gen.search import answer_streams, generate


# ---------------------------------------------------------------- phonemes
def test_norm_keeps_stress_and_splits_er():
    assert norm(["HH", "ER1"]) == ("HH", "AH1", "R")
    assert norm(["AH0", "B", "AW2", "T"]) == ("AH0", "B", "AW1", "T")


def test_reduced_forms_come_first():
    assert pronunciations("and")[0] == ("AH0", "N", "D")
    assert ("N",) in pronunciations("and")
    assert ("AH0",) in pronunciations("of")


def test_syllables():
    assert syllables(pronunciations("banana")[0]) == 3


# ---------------------------------------------------------------- similarity
def test_identical_is_free_and_costs_are_symmetric_for_consonants():
    assert sub("T", "T") == 0
    assert sub("T", "D") == sub("D", "T")


def test_natural_variation_is_cheap():
    assert sub("D", "T") < 0.5            # American flap
    assert sub("AH0", "IH0") < 0.3        # schwa ~ schwa
    assert sub("TH", "DH") < 0.3


def test_real_differences_are_expensive():
    assert sub("AY1", "IH1") >= 1.5       # "time" is not "tim"
    assert sub("AY1", "AH0") >= 1.0       # a diphthong is not a schwa
    assert sub("K", "S") >= 1.5
    assert sub("AH1", "T") >= 2.0         # vowel for consonant
    assert dele("AE1") >= 2.0             # losing a stressed syllable
    assert ins("IY1") >= 2.0              # adding a syllable


def test_losing_stress_costs_more_than_adding_it():
    assert sub("AH0", "AH1") > sub("AH1", "AH0")


def test_alignment_exact_and_offsets():
    T = list(pronunciations("piece")[0] + pronunciations("of")[0] + pronunciations("cake")[0])
    cost, pairs = align(T, T)
    assert cost == 0 and len(pairs) == len(T)
    cost2, _ = align(T[:-1], T)           # drop the final K
    assert cost2 == pytest.approx(dele("K"))


# ---------------------------------------------------------------- lexicon
def test_lexicon_filters_slang_names_and_blocked_words():
    words = {w for w, *_ in build()}
    assert {"egg", "dull", "norman", "width"} <= words
    assert not words & {"huh", "sup", "ur", "pao", "damn"}


# ---------------------------------------------------------------- segmentation
def test_answer_streams_have_word_boundaries():
    streams = answer_streams("piece of cake", 16)
    T, bounds, words = streams[0]
    assert bounds[-1] == len(T) and len(bounds) == 3


def test_generation_resegments_instead_of_swapping_words():
    puzzles = {" ".join(c["words"]) for c in generate("piece of cake")}
    assert "pee suck ache" in puzzles      # boundary moved: pie|ce o|f cake -> pee|suck|ache


def test_generation_can_change_word_count():
    counts = {len(c["words"]) for c in generate("an arm and a leg")}
    assert len(counts) > 1


# ---------------------------------------------------------------- scoring
def test_reference_example_passes():
    r = score("A NORMAN DULL EGG", "An arm and a leg", 5)
    assert r["status"] == "pending_review"
    assert r["scores"]["phoneticAccuracy"] >= 35


def test_added_syllable_is_rejected():
    # "tap" puts a vowel between "great" and "power" that the answer does not have
    r = score("WIDTH GRAY TAP HOUR", "With great power", 4)
    assert r["status"] == "rejected"


@pytest.mark.parametrize("puzzle,answer", [
    ("YEW MUST BEE JOE KING", "You must be joking"),
    ("EYE SCREAM SAND WITCH", "Ice cream sandwich"),
    ("HISS TORY REPEATS IT SHELF", "History repeats itself"),
    ("HO LEE MOW LEE", "Holy moly"),
])
def test_transparent_puzzles_are_not_accepted(puzzle, answer):
    r = score(puzzle, answer, 4)
    assert r["status"] != "pending_review"


def test_unknown_words_are_rejected_not_crashed():
    r = score("YEW MUSS BEE", "You must be", 3)
    assert r["status"] == "rejected" and "not in dictionary" in r["diagnostics"]["reasons"][0]


def test_boundary_disruption_measured_on_phonemes():
    kept = score("PEACE OF CAKE", "Piece of cake", 4)
    moved = score("PEE SUCK ACHE", "Piece of cake", 4)
    assert moved["scores"]["wordBoundaryDisruption"] > kept["scores"]["wordBoundaryDisruption"] + 10
    assert moved["diagnostics"]["answerBoundaries"] != moved["diagnostics"]["puzzleBoundaries"]


def test_poor_sound_is_never_expert():
    # difficulty comes from misdirection; a bad match is rejected, not promoted
    for c in candidates_for("peanut butter", 4):
        if c["scores"]["phoneticAccuracy"] < 35:
            assert c["status"] == "rejected"


def test_scores_add_up():
    r = score("PEE SUCK ACHE", "Piece of cake", 4)
    assert r["qualityScore"] == pytest.approx(sum(r["scores"].values()), abs=0.2)


def test_compound_self_split_is_not_accepted():
    from superspeech_gen.scoring import score
    assert score("SIDE KICK", "Sidekick", 5)["status"] == "rejected"
    for pz, ans in [("CALCULATE ARE", "Calculator"), ("TELL A SCOPE", "Telescope")]:
        r = score(pz, ans, 5)
        assert r["status"] != "pending_review", pz
        assert r["diagnostics"]["spellingCoverage"] >= 0.5


def test_true_resegmentation_has_no_spelling_coverage():
    from superspeech_gen.scoring import score
    r = score("PEE SUCK ACHE", "Piece of cake", 5)
    assert r["diagnostics"]["spellingCoverage"] == 0
    assert r["status"] == "pending_review"


def test_letter_spelled_readings_are_dropped():
    from superspeech_gen.phonetics import pronunciations
    assert pronunciations("tac") == [("T", "AE1", "K")]   # not T-A-C
    assert pronunciations("i") == [("AY1",)]               # one-letter words keep their reading


def test_one_word_answers_are_not_rated_expert_for_splitting():
    from superspeech_gen.scoring import score
    assert score("BY SICKLE", "Bicycle", 5)["difficulty"] in ("Easy", "Medium", "Hard")
    assert score("PEE SUCK ACHE", "Piece of cake", 5)["difficulty"] == "Expert"


def test_reviewer_giveaway_words_are_found():
    from superspeech_gen.cli import _giveaways
    assert _giveaways("VETERAN AIRY IN", "Veterinarian") == {"VETERAN"}
    assert _giveaways("PEE SUCK ACHE", "Piece of cake") == set()


def test_a_written_h_is_sounded_in_puzzle_words():
    from superspeech_gen.scoring import score
    r = score("RUB HERB AUNT", "Rubber band", 5)
    assert "HH" in r["diagnostics"]["puzzlePhonemes"]


def test_short_answers_are_rejected():
    from superspeech_gen.scoring import score
    r = score("LIE AN", "Lion", 5)
    assert r["status"] == "rejected" and "too short" in r["diagnostics"]["verdict"]
