import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.request import urlopen

import run_local


class LocalLauncherTests(unittest.TestCase):
    def make_package(self, root: Path, motion_path: str = "motions/idle.motion3.json") -> tuple[Path, Path, tuple[Path, ...]]:
        skin = root / "assets" / "nabulesi_3"
        required = (
            skin / "nabulesi_3.model3.json",
            skin / "nabulesi_3.animator.json",
            skin / "states.json",
            skin / "meta.json",
            skin / "subtitles.json",
            skin / "nabulesi_3.moc3",
            skin / "nabulesi_3.physics3.json",
            skin / "textures" / "texture_00.png",
            skin / "textures" / "texture_01.png",
            skin / "textures" / "texture_02.png",
            skin / "voices.json",
            root / "index.html",
            root / "js" / "charData.js",
            root / "js" / "backgroundData.js",
            root / "js" / "local-bridge.js",
            root / "js" / "viewer-runtime.js",
            root / "lib" / "pixi.min.js",
            root / "lib" / "live2dcubismcore.min.js",
            root / "lib" / "cubism4.min.js",
            root / "lib" / "nagami-engine" / "nagami-bundle.js",
        )
        for path in required:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"test")

        motion = skin / Path(*motion_path.split("/"))
        motion.parent.mkdir(parents=True, exist_ok=True)
        motion.write_text("{}", encoding="utf-8")
        voice_entries = [
            {"bank": "cv-69902", "cue": "touch_head_2", "file": "sounds/cv-69902/touch_head_2.wav"},
            {"bank": "cv-69902", "cue": "login_2", "file": "sounds/cv-69902/login_2.wav"},
        ]
        for cue in voice_entries:
            path = skin / Path(*cue["file"].split("/"))
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"RIFF")
        (skin / "voices.json").write_text(json.dumps({
            "language": "ja-JP",
            "cues": voice_entries,
            "bindings": {"touch_head": {"bank": "cv-69902", "cue": "touch_head_2"}},
        }), encoding="utf-8")
        (skin / "local-manifest.json").write_text(json.dumps({
            "skin": "nabulesi_3",
            "motionFiles": 1,
            "motions": {"idle": [motion_path]},
            "voiceCues": 2,
        }), encoding="utf-8")
        return root, skin, required

    def test_launcher_accepts_complete_offline_package(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            _, skin, required = self.make_package(root)
            with (
                patch.object(run_local, "ROOT", root),
                patch.object(run_local, "SKIN_DIR", skin),
                patch.object(run_local, "REQUIRED", required),
            ):
                self.assertEqual(run_local.verify_package(), (1, 2))

    def test_managed_backend_serves_only_until_parent_pipe_closes(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory) / "Viewer moved"
            self.make_package(root)
            script = """
import sys
from pathlib import Path
import run_local
run_local.REQUIRED = tuple(Path(sys.argv[1]) / file.relative_to(run_local.ROOT) for file in run_local.REQUIRED)
run_local.ROOT = Path(sys.argv[1])
run_local.SKIN_DIR = run_local.ROOT / 'assets' / 'nabulesi_3'
raise SystemExit(run_local.serve_managed(Path(sys.argv[2])))
"""
            profile = Path(directory) / "Profile"
            # Use a fixed test package inventory independent of the installed library.
            with subprocess.Popen([sys.executable, "-u", "-c", script, str(root), str(profile)],
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as child:
                try:
                    port = json.loads(child.stdout.readline())["port"]
                    with urlopen(f"http://127.0.0.1:{port}/", timeout=5) as response:
                        self.assertEqual(response.read(), b"test")
                    child.stdin.close()
                    self.assertEqual(child.wait(timeout=5), 0)
                finally:
                    if child.poll() is None:
                        child.kill()

    def test_launcher_rejects_motion_path_traversal(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            _, skin, required = self.make_package(root, "../outside.motion3.json")
            with (
                patch.object(run_local, "ROOT", root),
                patch.object(run_local, "SKIN_DIR", skin),
                patch.object(run_local, "REQUIRED", required),
            ):
                with self.assertRaises(RuntimeError):
                    run_local.verify_package()

    def test_launcher_rejects_invalid_voice_cue_names(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            _, skin, required = self.make_package(root)
            voice_manifest = json.loads((skin / "voices.json").read_text(encoding="utf-8"))
            voice_manifest["cues"][0]["cue"] = "../outside"
            (skin / "voices.json").write_text(json.dumps(voice_manifest), encoding="utf-8")
            with (
                patch.object(run_local, "ROOT", root),
                patch.object(run_local, "SKIN_DIR", skin),
                patch.object(run_local, "REQUIRED", required),
            ):
                with self.assertRaises(RuntimeError):
                    run_local.verify_package()


if __name__ == "__main__":
    unittest.main()
