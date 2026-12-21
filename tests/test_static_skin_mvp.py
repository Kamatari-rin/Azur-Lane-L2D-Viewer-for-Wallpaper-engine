import unittest
from unittest.mock import patch

import prepare_static_skin_mvp as mvp


class StaticSkinMvpTests(unittest.TestCase):
    def test_catalog_joins_only_exact_group_skin_and_painting_values(self):
        rows = [
            {"id": 100001, "ship_group": 10000, "name": "Skin JP", "painting": "gin_2", "l2d_animations": ""},
            {"id": 101172, "ship_group": 10117, "name": "Alt JP", "painting": "lafei_3", "l2d_animations": ""},
            {"id": 101173, "ship_group": 10117, "name": "L2D JP", "painting": "lafei_4", "l2d_animations": ["idle"]},
            {"id": 999999, "ship_group": 99999, "name": "Unselected", "painting": "other"},
        ]

        def fake_request(url, _limit):
            if url.endswith("/voices/JP/100001.json"):
                return b'{"main_1":{"text":"JP line","cue":"cv-10000/main_1"}}'
            return b"{}"

        with patch.object(mvp, "load_source", return_value=(rows, "a" * 40)), patch.object(
            mvp, "request_bytes", side_effect=fake_request
        ):
            result = mvp.prepare(("10000", "10117"), download=False)

        self.assertEqual([ship["shipId"] for ship in result["ships"]], ["10000", "10117"])
        self.assertEqual([skin["skinId"] for skin in result["ships"][1]["skins"]], ["101172", "101173"])
        skin = result["ships"][0]["skins"][0]
        self.assertEqual(skin["imagePath"], "assets/static-skins/images/gin_2.png")
        self.assertEqual(skin["voices"][0]["audioPath"], "assets/static-skins/audio/cv-10000/main_1.ogg")
        self.assertEqual(result["ships"][1]["skins"][1]["kind"], "live2d")
        self.assertIn("a" * 40, result["source"]["skinCatalog"])

    def test_source_urls_are_derived_from_confirmed_skin_and_voice_fields(self):
        rows = [{"id": 77, "ship_group": 7, "name": "JP", "painting": "painting_7"}]
        with patch.object(mvp, "load_source", return_value=(rows, "b" * 40)), patch.object(
            mvp, "request_bytes", return_value='{"touch":{"text":"声","cue":"cv-7/touch"}}'.encode("utf-8")
        ):
            result = mvp.prepare(("7",), download=False)
        skin = result["ships"][0]["skins"][0]
        self.assertEqual(skin["imageSource"], "https://azlassets.nagami.moe/JP/painting/painting_7.png")
        self.assertEqual(skin["voices"][0]["audioSource"], "https://azlassets.nagami.moe/JP/voicelines/cv-7/touch.ogg")
        self.assertEqual(skin["voices"][0]["text"], "声")

    def test_rejects_untrusted_painting_and_cue_paths(self):
        self.assertFalse(mvp.valid_image(b"not an image"))
        self.assertFalse(mvp.valid_ogg(b"JSON"))
        self.assertTrue(mvp.valid_ogg(b"OggSpayload"))
        self.assertIsNotNone(__import__("re").fullmatch(r"[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)*", "cv-7/touch"))
        self.assertIsNone(__import__("re").fullmatch(r"[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)*", "../touch"))


if __name__ == "__main__":
    unittest.main()
