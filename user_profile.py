"""Versioned settings for the local Viewer. No catalog or renderer dependencies."""

from contextlib import contextmanager
from hashlib import sha256
import json
import math
import os
from pathlib import Path
import re
import tempfile
from uuid import uuid4

LIMIT = 2 * 1024 * 1024
BOOL_KEYS = {"qaModeEnabled", "oathMode", "showSubtitles", "viewerSkinRailCollapsed"}
NUMBER_KEYS = {"voiceVolume", "backgroundSize", "backgroundX", "backgroundY", "modelX", "modelY"}
KEYS = json.loads((Path(__file__).parent / "src/viewer/profile-keys.json").read_text(encoding="utf-8"))
EXACT_KEYS = set(KEYS["exact"])
SCOPED = re.compile("(" + "|".join(map(re.escape, KEYS["scoped"])) + r")_[A-Za-z0-9_-]{1,"
                    + str(KEYS["suffixMaxLength"]) + "}")
REVISION = re.compile(r"[a-f0-9]{32}")
SKIN_TRANSFORM_KEY = re.compile(KEYS["skinTransformKeyPattern"])


class ProfileConflict(Exception):
    pass


class UnknownVersion(RuntimeError):
    pass


def read_json(path):
    with path.open("rb") as stream:
        return decode_json(stream.read(LIMIT + 1))


def decode_json(data):
    if len(data) > LIMIT:
        raise ValueError("Profile exceeds size limit")
    return json.loads(data.decode("utf-8-sig"), parse_constant=reject_constant)


def reject_constant(value):
    raise ValueError(f"Invalid JSON constant: {value}")


def validate_dock_state(value):
    if len(value.encode()) > 32768:
        raise ValueError("Dock state exceeds size limit")
    state = decode_json(value.encode())
    if (not isinstance(state, dict)
            or set(state) != {"version", "text", "filters", "sort", "descending", "panelOpen", "anchor"}
            or type(state["version"]) is not int or state["version"] != 1
            or not isinstance(state["text"], str) or len(state["text"]) > 256 or "\x00" in state["text"]
            or not isinstance(state["sort"], str) or not 1 <= len(state["sort"]) <= 64
            or type(state["descending"]) is not bool or type(state["panelOpen"]) is not bool):
        raise ValueError("Invalid Dock state")
    filters = state["filters"]
    if not isinstance(filters, dict) or len(filters) > 32 or any(
        not 1 <= len(key) <= 64 or not isinstance(values, list) or len(values) > 128
        or any(not isinstance(item, str) or not 1 <= len(item) <= 64 for item in values)
        for key, values in filters.items()
    ):
        raise ValueError("Invalid Dock filters")
    anchor = state["anchor"]
    if anchor is not None and (
        not isinstance(anchor, dict) or set(anchor) != {"shipId", "offset"}
        or not isinstance(anchor["shipId"], str) or not re.fullmatch(r"[0-9]{1,32}", anchor["shipId"])
        or type(anchor["offset"]) is not int or abs(anchor["offset"]) > 100000
    ):
        raise ValueError("Invalid Dock anchor")


def validate_skin_transform(value):
    if len(value.encode()) > 256:
        raise ValueError("Skin transform exceeds size limit")
    transform = decode_json(value.encode())
    if (not isinstance(transform, dict) or set(transform) != {"version", "x", "y", "scale"}
            or type(transform["version"]) not in (int, float) or transform["version"] != 1):
        raise ValueError("Invalid skin transform")
    for field, minimum, maximum in (("x", -2, 2), ("y", -2, 2), ("scale", 0.1, 5)):
        number = transform[field]
        if type(number) not in (int, float) or not minimum <= number <= maximum:
            raise ValueError("Invalid skin transform " + field)


def validate_desktop_window(value):
    if len(value.encode()) > 256:
        raise ValueError("Window layout exceeds size limit")
    layout = decode_json(value.encode())
    if (not isinstance(layout, dict) or set(layout) != {"version", "width", "height", "state"}
            or type(layout["version"]) is not int or layout["version"] != 1
            or type(layout["width"]) is not int or not 320 <= layout["width"] <= 8192
            or type(layout["height"]) is not int or not 240 <= layout["height"] <= 8192
            or layout["state"] not in ("normal", "maximized", "fullscreen")):
        raise ValueError("Invalid desktop window layout")


def valid_preferences(values):
    if not isinstance(values, dict) or len(values) > 16000:
        raise ValueError("Invalid preferences")
    for key, value in values.items():
        scoped = SCOPED.fullmatch(key) if isinstance(key, str) else None
        transform = isinstance(key, str) and SKIN_TRANSFORM_KEY.fullmatch(key)
        kind = scoped[1] if scoped else key
        if not scoped and not transform and key not in EXACT_KEYS:
            raise ValueError("Unknown preference")
        if value is None:
            continue
        if not isinstance(value, str) or "\x00" in value:
            raise ValueError("Invalid preference value")
        if transform:
            validate_skin_transform(value)
        elif kind == "desktopWindow":
            validate_desktop_window(value)
        elif kind == "dockState":
            validate_dock_state(value)
        elif kind in {"favoriteSkins", "manualQaReports"}:
            items = decode_json(value.encode())
            if not isinstance(items, list):
                raise ValueError("Invalid preference list")
            if kind == "favoriteSkins":
                valid = all(isinstance(item, str) and len(item) <= 1024 for item in items)
            else:
                valid = all(isinstance(item, dict) and all(
                    cell is None or isinstance(cell, str) or (
                        field == "sourceSkinIds" and isinstance(cell, list)
                        and all(isinstance(source, str) for source in cell)
                    ) for field, cell in item.items()
                ) for item in items)
            if not valid:
                raise ValueError("Invalid preference list item")
        elif len(value) > 1024:
            raise ValueError("Preference is too long")
        elif kind in BOOL_KEYS | {"spineAnimationEnabled"} and value not in {"true", "false"}:
            raise ValueError("Invalid boolean preference")
        elif kind in NUMBER_KEYS | {"modelOffsetX", "modelOffsetY", "modelSizePct"}:
            number = float(value)
            if (not math.isfinite(number) or (kind.endswith("Size") or kind == "modelSizePct") and number <= 0
                    or kind == "voiceVolume" and not 0 <= number <= 1):
                raise ValueError("Invalid numeric preference")
        elif kind == "dockDensity" and value not in {"compact", "medium", "large"}:
            raise ValueError("Invalid Dock density")
        elif kind == "dualFormMode" and value not in {"static", "live2d", "spine"}:
            raise ValueError("Invalid DualForm mode")
        elif kind == "migratedShip" and value != "1":
            raise ValueError("Invalid migration marker")
    return values


def validate_profile(profile):
    if not isinstance(profile, dict):
        raise ValueError("Invalid profile document")
    version = profile.get("schemaVersion")
    if type(version) is int and version > 1:
        raise UnknownVersion("Profile was written by a newer Viewer")
    if (type(version) is not int or version != 1
            or set(profile) - {"lastWrite"} != {"schemaVersion", "revision", "preferences", "legacyImportBlocked"}
            or not isinstance(profile["revision"], str)
            or not REVISION.fullmatch(profile["revision"])
            or type(profile["legacyImportBlocked"]) is not bool):
        raise ValueError("Invalid profile schema")
    valid_preferences(profile["preferences"])
    if "lastWrite" in profile:
        receipt = profile["lastWrite"]
        if (not isinstance(receipt, dict) or set(receipt) != {"id", "digest", "skipped"}
                or not isinstance(receipt["id"], str) or not REVISION.fullmatch(receipt["id"])
                or not isinstance(receipt["digest"], str) or not re.fullmatch(r"[a-f0-9]{64}", receipt["digest"])
                or type(receipt["skipped"]) is not int or not 0 <= receipt["skipped"] <= 16000):
            raise ValueError("Invalid write receipt")
    return profile


@contextmanager
def interprocess_lock(path):
    with path.open("a+b") as stream:
        if os.name == "nt":
            import msvcrt
            stream.seek(0)
            msvcrt.locking(stream.fileno(), msvcrt.LK_LOCK, 1)
        else:
            import fcntl
            fcntl.flock(stream, fcntl.LOCK_EX)
        # Closing the descriptor releases the OS lock, including on process exit.
        yield


def atomic_write(path, profile):
    data = (json.dumps(profile, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode()
    validate_profile(decode_json(data))
    with tempfile.NamedTemporaryFile(dir=path.parent, prefix=".profile-", delete=False) as stream:
        temporary = Path(stream.name)
        try:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        except BaseException:
            stream.close()
            temporary.unlink(missing_ok=True)
            raise
    try:
        if validate_profile(read_json(temporary)) != profile:
            raise OSError("Profile verification failed")
        os.replace(temporary, path)
        if os.name != "nt":
            fd = os.open(path.parent, os.O_RDONLY)
            try:
                os.fsync(fd)
            finally:
                os.close(fd)
    finally:
        temporary.unlink(missing_ok=True)


class ProfileStore:
    def __init__(self, directory):
        self.directory = directory
        self.path = directory / "profile.json"
        self.backup = directory / "profile.previous.json"
        self.lock = directory / "profile.lock"

    def _read(self):
        try:
            return validate_profile(read_json(self.path)), False
        except FileNotFoundError:
            if not self.backup.exists():
                return dict(schemaVersion=1, revision="0" * 32, preferences={}, legacyImportBlocked=False), False
        except (ValueError, RecursionError):
            pass
        try:
            recovered = validate_profile(read_json(self.backup))
        except (FileNotFoundError, ValueError, RecursionError) as error:
            raise RuntimeError("Profile damaged and no valid backup is available") from error
        if self.path.exists():
            # Copy the damaged file without leaving a gap at the primary path.
            with self.path.open("rb") as stream:
                damaged = stream.read(LIMIT + 1)
            if len(damaged) > LIMIT:
                raise RuntimeError("Oversized damaged profile requires manual recovery")
            (self.directory / f"profile.damaged-{uuid4().hex}.bin").write_bytes(damaged)
        recovered["revision"] = uuid4().hex
        recovered["legacyImportBlocked"] = True
        recovered.pop("lastWrite", None)
        atomic_write(self.path, recovered)
        return recovered, True

    def snapshot(self):
        self.directory.mkdir(mode=0o700, parents=True, exist_ok=True)
        with interprocess_lock(self.lock):
            profile, recovered = self._read()
            return {"profile": profile, "recovered": recovered}

    def update(self, expected, values, operation="save", request_id=None):
        if operation == "import":
            if not isinstance(values, dict) or len(values) > 16000:
                raise ValueError("Invalid import")
        else:
            valid_preferences(values)
        digest = None
        if request_id is not None:
            if not isinstance(request_id, str) or not REVISION.fullmatch(request_id):
                raise ValueError("Invalid request ID")
            digest = sha256(json.dumps([expected, operation, values], sort_keys=True).encode()).hexdigest()
        self.directory.mkdir(mode=0o700, parents=True, exist_ok=True)
        with interprocess_lock(self.lock):
            current, _ = self._read()
            receipt = current.get("lastWrite")
            if request_id and receipt and receipt["id"] == request_id:
                if receipt["digest"] != digest:
                    raise ProfileConflict()
                return {"profile": current, "skipped": receipt["skipped"]}
            if current["revision"] != expected:
                raise ProfileConflict()
            settings = current["preferences"]
            blocked = current["legacyImportBlocked"]
            rejected = 0
            if operation == "import":
                merged = dict(settings)
                for key, value in values.items():
                    try:
                        valid_preferences({key: value})
                    except (ValueError, RecursionError):
                        rejected += 1
                        continue
                    if not blocked and key not in settings:
                        merged[key] = value
                    elif settings.get(key) != value or key not in settings:
                        rejected += 1
            elif operation == "reset":
                merged, blocked = {}, True
            else:
                merged = settings | values
            if merged != settings or blocked != current["legacyImportBlocked"]:
                next_profile = dict(current, revision=uuid4().hex, preferences=merged, legacyImportBlocked=blocked)
                next_profile.pop("lastWrite", None)
                if request_id is not None:
                    next_profile["lastWrite"] = {"id": request_id, "digest": digest, "skipped": rejected}
                if self.path.exists():
                    atomic_write(self.backup, current)
                atomic_write(self.path, next_profile)
                current = next_profile
            return {"profile": current, "skipped": rejected}

    def restore(self, source):
        restored = validate_profile(read_json(source))
        self.directory.mkdir(mode=0o700, parents=True, exist_ok=True)
        with interprocess_lock(self.lock):
            try:
                current, _ = self._read()
            except UnknownVersion:
                raise
            except RuntimeError:
                # Preserve the damaged primary in place if its backup is unusable.
                if self.path.exists():
                    import shutil
                    shutil.copyfile(self.path, self.directory / f"profile.damaged-{uuid4().hex}.bin")
            else:
                if self.path.exists():
                    atomic_write(self.backup, current)
            restored.pop("lastWrite", None)
            atomic_write(self.path, dict(restored, revision=uuid4().hex))
