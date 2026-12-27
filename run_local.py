from __future__ import annotations

import argparse
import json
import os
import re
import secrets
import subprocess
import sys
from threading import Thread
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path, PurePosixPath
from user_profile import LIMIT, ProfileConflict, ProfileStore, decode_json, read_json, validate_profile

ROOT = Path(__file__).resolve().parent
SKIN_DIR = ROOT / "assets" / "nabulesi_3"
REQUIRED = (
    SKIN_DIR / "nabulesi_3.model3.json",
    SKIN_DIR / "nabulesi_3.animator.json",
    SKIN_DIR / "states.json",
    SKIN_DIR / "meta.json",
    SKIN_DIR / "subtitles.json",
    SKIN_DIR / "nabulesi_3.moc3",
    SKIN_DIR / "nabulesi_3.physics3.json",
    SKIN_DIR / "textures" / "texture_00.png",
    SKIN_DIR / "textures" / "texture_01.png",
    SKIN_DIR / "textures" / "texture_02.png",
    SKIN_DIR / "local-manifest.json",
    SKIN_DIR / "voices.json",
    ROOT / "index.html",
    ROOT / "js" / "charData.js",
    ROOT / "js" / "backgroundData.js",
    ROOT / "js" / "local-bridge.js",
    ROOT / "js" / "viewer-runtime.js",
    ROOT / "lib" / "pixi.min.js",
    ROOT / "lib" / "live2dcubismcore.min.js",
    ROOT / "lib" / "cubism4.min.js",
    ROOT / "lib" / "nagami-engine" / "nagami-bundle.js",
)


def safe_package_file(relative: object) -> Path | None:
    if not isinstance(relative, str) or "\\" in relative:
        return None
    path = PurePosixPath(relative)
    if path.is_absolute() or not path.parts or any(part in ("", ".", "..") for part in path.parts):
        return None
    resolved = (SKIN_DIR / Path(*path.parts)).resolve()
    try:
        resolved.relative_to(SKIN_DIR.resolve())
    except ValueError:
        return None
    return resolved


def verify_package() -> tuple[int, int]:
    missing = [str(path.relative_to(ROOT)) for path in REQUIRED if not path.is_file()]
    if missing:
        raise RuntimeError("Run setup-napoli.bat first. Missing: " + ", ".join(missing))

    manifest = json.loads((SKIN_DIR / "local-manifest.json").read_text(encoding="utf-8"))
    voice_manifest = json.loads((SKIN_DIR / "voices.json").read_text(encoding="utf-8"))
    if manifest.get("skin") != "nabulesi_3" or voice_manifest.get("language") != "ja-JP":
        raise RuntimeError("The package skin or voice language does not match Napoli JP.")

    groups = manifest.get("motions")
    if not isinstance(groups, dict) or not groups or any(
        not isinstance(paths, list) or not paths for paths in groups.values()
    ):
        raise RuntimeError("The package has no motion groups. Run setup-napoli.bat again.")
    motion_paths = [relative for paths in groups.values() for relative in paths]
    if len(set(motion_paths)) != len(motion_paths) or len(motion_paths) != manifest.get("motionFiles"):
        raise RuntimeError("The motion manifest count is inconsistent. Run setup-napoli.bat again.")
    unavailable = sorted(
        str(relative) for relative in motion_paths
        if (path := safe_package_file(relative)) is None or not path.is_file()
    )
    if unavailable:
        raise RuntimeError(f"{len(unavailable)} referenced motion files are missing. Run setup-napoli.bat again.")

    cues = voice_manifest.get("cues")
    if not isinstance(cues, list) or not cues:
        raise RuntimeError("The package has no locally playable Japanese WAV cues.")
    cue_paths = set()
    for cue in cues:
        if not isinstance(cue, dict):
            raise RuntimeError("The voice manifest contains an invalid cue entry.")
        bank = cue.get("bank")
        name = cue.get("cue")
        relative = cue.get("file")
        if not isinstance(bank, str) or not re.fullmatch(r"[a-z0-9_-]+", bank, re.IGNORECASE):
            raise RuntimeError("The voice manifest contains an invalid bank name.")
        if not isinstance(name, str) or not re.fullmatch(r"[a-z0-9_-]+", name, re.IGNORECASE):
            raise RuntimeError("The voice manifest contains an invalid cue name.")
        expected_relative = f"sounds/{bank}/{name}.wav"
        path = safe_package_file(relative)
        if relative != expected_relative or path is None or not path.is_file():
            raise RuntimeError(f"A Japanese WAV cue is missing or unsafe: {relative}")
        if relative in cue_paths:
            raise RuntimeError(f"The voice manifest repeats a cue file: {relative}")
        cue_paths.add(relative)

    if manifest.get("voiceCues") != len(cues):
        raise RuntimeError("The voice manifest count is inconsistent. Run setup-napoli.bat again.")
    bindings = voice_manifest.get("bindings")
    if not isinstance(bindings, dict):
        raise RuntimeError("The voice manifest has invalid automatic bindings.")
    for action, binding in bindings.items():
        if not isinstance(binding, dict) or not any(
            cue["bank"] == binding.get("bank") and cue["cue"] == binding.get("cue")
            for cue in cues
        ):
            raise RuntimeError(f"The automatic voice binding for {action} has no local WAV.")
    return len(motion_paths), len(cues)


def open_edge(url: str) -> None:
    candidates = []
    for variable in ("PROGRAMFILES(X86)", "PROGRAMFILES", "LOCALAPPDATA"):
        base = os.environ.get(variable)
        if base:
            candidates.append(Path(base) / "Microsoft" / "Edge" / "Application" / "msedge.exe")
    edge = next((path for path in candidates if path.is_file()), None)
    if edge:
        subprocess.Popen([str(edge), url], close_fds=True)
    else:
        webbrowser.open(url)


class QuietHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        # Older JP packages predate voice-index.json. Inspect only the selected folder.
        match = re.fullmatch(r"/assets/([a-zA-Z0-9_-]+)/voice-index\.json", self.path)
        if not match:
            return super().do_GET()
        from get_skin import voice_index
        data = json.dumps(voice_index(ROOT / "assets" / match[1])).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def send_head(self):
        store = getattr(self.server, "profile_store", None)
        if store and Path(self.translate_path(self.path)).resolve().is_relative_to(store.directory):
            self.send_error(404)
            return None
        return super().send_head()

    def profile_response(self, status, payload):
        data = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        if self.path != "/api/viewer-profile":
            self.send_error(404)
            return
        authority = f"127.0.0.1:{self.server.server_port}"
        if (self.headers.get_all("Host") != [authority]
                or self.headers.get_all("Origin") != [f"http://{authority}"]
                or self.headers.get_all("Content-Type") != ["application/json"]
                or self.headers.get("Transfer-Encoding") is not None):
            self.profile_response(403, {"error": "Rejected profile request"})
            return
        credential = self.headers.get_all("X-Viewer-Profile")
        token = self.server.profile_token
        if credential not in (["open"], [token]):
            self.profile_response(403, {"error": "Rejected profile credential"})
            return
        try:
            lengths = self.headers.get_all("Content-Length") or []
            if len(lengths) != 1 or not lengths[0].isascii() or not lengths[0].isdigit():
                raise ValueError("Invalid content length")
            length = int(lengths[0])
            if not 0 < length <= LIMIT:
                raise ValueError("Invalid content length")
            self.connection.settimeout(5)
            request = decode_json(self.rfile.read(length))
            if credential == ["open"] and request == {"operation": "open"}:
                result = self.server.profile_store.snapshot() | {"token": token}
            elif (credential == [token] and isinstance(request, dict)
                    and set(request) == {"operation", "revision", "preferences", "requestId"}
                    and request["operation"] in ("save", "import", "reset")
                    and isinstance(request["revision"], str) and isinstance(request["requestId"], str)):
                result = self.server.profile_store.update(
                    request["revision"], request["preferences"], request["operation"], request["requestId"]
                )
            else:
                raise ValueError("Invalid profile request")
        except ProfileConflict:
            self.profile_response(409, {"error": "Profile changed in another window or launcher"})
            return
        except (ValueError, RecursionError):
            self.profile_response(400, {"error": "Invalid profile data"})
            return
        except (OSError, RuntimeError):
            self.profile_response(503, {"error": "Profile unavailable. Check the directory and backup."})
            return
        self.profile_response(200, result)

    def log_message(self, format, *args):
        return


def create_server(directory: Path) -> ThreadingHTTPServer:
    directory = directory.resolve()
    if directory.is_relative_to(ROOT) or ROOT.is_relative_to(directory):
        raise ValueError("Choose a dedicated profile directory outside the Viewer installation.")
    store = ProfileStore(directory)
    server = ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler)
    server.profile_store = store
    server.profile_token = secrets.token_urlsafe(32)
    return server


def serve_managed(directory: Path) -> int:
    """Private child protocol for the Windows host. EOF requests shutdown."""
    try:
        verify_package()
    except (OSError, RuntimeError, ValueError, KeyError, TypeError, RecursionError) as error:
        print(json.dumps({"error": "package", "detail": str(error)}), flush=True)
        return 1
    try:
        server = create_server(directory)
    except (OSError, ValueError):
        print(json.dumps({"error": "backend"}), flush=True)
        return 1

    def wait_for_parent():
        try:
            sys.stdin.buffer.read(1)
        finally:
            server.shutdown()

    with server:
        try:
            print(json.dumps({"port": server.server_port}), flush=True)
        except OSError:
            return 1
        Thread(target=wait_for_parent, daemon=True).start()
        server.serve_forever(poll_interval=0.1)
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Run the local Napoli JP Nagami viewer.")
    parser.add_argument("--no-open", action="store_true", help="Do not open a browser window.")
    default_base = Path(os.environ["LOCALAPPDATA"]) if os.environ.get("LOCALAPPDATA") else Path.home() / ".local" / "share"
    parser.add_argument("--profile-dir", type=Path, default=default_base / "NagamiViewer" / "profile",
                        help="Dedicated directory outside the Viewer installation.")
    profile_command = parser.add_mutually_exclusive_group()
    profile_command.add_argument("--managed", action="store_true", help=argparse.SUPPRESS)
    profile_command.add_argument("--check-profile", type=Path, help="Validate a profile file and exit.")
    profile_command.add_argument("--restore-profile", type=Path,
                                 help="Replace the local profile from a validated file and exit.")
    args = parser.parse_args()
    if sys.version_info < (3, 10):
        print("Python 3.10 or newer is required.")
        return 1
    if args.managed:
        return serve_managed(args.profile_dir)
    try:
        if args.check_profile:
            validate_profile(read_json(args.check_profile))
            print("Profile schema validated.")
            return 0
        if not args.restore_profile:
            motion_files, voice_cues = verify_package()
        server = create_server(args.profile_dir)
        if args.restore_profile:
            with server:
                server.profile_store.restore(args.restore_profile)
            print("Profile restored.")
            return 0
    except (OSError, RuntimeError, ValueError, KeyError, RecursionError) as error:
        print(f"Napoli viewer is not ready: {error}")
        return 1

    url = f"http://127.0.0.1:{server.server_address[1]}/"
    print(f"Napoli JP viewer ready at {url}")
    print(f"Loaded package: {motion_files} motion files, {voice_cues} local Japanese WAV cues")
    print("The server listens only on 127.0.0.1. Press Ctrl+C to stop.")
    if not args.no_open:
        open_edge(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping Napoli viewer.")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
