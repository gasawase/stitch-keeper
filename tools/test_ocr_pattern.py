"""Tests for ocr_pattern.py's flagging rules and JSON. They use made-up
OCR output (hOCR), so they need no Tesseract, Ghostscript, or OCRmyPDF.

    python -m unittest discover -s tools -p "test_*.py"
"""

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ocr_pattern as ocr  # noqa: E402

PAGE_W, PAGE_H = 2550, 3300


def word(text, conf=96.0, line=1, par=1, block=1, left=None, top=None):
    """One made-up word, laid out left to right on its line."""
    return {"text": text, "conf": conf, "line": (block, par, line),
            "left": left if left is not None else 0, "top": top if top is not None else 100 * line,
            "width": 30 * len(text), "height": 40}


def line_words(text, line=1, par=1, confs=None, top=None):
    """Words of a made-up line, spaced out like real ones."""
    out, x = [], 200
    for i, t in enumerate(text.split()):
        w = word(t, (confs or {}).get(t, 96.0), line, par, left=x, top=top if top is not None else 100 * line + 200)
        out.append(w)
        x += w["width"] + 20
    return out


def filler(n, start_line=50):
    """n plain words so a page isn't 'very little text'."""
    return [word(f"knit{i}", line=start_line + i // 10, par=9, left=200 + (i % 10) * 200) for i in range(n)]


def hocr(lines, page=(PAGE_W, PAGE_H)):
    """Made-up hOCR, like OCRmyPDF keeps for each page. lines = [(line class,
    [(text, conf, left, top, right, bottom)])], all in one paragraph."""
    out = ["<?xml version='1.0' encoding='UTF-8'?>", "<html><body>",
           f"<div class='ocr_page' id='page_1' title='image \"x.png\"; bbox 0 0 {page[0]} {page[1]}; ppageno 0'>",
           "<div class='ocr_carea' title='bbox 0 0 10 10'><p class='ocr_par' title='bbox 0 0 10 10'>"]
    for cls, words in lines:
        out.append(f"<span class='{cls}' title='bbox 0 0 10 10; baseline 0 -11'>")
        for text, conf, l, t, r, b in words:
            out.append(f"<span class='ocrx_word' title='bbox {l} {t} {r} {b}; x_wconf {conf}'>{text}</span>")
        out.append("</span>")
    out.append("</p></div></div></body></html>")
    return "\n".join(out)


class ParseHocr(unittest.TestCase):
    def test_reads_words_confidences_and_page_size(self):
        w, h, words = ocr.parse_hocr(hocr([
            ("ocr_line", [("Cast", 96, 100, 200, 160, 240), ("{16)", 62, 170, 200, 210, 240)]),
            ("ocr_caption", [("Knit", 90, 100, 300, 160, 340)]),
        ]))
        self.assertEqual((w, h), (PAGE_W, PAGE_H))
        self.assertEqual([x["text"] for x in words], ["Cast", "{16)", "Knit"])
        self.assertEqual(words[1]["conf"], 62)
        self.assertEqual((words[1]["left"], words[1]["top"], words[1]["width"], words[1]["height"]), (170, 200, 40, 40))
        self.assertEqual(words[0]["line"], words[1]["line"])
        self.assertNotEqual(words[1]["line"], words[2]["line"])  # a caption is a line of its own

    def test_entities_and_quotes_are_text(self):
        words = ocr.parse_hocr(hocr([("ocr_line", [("11¾&quot;", 90, 1, 1, 5, 5), ("k2&amp;p2", 90, 6, 1, 9, 5)])]))[2]
        self.assertEqual([x["text"] for x in words], ['11¾"', "k2&p2"])

    def test_empty_words_are_skipped(self):
        self.assertEqual(ocr.parse_hocr(hocr([("ocr_line", [(" ", 95, 1, 1, 5, 5)])]))[2], [])

    def test_empty_file(self):
        self.assertEqual(ocr.parse_hocr(""), (0, 0, []))


class WordRules(unittest.TestCase):
    def reasons(self, text, conf=96, nxt=""):
        return ocr.word_reasons(word(text, conf), nxt)

    def test_low_confidence_numbers_are_flagged(self):
        self.assertIn("low confidence", self.reasons("15", 60))
        self.assertIn("low confidence", self.reasons("(16)", 74))
        self.assertIn("low confidence", self.reasons("½", 50))

    def test_low_confidence_words_without_numbers_are_not(self):
        self.assertEqual(self.reasons("knit", 40), [])

    def test_confident_numbers_are_fine(self):
        self.assertEqual(self.reasons("(16)", 75), [])
        self.assertEqual(self.reasons("104", 99), [])

    def test_curly_brackets_and_bars_next_to_digits(self):
        self.assertTrue(any("'{'" in r for r in self.reasons("{16)")))
        self.assertTrue(any("'{'" in r for r in self.reasons("(16}")))
        self.assertTrue(any("'|'" in r for r in self.reasons("|16)")))

    def test_percent_may_be_a_half(self):
        self.assertTrue(any("'%'" in r for r in self.reasons("42%")))
        self.assertTrue(any("'%'" in r for r in self.reasons("42%", nxt="(44)")))
        self.assertTrue(any("'%'" in r for r in self.reasons("42%", nxt="in")))
        self.assertEqual(self.reasons("100%", nxt="wool"), [])
        self.assertEqual(self.reasons("80%", nxt="Merino,"), [])

    def test_y2_may_be_a_half(self):
        self.assertTrue(any("'Y2'" in r for r in self.reasons("42Y2")))
        self.assertTrue(any("'Y2'" in r for r in self.reasons("Y2")))
        self.assertEqual(self.reasons("Y2K"), [])

    def test_fractions_typed_as_digits(self):
        self.assertTrue(any("fraction" in r for r in self.reasons("1/2")))
        self.assertTrue(any("fraction" in r for r in self.reasons("(3/4)")))
        self.assertEqual(self.reasons("11/24"), [])

    def test_letters_among_digits(self):
        self.assertTrue(any("'l'" in r for r in self.reasons("1l2")))
        self.assertTrue(any("'l'" in r for r in self.reasons("4I6")))
        self.assertTrue(any("'O'" in r for r in self.reasons("1O4")))
        self.assertTrue(any("'O'" in r for r in self.reasons("8O")))

    def test_web_links_are_never_flagged(self):
        self.assertEqual(self.reasons("https://youtu.be/aB1O2cd", 40), [])
        self.assertEqual(self.reasons("www.example.com/p1O", 40), [])

    def test_ordinary_knitting_words_are_fine(self):
        for t in ("K2tog", "M1L", "ssk", "k1,", "p2", "Row", "sl1", "(RS)", "1x1", "OK"):
            self.assertEqual(self.reasons(t), [], t)


class SizeLists(unittest.TestCase):
    def test_finds_alternating_lists(self):
        self.assertEqual([n for _, _, n in ocr.find_size_lists("Cast on 88 (88) 92 (96) 104 sts.")], [5])

    def test_finds_bracket_lists(self):
        self.assertEqual([n for _, _, n in ocr.find_size_lists("CO 64 (72, 80, 88) sts")], [4])
        self.assertEqual([n for _, _, n in ocr.find_size_lists("CO 58[64:74:84:94] sts")], [5])

    def test_bracket_lists_keep_the_whole_first_number(self):
        text = "Cast on 48 (54, 60, 66) sts"
        (a, b, n), = ocr.find_size_lists(text)
        self.assertEqual((text[a:b], n), ("48 (54, 60, 66)", 4))
        text = "k 12(14, 16, 18) sts"
        (a, b, n), = ocr.find_size_lists(text)
        self.assertEqual(text[a:b], "12(14, 16, 18)")
        text = "Length 5.5 (6, 6.5, 7) in"
        (a, b, n), = ocr.find_size_lists(text)
        self.assertEqual(text[a:b], "5.5 (6, 6.5, 7)")

    def test_sees_through_misread_brackets(self):
        found = ocr.find_size_lists("Cast on 12 (14) 15 {16) 17 sts")
        self.assertEqual([n for _, _, n in found], [5])

    def test_ignores_ordinary_numbers(self):
        self.assertEqual(ocr.find_size_lists("Knit 2 rows, then k1, p1 for 4 rows."), [])

    def test_soften_keeps_the_length(self):
        s = "12 (14) 15 {16} 1l2 1O"
        self.assertEqual(len(ocr.soften_misreads(s)), len(s))
        self.assertEqual(ocr.soften_misreads(s), "12 (14) 15 (16) 112 10")

    def test_size_count_is_the_most_common_length(self):
        self.assertEqual(ocr.size_count([5, 5, 5, 4]), 5)
        self.assertEqual(ocr.size_count([5, 5]), None)
        self.assertEqual(ocr.size_count([]), None)


class UnsureAreas(unittest.TestCase):
    def test_little_text_flags_the_whole_page(self):
        areas = ocr.unsure_areas(PAGE_W, PAGE_H, filler(5))
        self.assertEqual(len(areas), 1)
        self.assertEqual((areas[0]["x"], areas[0]["y"], areas[0]["w"], areas[0]["h"]), (0, 0, 1, 1))
        self.assertIn("very little text", areas[0]["reason"])

    def test_flagged_words_on_a_line_merge_into_one_area(self):
        words = line_words("Cast on 12 (14) 15 {16) 17 sts", confs={"15": 61}) + filler(30)
        areas = ocr.unsure_areas(PAGE_W, PAGE_H, words, sizes=5)
        self.assertEqual(len(areas), 1)
        a = areas[0]
        self.assertEqual(a["text"], "15 {16)")
        self.assertEqual(a["conf"], 61)
        self.assertIn("low confidence", a["reason"])
        self.assertIn("'{'", a["reason"])
        # Coordinates are fractions of the page from the top-left, covering both words.
        first = words[4]
        self.assertAlmostEqual(a["x"], round(first["left"] / PAGE_W, 4))
        self.assertAlmostEqual(a["y"], round(first["top"] / PAGE_H, 4))
        last = words[5]
        self.assertAlmostEqual(a["w"], round((last["left"] + last["width"] - first["left"]) / PAGE_W, 4))
        self.assertAlmostEqual(a["h"], round(40 / PAGE_H, 4))

    def test_areas_on_different_lines_stay_apart(self):
        words = line_words("Cast on 42% sts", line=1) + line_words("work 1O4 rows", line=2) + filler(30)
        areas = ocr.unsure_areas(PAGE_W, PAGE_H, words)
        self.assertEqual([a["text"] for a in areas], ["42%", "1O4"])

    def test_size_list_with_wrong_count_is_flagged(self):
        words = line_words("Cast on 88 (88) 92 (96) sts") + filler(30)
        areas = ocr.unsure_areas(PAGE_W, PAGE_H, words, sizes=5)
        self.assertEqual(len(areas), 1)
        self.assertEqual(areas[0]["text"], "88 (88) 92 (96)")
        self.assertIn("4 entries, but the pattern has 5 sizes", areas[0]["reason"])

    def test_size_list_with_right_count_is_not(self):
        words = line_words("Cast on 88 (88) 92 (96) 104 sts") + filler(30)
        self.assertEqual(ocr.unsure_areas(PAGE_W, PAGE_H, words, sizes=5), [])

    def test_wrapped_size_list_is_read_as_one(self):
        words = line_words("Cast on 88 (88) 92", line=1) + line_words("(96) 104 sts.", line=2) + filler(30)
        self.assertEqual(ocr.unsure_areas(PAGE_W, PAGE_H, words, sizes=5), [])

    def test_clean_page_has_no_areas(self):
        self.assertEqual(ocr.unsure_areas(PAGE_W, PAGE_H, line_words("K2tog, M1L, ssk to end.") + filler(30)), [])

    def test_coordinates_stay_inside_the_page(self):
        w = word("{16)", left=PAGE_W - 10, top=PAGE_H - 5)
        a = ocr.unsure_areas(PAGE_W, PAGE_H, [w] + filler(30))[0]
        for k in ("x", "y", "w", "h"):
            self.assertGreaterEqual(a[k], 0)
            self.assertLessEqual(a[k], 1)

    def test_no_page_size_means_no_areas(self):
        self.assertEqual(ocr.unsure_areas(0, 0, filler(30)), [])


class Json(unittest.TestCase):
    def test_builds_the_documented_shape(self):
        p1 = line_words("Cast on 88 (88) 92 (96) 104 sts.", line=1) + line_words("Sizes 1 (2) 3 (4) 5", line=2) \
            + line_words("Work 40 (42) 44 (46) 48 rows.", line=3, par=2) + line_words("Knit 12 (14) 15 {16) 17", line=4, par=3) \
            + filler(30)
        p2 = filler(3)
        sizes, entries, lists = ocr.analyze_pages([(PAGE_W, PAGE_H, p1), (PAGE_W, PAGE_H, p2)])
        self.assertEqual(sizes, 5)
        self.assertEqual(len(lists), 4)
        data = ocr.build_json(entries, "tesseract 5.4.0 / ocrmypdf 16.5.0", created="2026-12-01T12:00:00Z")
        self.assertEqual(data["version"], 1)
        self.assertEqual(data["tool"], "ocr_pattern.py")
        self.assertEqual(data["created"], "2026-12-01T12:00:00Z")
        self.assertEqual([p["page"] for p in data["pages"]], [1, 2])
        self.assertEqual(data["pages"][0]["words"], len(p1))
        self.assertEqual([a["text"] for a in data["pages"][0]["unsure"]], ["{16)"])
        self.assertIn("very little text", data["pages"][1]["unsure"][0]["reason"])
        for a in data["pages"][0]["unsure"]:
            self.assertEqual(set(a), {"x", "y", "w", "h", "text", "conf", "reason"})
        json.dumps(data)  # it must be plain JSON

    def test_every_word_and_its_confidence_is_kept(self):
        p1 = line_words("Cast on 88 (88) 92", confs={"88": 50, "92": 70}) + filler(30)
        _, entries, _ = ocr.analyze_pages([(PAGE_W, PAGE_H, p1)])
        rows = entries[0]["all_words"]
        self.assertEqual(len(rows), len(p1))
        text, conf, x, y, w, h = rows[2]
        self.assertEqual((text, conf), ("88", 50))
        self.assertAlmostEqual(x, round(p1[2]["left"] / PAGE_W, 4))
        self.assertAlmostEqual(y, round(p1[2]["top"] / PAGE_H, 4))
        expected = round(sum(w["conf"] for w in p1) / len(p1), 1)
        self.assertEqual(entries[0]["avg_conf"], expected)
        self.assertEqual(ocr.build_json(entries, "x")["avg_conf"], expected)

    def test_pages_that_kept_their_own_text(self):
        sizes, entries, lists = ocr.analyze_pages([None, (PAGE_W, PAGE_H, filler(30))])
        self.assertEqual(entries[0], {"page": 1, "source": "text", "words": 0, "avg_conf": None,
                                      "unsure": [], "all_words": []})
        self.assertEqual(entries[1]["source"], "ocr")
        self.assertIsNone(ocr.build_json([entries[0]], "x")["avg_conf"])

    def test_unknown_confidences_are_left_out_of_the_average(self):
        self.assertEqual(ocr.average_conf([{"conf": 90}, {"conf": -1}, {"conf": 80}]), 85.0)
        self.assertIsNone(ocr.average_conf([{"conf": -1}]))


class FindUnpaper(unittest.TestCase):
    def test_found_in_chocolatey_when_not_on_path(self):
        with tempfile.TemporaryDirectory() as choco, \
                mock.patch.dict(os.environ, {"ChocolateyInstall": choco, "PATH": ""}), \
                mock.patch.object(ocr.shutil, "which", return_value=None):
            os.mkdir(os.path.join(choco, "bin"))
            exe = os.path.join(choco, "bin", "unpaper.exe")
            open(exe, "w").close()
            self.assertEqual(ocr.find_unpaper(), exe)
            # ...and added to PATH, so OCRmyPDF finds it too
            self.assertIn(os.path.join(choco, "bin"), os.environ["PATH"])

    def test_missing_is_fine(self):
        with tempfile.TemporaryDirectory() as choco, \
                mock.patch.dict(os.environ, {"ChocolateyInstall": choco}), \
                mock.patch.object(ocr.shutil, "which", return_value=None):
            self.assertIsNone(ocr.find_unpaper())


class GarbledText(unittest.TestCase):
    def test_real_words_are_fine(self):
        self.assertFalse(ocr.text_looks_garbled(
            "Cast on 88 (88) 92 (96) 104 sts. Join to work in the round, being careful not to twist."))

    def test_junk_is_garbled(self):
        self.assertTrue(ocr.text_looks_garbled("Ã¾Â§ ~~#@ ¬¬¬ zzxq| }{]] @@ ## $$ %% ^^& **(( ))__"))

    def test_too_little_text_is_not_judged(self):
        self.assertFalse(ocr.text_looks_garbled("@@ ## $$"))


if __name__ == "__main__":
    unittest.main()
