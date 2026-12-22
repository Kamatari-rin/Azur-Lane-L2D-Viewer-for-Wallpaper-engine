import json
import struct
import tempfile
import unittest
import zlib
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError

import alr065_prepare_jp as library
import prepare_static_skin_mvp as mvp


def png_bytes(width=1, height=1, color_type=6, fill=0):
    def chunk(name, payload):
        body = name + payload
        return struct.pack(">I", len(payload)) + body + struct.pack(">I", zlib.crc32(body) & 0xffffffff)
    channels = {0: 1, 2: 3, 4: 2, 6: 4}[color_type]
    row = bytes([0]) + bytes([fill]) * (width * channels)
    header = struct.pack(">IIBBBBB", width, height, 8, color_type, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(row * height)) + chunk(b"IEND", b"")


def ogg_page(flags, sequence, packet=b""):
    lacing = bytes([len(packet)]) if packet else b""
    page = bytearray(b"OggS\0" + bytes([flags]) + bytes(8) + struct.pack("<II", 17, sequence) + bytes(4) + bytes([len(lacing)]) + lacing + packet)
    checksum = 0
    for index, value in enumerate(page):
        if 22 <= index < 26:
            value = 0
        checksum ^= value << 24
        for _ in range(8):
            checksum = ((checksum << 1) ^ (0x04C11DB7 if checksum & 0x80000000 else 0)) & 0xffffffff
    page[22:26] = struct.pack("<I", checksum)
    return bytes(page)


def ogg_bytes():
    return ogg_page(2, 0, b"\x01vorbis") + ogg_page(4, 1)


class StaticSkinMvpTests(unittest.TestCase):
    def test_images_only_rebuild_preserves_recovered_voices_byte_for_byte(self):
        voices = [{"key": "detail", "text": "サリー", "own": True, "cue": "sali/detail",
                   "audioPath": "assets/recovered/sali/detail.wav", "audioSource": "cue/sali.b",
                   "streamIndex": 7, "audioCue": "detail", "cueField": "cue",
                   "available": True, "status": "mumu", "sha256": "a" * 64}]
        original = json.dumps(voices, ensure_ascii=False, indent=2).encode("utf-8")
        catalog = {"ships": [{"shipId": "20314", "skins": [
            {"skinId": "203140", "voices": voices, "imageAvailable": False},
        ]}]}
        updates = {"ships": [{"shipId": "20314", "skins": [
            {"skinId": "203140", "voices": [{"audioPath": "detail.ogg"}], "imageAvailable": True},
            {"skinId": "203141", "voices": [{"key": "login"}]},
        ]}]}
        for _ in range(2):
            catalog = mvp.merge_catalog(catalog, updates, {"20314"}, images_only=True)
            ship, = catalog["ships"]
            base, alternate = ship["skins"]
            self.assertEqual([base["skinId"], alternate["skinId"]], ["203140", "203141"])
            self.assertTrue(base["imageAvailable"])
            self.assertEqual(json.dumps(base["voices"], ensure_ascii=False, indent=2).encode("utf-8"), original)
            self.assertEqual(alternate["voices"], [{"key": "login"}])

    def test_targeted_lua_parser_reads_only_exact_skin_metadata(self):
        source = '''_G.pg.base.ship_skin_template[9600180] = {
    name = "ヤーンバアデン",
    ship_group = 960018,
    group_index = 0,
    painting = "tiejiaohao",
    prefab = "tiejiaohao",
    skin_type = -1,
    l2d_animations = "",
    id = 9600180,
}
'''
        rows = mvp.parse_targeted_lua_rows(source, {"9600180", "203140"})
        self.assertEqual(rows, [{
            "id": 9600180, "ship_group": 960018, "name": "ヤーンバアデン",
            "painting": "tiejiaohao", "prefab": "tiejiaohao", "group_index": 0,
            "skin_type": -1, "l2d_animations": "",
        }])

    def test_targeted_base_skin_rebuild_merges_without_duplicate_ids_or_voice_changes(self):
        mapping = [
            ("960018", "9600180", "tiejiaohao"), ("20314", "203140", "sali"),
            ("40114", "401140", "z14"), ("10720", "107200", "benningdun"),
            ("81801", "818010", "sebao"), ("40507", "405070", "gezi"),
        ]
        rows = [{"id": int(skin_id), "ship_group": int(ship_id), "group_index": 0,
                 "name": "JP " + ship_id, "painting": painting}
                for ship_id, skin_id, painting in mapping]
        rows.extend([
            {"id": 9600181, "ship_group": 960018, "group_index": 1,
             "name": "Alternate", "painting": "tiejiaohao_2"},
            {"id": 999001, "ship_group": 99900, "group_index": 0,
             "name": "Unrelated", "painting": "unrelated"},
        ])
        image = png_bytes(3, 2)
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            existing = {"schemaVersion": 1, "ships": [
                {"shipId": "99900", "name": "Keep", "skins": [{"skinId": "999001"}]},
                {"shipId": "960018", "name": "Old", "skins": [
                    {"skinId": "9600181", "name": "Alternate", "voices": [{"key": "detail"}]},
                ]},
            ]}
            (root / "catalog.json").write_text(json.dumps(existing), encoding="utf-8")

            def media(url, _limit):
                if "/voices/JP/" in url:
                    return b"{}"
                self.assertIn("/JP/painting/", url)
                return image

            with patch.object(mvp, "ROOT", root), patch.object(mvp, "OUTPUT", root / "catalog.json"), \
                    patch.object(mvp, "load_source", return_value=(rows, "f" * 40)), \
                    patch.object(mvp, "request_bytes", side_effect=media):
                result = mvp.prepare(tuple(ship_id for ship_id, _, _ in mapping), True,
                                     tuple(skin_id for _, skin_id, _ in mapping), images_only=True)

            saved = json.loads((root / "catalog.json").read_text(encoding="utf-8"))
            self.assertEqual(len(saved["ships"]), 7)
            self.assertEqual(saved["ships"][0], existing["ships"][0])
            self.assertEqual([skin["skinId"] for skin in next(s for s in saved["ships"] if s["shipId"] == "960018")["skins"]],
                             ["9600181", "9600180"])
            self.assertEqual(next(skin for skin in saved["ships"] if skin["shipId"] == "960018" for skin in skin["skins"]
                                  if skin["skinId"] == "9600181")["voices"], [{"key": "detail"}])
            self.assertEqual({skin["skinId"]: skin["painting"] for ship in result["ships"]
                              if ship["shipId"] in {item[0] for item in mapping} for skin in ship["skins"]
                              if skin["skinId"] in {item[1] for item in mapping}},
                             {skin_id: painting for _, skin_id, painting in mapping})
            self.assertTrue(all(skin["imageAvailable"] for ship in saved["ships"] if ship["shipId"] != "99900"
                                for skin in ship["skins"] if skin["skinId"] in {item[1] for item in mapping}))

    def test_targeted_skin_filter_rejects_an_id_not_joined_to_selected_ship(self):
        rows = [{"id": 12, "ship_group": 1, "group_index": 0, "name": "JP", "painting": "paint"}]
        with patch.object(mvp, "load_source", return_value=(rows, "a" * 40)):
            with self.assertRaisesRegex(ValueError, "do not exactly match"):
                mvp.prepare(("1",), download=False, skin_ids=("13",), images_only=True)

    @patch("alr065_prepare_jp.time.sleep")
    @patch.object(mvp, "request_bytes")
    def test_bounded_retries_and_permanent_missing(self, request, sleep):
        request.side_effect = HTTPError("url", 429, "slow down", {"Retry-After": "9"}, None)
        with self.assertRaises(HTTPError):
            library.download("url", 1)
        self.assertEqual(request.call_count, 3)
        self.assertEqual([call.args for call in sleep.call_args_list], [(9,), (9,)])
        request.reset_mock()
        request.side_effect = HTTPError("url", 404, "missing", {}, None)
        with self.assertRaises(HTTPError):
            library.download("url", 1)
        request.assert_called_once()

    def test_bulk_portrait_rejects_painting_and_opaque_rgba(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            skin = mvp.skin_record({"id": 10, "painting": "test"})
            mvp.atomic_write(root / "painting/test.png", png_bytes(216, 288))
            mvp.atomic_write(root / skin["dockPortraitPath"], png_bytes(216, 288, fill=255))
            _, portrait = library.jobs_for(skin, {}, root)
            with patch.object(mvp, "ROOT", root), patch.object(mvp, "request_bytes", return_value=png_bytes(512, 512)):
                self.assertEqual(library.fetch(portrait), ("invalid media", None))
                mvp.atomic_write(root / "shipyardicon/test.png", png_bytes(216, 288))
                self.assertEqual(library.fetch(portrait)[0], "mumu")
                self.assertEqual(library.fetch(portrait)[0], "cached")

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
            mvp, "request_bytes", return_value='{"touch":{"text":"声","cue":"cv-7/touch","own":true}}'.encode("utf-8")
        ):
            result = mvp.prepare(("7",), download=False)
        skin = result["ships"][0]["skins"][0]
        self.assertEqual(skin["imageSource"], "https://azlassets.nagami.moe/JP/painting/painting_7.png")
        self.assertEqual(skin["dockPortraitPath"], "assets/static-skins/dock-icons/painting_7.png")
        self.assertEqual(skin["dockPortraitSource"], "https://azlassets.nagami.moe/JP/shipyardicon/painting_7.png")
        self.assertFalse(skin["dockPortraitAvailable"])
        self.assertEqual(skin["voices"][0]["audioSource"], "https://azlassets.nagami.moe/JP/voicelines/cv-7/touch.ogg")
        self.assertEqual(skin["voices"][0]["text"], "声")
        self.assertIs(skin["voices"][0]["own"], True)

    def test_rejects_untrusted_painting_and_cue_paths(self):
        good_ogg = ogg_bytes()
        self.assertTrue(mvp.valid_image(png_bytes()))
        self.assertFalse(mvp.valid_image(b"not an image"))
        self.assertTrue(mvp.valid_ogg(good_ogg))
        self.assertFalse(mvp.valid_ogg(good_ogg[:-2]))
        corrupt_ogg = bytearray(good_ogg)
        corrupt_ogg[-1] ^= 0xff
        self.assertFalse(mvp.valid_ogg(corrupt_ogg))
        self.assertIsNotNone(__import__("re").fullmatch(r"[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)*", "cv-7/touch"))
        self.assertIsNone(__import__("re").fullmatch(r"[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)*", "../touch"))

    def test_missing_local_image_and_audio_are_omitted_from_prepared_manifest(self):
        rows = [{"id": 77, "ship_group": 7, "name": "JP", "painting": "painting_7"}]
        metadata = b'{"detail":{"text":"JP voice","cue":"cv-7/detail"}}'
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            def missing_media(url, _limit):
                if "/voices/JP/77.json" in url:
                    return metadata
                return b"not a validated media file"
            with patch.object(mvp, "ROOT", root), patch.object(mvp, "OUTPUT", root / "catalog.json"), patch.object(
                mvp, "load_source", return_value=(rows, "c" * 40)
            ), patch.object(mvp, "request_bytes", side_effect=missing_media):
                result = mvp.prepare(("7",), download=True)
            skin = result["ships"][0]["skins"][0]
            self.assertFalse(skin["imageAvailable"])
            self.assertNotIn("imagePath", skin)
            self.assertEqual(skin["voices"], [])
            self.assertFalse((root / "static-skins/images/painting_7.png").exists())
            self.assertFalse((root / "static-skins/audio/cv-7/detail.ogg").exists())

    def test_downloaded_image_and_voice_require_full_valid_media(self):
        rows = [{"id": 78, "ship_group": 8, "name": "JP", "painting": "painting_8"}]
        metadata = b'{"detail":{"text":"JP voice","cue":"cv-8/detail"}}'
        def valid_media(url, _limit):
            if "/voices/JP/78.json" in url:
                return metadata
            if "/shipyardicon/painting_8.png" in url:
                return png_bytes(216, 288)
            if url.endswith("painting_8.png"):
                return png_bytes()
            return ogg_bytes()
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            with patch.object(mvp, "ROOT", root), patch.object(mvp, "OUTPUT", root / "catalog.json"), patch.object(
                mvp, "load_source", return_value=(rows, "d" * 40)
            ), patch.object(mvp, "request_bytes", side_effect=valid_media):
                result = mvp.prepare(("8",), download=True)
            skin = result["ships"][0]["skins"][0]
            self.assertTrue(skin["imageAvailable"])
            self.assertTrue(skin["dockPortraitAvailable"])
            self.assertEqual((skin["dockPortraitWidth"], skin["dockPortraitHeight"]), (216, 288))
            self.assertTrue(skin["voices"][0]["available"])
            self.assertTrue(mvp.valid_image((root / skin["imagePath"]).read_bytes()))
            self.assertEqual(mvp.dock_icon_dimensions((root / skin["dockPortraitPath"]).read_bytes()), (216, 288))
            self.assertTrue(mvp.valid_ogg((root / skin["voices"][0]["audioPath"]).read_bytes()))

    def test_shipyard_icons_require_transparent_216x288_png_and_cache_by_painting(self):
        self.assertEqual(mvp.dock_icon_dimensions(png_bytes(216, 288)), (216, 288))
        self.assertIsNone(mvp.dock_icon_dimensions(png_bytes(216, 288, color_type=2)))
        self.assertIsNone(mvp.dock_icon_dimensions(png_bytes(215, 288)))
        rows = [{"id": 91, "ship_group": 9, "name": "JP", "painting": "painting_9"}]
        seen = []
        def media(url, _limit):
            seen.append(url)
            if "/voices/JP/91.json" in url:
                return b"{}"
            if "/shipyardicon/" in url:
                return png_bytes(216, 288)
            return png_bytes()
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            with patch.object(mvp, "ROOT", root), patch.object(mvp, "OUTPUT", root / "catalog.json"), patch.object(
                mvp, "load_source", return_value=(rows, "e" * 40)
            ), patch.object(mvp, "request_bytes", side_effect=media):
                first = mvp.prepare(("9",), download=True)
                second = mvp.prepare(("9",), download=True)
            icon_url = "https://azlassets.nagami.moe/JP/shipyardicon/painting_9.png"
            self.assertEqual(seen.count(icon_url), 1)
            self.assertEqual(first["ships"][0]["skins"][0]["dockPortraitSha256"], second["ships"][0]["skins"][0]["dockPortraitSha256"])


if __name__ == "__main__":
    unittest.main()
