import json
import unittest
from unittest.mock import patch

from alr067_recover_missing import recover_voices, streams


class RecoveryTests(unittest.TestCase):
    def test_duplicate_stream_name_is_not_a_match(self):
        rows = [{"streamInfo": {"index": i, "name": name}}
                for i, name in enumerate(["home", "home", "login"], 1)]
        with patch("subprocess.check_output", return_value="\n".join(map(json.dumps, rows))):
            self.assertEqual(streams("cli", "bank"), {"login": rows[2]})

    def test_only_explicit_alternative_can_fill_gap(self):
        original = dict(key="battle", text="台詞", own=True, cue="cv-1/warcry", available=False)
        cached = dict(key="login", available=True, audioPath="login.ogg")
        skin = dict(skinId="1", voices=[original.copy(), cached.copy()])
        metadata = {"battle": dict(original, cue2="cv-13/warcry")}
        calls = []

        def resolve(cue):
            calls.append(cue)
            if cue == "cv-13/warcry":
                return dict(available=True, audioPath="warcry.wav")

        for _ in range(2):
            recover_voices(skin, metadata, resolve)
        self.assertEqual(calls, ["cv-1/warcry", "cv-13/warcry"])
        self.assertEqual(skin["voices"], [dict(original, available=True, cueField="cue2",
                                               cue2="cv-13/warcry", audioPath="warcry.wav"), cached])

    def test_cue2_only_does_not_invent_primary(self):
        skin = dict(skinId="9704040", voices=[])
        metadata = {"_cv": {"default": 1}, "login": {"text": "声", "cue2": "cv-13/login"}}
        recover_voices(skin, metadata, lambda cue: None)
        self.assertEqual(skin["voices"], [dict(key="login", text="声", cue2="cv-13/login", available=False)])
