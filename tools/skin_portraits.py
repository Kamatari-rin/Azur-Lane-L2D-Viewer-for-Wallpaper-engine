"""Inspect compact JP portraits and publish exact per-Skin registrations."""
from collections import Counter
from contextlib import nullcontext
import json
from pathlib import Path
import re
import subprocess
import tempfile

import alr065_prepare_jp as library
from alr067_recover_missing import recover_image
import prepare_static_skin_mvp as static
from tools import import_jp_static_incremental as transactions
from tools import recover_local_voice_gaps as device
from tools.voice_recovery import index_catalog, install, publish_catalog, safe_path, sha

ROOT = Path(__file__).resolve().parents[1]
CACHE = "assets/alr101-portraits"
ICONS = "assets/static-skins/dock-icons/"
KEY = re.compile(r"[A-Za-z0-9_-]+")


def read_png(path):
    if path.suffix.lower() != ".png":
        raise ValueError("unsupported-format")
    if path.stat().st_size > static.MAX_DOCK_ICON_BYTES:
        raise ValueError("oversized")
    data = path.read_bytes()
    if not static.dock_icon_dimensions(data):
        if len(data) >= 26 and data.startswith(b"\x89PNG\r\n\x1a\n"):
            size = (int.from_bytes(data[16:20], "big"), int.from_bytes(data[20:24], "big"))
            if size != (216, 288) or data[25] != 6:
                raise ValueError(f"unsupported-png: {size[0]}x{size[1]} color={data[25]}")
        raise ValueError("invalid-png")
    return data


def projection(catalog, dock, spine):
    payload = json.dumps(dict(catalog=catalog, dock=dock, spine=spine)).encode()
    output = subprocess.check_output(
        ["node", "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", str(ROOT / "tools/portrait_routes.cjs")],
        input=payload)
    return {(r["shipId"], r["skinId"]): r for r in json.loads(output)}


def file_status(root, relative, hashes):
    if not relative:
        return "absent"
    if not isinstance(relative, str):
        return "unsafe-path"
    if relative not in hashes:
        try:
            if "\\" in relative or ".." in relative or not re.fullmatch(
                    r"assets/(?:static-skins/dock-icons/[^/]+|dock-full/portraits/[^/]+|[^/]+/icon)\.[a-zA-Z]+",
                    relative):
                raise ValueError("unsafe-path")
            hashes[relative] = ("valid", sha(read_png(safe_path(root, relative))))
        except FileNotFoundError:
            hashes[relative] = ("missing", None)
        except (ValueError, OSError) as exc:
            hashes[relative] = (str(exc) if isinstance(exc, ValueError) else "unreadable", None)
    return hashes[relative][0]


def inventory(root, rows, skins):
    hashes = {}
    for pair, row in rows.items():
        skin = skins.get(pair, {})
        path = skin.get("dockPortraitPath")
        state = file_status(root, path, hashes)
        if state == "valid" and skin.get("dockPortraitSha256") not in (None, hashes[path][1]):
            state = "hash-conflict"
        row["path"] = path
        row["physical"] = state
        row["registered"] = skin.get("dockPortraitAvailable") is True
        row["runtime"] = [dict(path=p, status=file_status(root, p, hashes)) for p in row["paths"]]
        row["selected"] = next((p["path"] for p in row["runtime"] if p["status"] == "valid"), None)
        row["isDefaultSelection"] = row["defaultId"] == row["skinId"]
        row["state"] = ("ready" if row["registered"] and state == "valid" else
                        "unregistered" if state == "valid" else
                        "missing" if state in ("absent", "missing") else
                        "unknown" if state in ("unreadable", "unsupported-format") else "invalid")


def select(rows, ids, ship_id, audit):
    if audit is not None:
        if ids is not None or ship_id is not None:
            raise ValueError("Use audit or IDs separately")
        pairs = list(dict.fromkeys((str(r["shipId"]), str(r["skinId"])) for r in audit["issues"]
                                   if r.get("role") == "dock-portrait" or r.get("resourceType") == "dock-portrait"))
        if any(pair not in rows for pair in pairs):
            raise ValueError("unknown audit identity")
        return pairs
    if ids is None:
        if ship_id is not None:
            raise ValueError("ship_id requires skin IDs")
        return list(rows)
    pairs = []
    for sid in ([ids] if isinstance(ids, (str, int)) else ids):
        sid = library.validate_skin_id(sid)
        matches = [p for p in rows if p[1] == sid and (ship_id is None or p[0] == str(ship_id))]
        if len(matches) != 1 or matches[0] in pairs:
            raise ValueError(f"Unknown, duplicate or ambiguous Skin {sid}, specify --ship-id")
        pairs.append(matches[0])
    return pairs


def exact_key(pair, evidence, dock):
    matches = [m for m in evidence["matches"] if str(m["shipId"]) == pair[0] and m["source"] != "fullDock"]
    if dock.get("mode") == "spine":
        prefab = dock.get("prefab")
        if not prefab or dock.get("folder") != "spine-painting/" + prefab or not any(
                m["source"] == "spine" and m.get("package") == dock["folder"] and m.get("painting")
                and prefab in (m.get("prefab"), m["painting"]) for m in matches):
            raise ValueError("unconfirmed-spine-mapping")
    keys = {m["painting"] for m in matches if m.get("painting")}
    if len(keys) != 1:
        raise ValueError("ambiguous-painting" if keys else "unknown-painting")
    key = keys.pop()
    if not KEY.fullmatch(key):
        raise ValueError("unsafe-painting")
    return key


def manifest(raw):
    result = {}
    for line in raw.decode("utf-8-sig").splitlines():
        fields = line.split(",")
        if len(fields) < 3 or not re.fullmatch(r"shipyardicon/[a-z0-9_-]+", fields[0]):
            continue
        name, size, digest = fields[:3]
        if name in result or not size.isdecimal() or not re.fullmatch("[0-9a-fA-F]{32}", digest):
            raise ValueError("invalid shipyardicon manifest")
        result[name] = dict(size=int(size), md5=digest.lower())
    return result


class PortraitSources:
    def __init__(self, root, full, apply, online, adb, serial):
        self.root, self.full = root, full
        self.apply, self.online, self.adb, self.serial = apply, online, adb, serial
        self.remote = None
        self.remote_error = None
        self.local = []
        self.results = {}
        for folder in ("assets/alr067", CACHE):
            path = root / folder / "hashes.csv"
            if path.is_file():
                self.local.append((folder, manifest(path.read_bytes())))

    def bundle(self, key, name):
        for folder, entries in self.local:
            path = safe_path(self.root, f"{folder}/{name}")
            if name in entries and device.bank_matches(path, entries[name]):
                return path, entries[name], "local-bundle"
        if not self.apply or not self.adb:
            return None
        if self.remote is None:
            self.remote = {}
            try:
                self.serial = device.find_serial(self.adb, self.serial)
                raw = device.adb_output(self.adb, self.serial, "exec-out", "cat", device.REMOTE_ROOT + "hashes.csv")
                self.remote = manifest(raw)
                static.atomic_write(self.root / CACHE / "hashes.csv", raw)
            except Exception as exc:
                self.remote_error = str(exc)
        if self.remote_error:
            raise ValueError("manifest-unavailable: " + self.remote_error)
        if name not in self.remote:
            raise ValueError("not-in-manifest")
        expected = self.remote[name]
        dest = safe_path(self.root, f"{CACHE}/{name}")
        if not device.bank_matches(dest, expected):
            with tempfile.TemporaryDirectory() as work:
                tmp = Path(work) / key
                subprocess.run([self.adb, "-s", self.serial, "pull",
                                device.REMOTE_ROOT + "AssetBundles/" + name, str(tmp)],
                               stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, check=True, timeout=120)
                if not device.bank_matches(tmp, expected):
                    raise ValueError("bundle-checksum")
                install(dest, tmp.read_bytes())
        return dest, expected, "mumu"

    def resolve(self, key, sid):
        if key not in self.results:
            errors = []
            try:
                data, source = self.locate(key, sid, errors)
            except Exception as exc:
                errors.append(str(exc) or type(exc).__name__)
                data, source = None, None
            self.results[key] = (data, source, errors)
        return self.results[key]

    def locate(self, key, sid, errors):
        skin = static.skin_record(dict(id=sid, painting=key))
        url = skin["dockPortraitSource"]
        dock = self.full.get(url, {})
        job = next(j for j in library.jobs_for(skin, dock, None, root=self.root) if j[0] == "shipyardicon")
        for kind, path in [("cached", self.root / job[1]), *job[3]]:
            try:
                relative = path.relative_to(self.root).as_posix()
                if kind == "dock" and not re.fullmatch(r"assets/dock-full/portraits/[\w-]+\.png", relative):
                    raise ValueError("unsafe Dock path")
                data = read_png(safe_path(self.root, relative))
                if kind == "dock" and dock.get("portraitSha256") not in (None, sha(data)):
                    raise ValueError("Full Dock hash mismatch")
                return data, dict(kind=kind, path=relative, url=url)
            except FileNotFoundError:
                continue
            except (ValueError, OSError) as exc:
                errors.append(f"{kind}: {exc}")
        if self.apply and self.online:
            data, status = library.fetch_media("shipyardicon", url)
            if data:
                return data, dict(kind=status, url=url)
            errors.append(status)
        name = "shipyardicon/" + key.lower()
        bundle = self.bundle(key, name)
        if bundle:
            path, expected, kind = bundle
            data = recover_image(skin, "dockPortrait", {name: expected["md5"]},
                                 bundle_path=path, extract_only=True)
            if not data:
                raise ValueError("unsupported-bundle-portrait")
            return data, dict(kind=kind, bundle=name, **expected)
        return None, None


def register(root, item, data, source, skin, dock, ships, catalog, apply):
    ship, sid = item["shipId"], item["skinId"]
    digest = sha(data)
    original = skin or {}
    target = ICONS + f"{ship}-{sid}-{digest}.png"
    if source["kind"] == "cached":
        target = source["path"]
    if not KEY.fullmatch(ship) or not KEY.fullmatch(sid):
        raise ValueError("unsafe identity")
    dest = safe_path(root, target)
    item.update(target=target, sha256=digest, source=source)
    if dest.exists() and sha(dest.read_bytes()) != digest:
        raise ValueError("destination-conflict")
    if (item["state"] == "ready" and original.get("dockPortraitPath") == target
            and (source["kind"] != "user" or original.get("dockPortraitProvenance") == source)):
        item["result"] = "unchanged"
        return
    if not apply:
        item["result"] = "planned"
        return
    install(dest, data)
    if sha(read_png(dest)) != digest:
        raise ValueError("destination-drift")
    if skin is None:
        if ship not in ships:
            ships[ship] = dict(shipId=ship, name=dock["displayName"], skins=[])
            catalog["ships"].append(ships[ship])
        skin = dict(skinId=sid, name=dock["displayName"], voices=[])
        ships[ship]["skins"].append(skin)
    for field in ("dockPortraitSource", "dockPortraitBundle"):
        skin.pop(field, None)
    if "url" in source:
        skin["dockPortraitSource"] = source["url"]
    if "bundle" in source:
        skin["dockPortraitBundle"] = source["bundle"]
    skin.update(dockPortraitPath=target, dockPortraitAvailable=True, dockPortraitWidth=216,
                dockPortraitHeight=288, dockPortraitSha256=digest, dockPortraitStatus=source["kind"],
                dockPortraitProvenance=source)
    item["result"] = "registered"


def run(*, inspect, ids=None, ship_id=None, audit=None, files=None, provenance=None, root=ROOT,
        apply=False, expected_hash=None, online=False, adb=None, serial=None):
    root = Path(root).resolve()
    assets = root / "assets"
    path = assets / "static-skin-catalog.json"
    if files is not None:
        if not ids or not isinstance(provenance, str) or not provenance.strip():
            raise ValueError("install requires IDs and explicit provenance")
        files = [files] if isinstance(files, (str, Path)) else list(files)
    with transactions.ProcessLock(assets / "alr-static-import.lock") if apply else nullcontext():
        if apply:
            receipt = root / CACHE / "receipt.json"
            if any(assets.glob("*.json.pending")) or (assets / "alr100-voice-recovery/receipt.json.pending").exists():
                raise RuntimeError("another catalog transaction is pending")
            transactions.recover_pending_transaction(receipt, path)
        original = path.read_bytes()
        before = sha(original)
        if expected_hash is not None and before != expected_hash:
            raise RuntimeError("stale plan")
        catalog = json.loads(original)
        ships, skins, _ = index_catalog(catalog)
        inputs = {}

        def read(name, default):
            p = assets / name
            inputs[p] = p.read_bytes() if p.exists() else None
            return json.loads(inputs[p]) if inputs[p] else default

        dock = read("dock-catalog.json", [])
        spine = read("spine-catalog.json", {"models": []})
        full = {d.get("portraitSource"): d for d in read("dock-catalog-full.json", [])}
        installed = {(str(d["shipId"]), str(d["skinId"])): d for d in dock}
        rows = projection(catalog, dock, spine)
        pairs = select(rows, ids, ship_id, audit)
        if files is not None and len(files) != len(pairs):
            raise ValueError("one file per Skin required")
        inventory(root, {k: rows[k] for k in pairs}, skins)
        needed = {sid for ship, sid in pairs if rows[ship, sid]["state"] != "ready" or files is not None}
        evidence = inspect(needed, root, identities_only=True) if needed else {}
        sources = PortraitSources(root, full, apply, online, adb, serial) if files is None else None
        if apply:
            install(root / CACHE / f"static-{before}.json", original)
        for index, pair in enumerate(pairs):
            row = rows[pair]
            skin = skins.get(pair)
            package = installed.get(pair, {})
            if files is None and row["state"] == "ready":
                row["result"] = "unchanged"
                continue
            try:
                if row["projectedId"] != pair[1]:
                    raise ValueError("shared-or-absent-projection")
                if skin is None and row["mode"] != "spine":
                    raise ValueError("unsupported-registration")
                if row["state"] in ("unknown", "invalid") and files is None:
                    raise ValueError("manual-review")
                if files is not None:
                    supplied = Path(files[index]).resolve()
                    if supplied.is_relative_to((assets / "static-skins/images").resolve()):
                        raise ValueError("painting-not-portrait")
                    data = read_png(supplied)
                    source = dict(kind="user", provenance=provenance)
                else:
                    key = exact_key(pair, evidence[pair[1]], package)
                    row["painting"] = key
                    data, source, row["errors"] = sources.resolve(key, pair[1])
                    if not data:
                        raise ValueError("no-verified-source" if apply else "needs-source")
                register(root, row, data, source, skin, package, ships, catalog, apply)
            except (ValueError, OSError) as exc:
                row.update(result="blocked", reason=str(exc))
        items = [rows[k] for k in pairs]
        after = before
        if apply:
            changed = [i for i in items if i["result"] == "registered"]
            if changed:
                projected = projection(catalog, dock, spine)
                for pair, old in rows.items():
                    new = projected[pair]
                    if any(old[k] != new[k] for k in ("projectedId", "defaultId", "mode")):
                        raise RuntimeError("unexpected projection change")
                for row in changed:
                    current = projected[row["shipId"], row["skinId"]]
                    if current["paths"][:1] != [row["target"]]:
                        raise RuntimeError("portrait not selected")
                    if sha(read_png(safe_path(root, row["target"]))) != row["sha256"]:
                        raise RuntimeError("portrait drift")
            if any((p.read_bytes() if p.exists() else None) != raw for p, raw in inputs.items()):
                raise RuntimeError("mapping drift")
            after = publish_catalog(root, path, original, catalog, bool(changed), CACHE)
    summary = dict(identities=len(items), before=before, after=after,
                   state=Counter(i["state"] for i in items), results=Counter(i["result"] for i in items),
                   projectedWithoutPaths=sum(not i["paths"] for i in items),
                   runtimeFiles=Counter(p["status"] for i in items for p in i["runtime"]),
                   selectedMissing=sum(not i["selected"] for i in items),
                   defaultMissing=sum(i["isDefaultSelection"] and not i["selected"] for i in items),
                   sources=Counter(i["source"]["kind"] for i in items if i.get("source")),
                   blockers=Counter(i["reason"] for i in items if "reason" in i))
    return dict(mode="apply" if apply else "plan", summary=summary, items=items)
