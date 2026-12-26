"""Reviewed JP event aliases. Never infer identity from a shared model alone."""
import argparse
import hashlib
import json
from pathlib import Path
from tempfile import mkdtemp

# Source ship = source skin. Target ship, target skin, exact prefab AND painting.
ALIASES = {
    "900392": ("71801", "718010", "kalangshitade"),
    "900422": ("20513", "205130", "qianwei"),
    "900436": ("70104", "701043", "tashigan_4"),
    "900351": ("10517", "105170", "xinzexi"),
    "900457": ("20210", "202102", "geluosite_3"),
    "900434": ("30508", "305082", "tuzuo_3"),
}


def pair(row):
    return str(row.get("shipId")), str(row.get("skinId"))


def normalize_models(models):
    confirmed = {}
    for model in models:
        rows = model.get("jpSkins", [])
        for old, (ship, skin, prefab) in ALIASES.items():
            sources = [r for r in rows if pair(r) == (old, old)]
            targets = [r for r in rows if pair(r) == (ship, skin)]
            if not sources and not any(r.get("legacyShipId") == old for r in targets):
                continue
            if len(targets) != 1 or len(sources) > 1 or old in confirmed:
                raise ValueError(f"Ambiguous JP mapping for {old}")
            target = targets[0]
            source = sources[0] if sources else target["legacyJP"]
            if (pair(source) != (old, old) or model["prefab"] != prefab or
                    model.get("folder", f"spine-painting/{prefab}") != f"spine-painting/{prefab}" or
                    any(r.get("painting") != prefab or r.get("prefab") != prefab for r in (source, target)) or
                    str(source.get("skinType")) != "-1" or target.get("legacyJP", source) != source):
                raise ValueError(f"JP identity drift for {old}")
            target.update(legacyShipId=old, legacyJP=source)
            if sources:
                rows.remove(source)
            confirmed[old] = ALIASES[old]
    return confirmed


def normalize_dock(rows, confirmed):
    for old, (ship, skin, prefab) in confirmed.items():
        targets = [r for r in rows if pair(r) == (ship, skin)]
        sources = [r for r in rows if pair(r) == (old, old)]
        if not targets and not sources:
            continue
        if (len(targets) != 1 or len(sources) > 1 or
                any(r.get("mode") != "spine" or r.get("folder") != f"spine-painting/{prefab}"
                    for r in targets + sources)):
            raise ValueError(f"Conflicting Dock registration for {old}")
        targets[0]["legacyShipId"] = old
        if sources:
            rows.remove(sources[0])


def normalize_static(ships, confirmed):
    for old, (ship, skin, _) in confirmed.items():
        sources = [r for r in ships if str(r["shipId"]) == old]
        if not sources:
            continue
        targets = [s for r in ships if str(r["shipId"]) == ship
                   for s in r["skins"] if str(s["skinId"]) == skin]
        if len(targets) != 1 or len(sources) != 1 or len(sources[0]["skins"]) != 1:
            raise ValueError(f"Unique Skin or missing target for {old}")
        source, target = sources[0]["skins"][0], targets[0]
        if (str(source["skinId"]) != old or source.get("imagePath") or
                target.get("legacyStatic", sources[0]) != sources[0] or
                any(source.get(k) and source[k] != target.get(k) for k in
                    ("dockPortraitPath", "dockPortraitSha256", "dockPortraitAvailable"))):
            raise ValueError(f"Distinct resources for {old}")
        for voice in source.get("voices", []):
            if not any(all(v.get(k) == voice.get(k) for k in
                           ("key", "text", "cue", "audioPath", "available", "sha256"))
                       for v in target.get("voices", [])):
                raise ValueError(f"Distinct voice for {old}: {voice['key']}")
        target["legacyStatic"] = sources[0]
        ships.remove(sources[0])


def shared_fields(ids, jp):
    result = {}
    for field in ("painting", "prefab"):
        groups = {}
        for key in sorted(ids):
            row = jp.get(key)
            if row and row.get(field):
                groups.setdefault(row[field], []).append((str(row["ship_group"]), key))
        result[field] = {name: pairs for name, pairs in groups.items()
                         if len({ship for ship, _ in pairs}) > 1}
    return result


def digest(data):
    return hashlib.sha256(data).hexdigest()


def migrate(root, apply=False):
    from prepare_static_skin_mvp import atomic_write, parse_targeted_lua_rows
    from tools.import_jp_static_incremental import ProcessLock

    names = ("spine-catalog.json", "dock-catalog.json", "static-skin-catalog.json")
    with ProcessLock(root / "alr-static-import.lock"):
        before = {name: (root / name).read_bytes() for name in names}
        models, dock, static = [json.loads(data) for data in before.values()]
        rows = models["models"]
        confirmed = normalize_models(rows)
        jp = json.loads((root / "alr071-ship-skin-template.json").read_bytes())
        full = {str(r["shipId"]) for r in json.loads((root / "dock-catalog-full.json").read_bytes())}
        ids = {pair(r)[1] for r in dock} | {str(s["skinId"]) for r in static["ships"] for s in r["skins"]}
        template = root / "alr076-current-jp-ship-skin-template.lua"
        current = None
        if template.is_file():
            keys = set(confirmed) | {skin for _, skin, _ in confirmed.values()}
            current = {str(r["id"]): r for r in parse_targeted_lua_rows(template.read_text("utf8"), keys)}
        for old, (ship, skin, prefab) in confirmed.items():
            if ship not in full or old in full or not any(pair(r) == (ship, skin) for r in dock):
                raise ValueError(f"Unexpected Dock identity {old}")
            for group, key in [(old, old), (ship, skin)]:
                for source in [jp] if current is None else [jp, current]:
                    row = source[key]
                    if (str(row["ship_group"]), str(row["id"]), row["prefab"], row["painting"]) != (
                            group, key, prefab, prefab):
                        raise ValueError(f"Unexpected JP template {key}")
        normalize_dock(dock, confirmed)
        normalize_static(static["ships"], confirmed)
        shared = {m["prefab"]: [pair(r) for r in m["jpSkins"]] for m in rows
                  if len({pair(r)[0] for r in m["jpSkins"]}) > 1}
        output = {name: (json.dumps(obj, ensure_ascii=False, indent=2) + "\n").encode()
                  for name, obj in zip(names, (models, dock, static))
                  if obj != json.loads(before[name])}
        report = {"aliases": confirmed, "shared": shared,
                  "crossShipJP": shared_fields(ids | set(confirmed), jp),
                  "outsideFullDock": sorted({pair(r)[0] for r in dock} - full),
                  "before": {k: digest(v) for k, v in before.items()},
                  "after": {k: digest(v) for k, v in (before | output).items()},
                  "changed": list(output)}
        if not apply or not output:
            return report
        backup = Path(mkdtemp(prefix="alr102-", dir=root))
        report["backup"] = str(backup)
        for name, data in before.items():
            atomic_write(backup / name, data)
        atomic_write(backup / "plan.json", json.dumps(report, indent=2).encode())
        written = []
        try:
            for name, data in output.items():
                if any((root / k).read_bytes() != (output[k] if k in written else v)
                       for k, v in before.items()):
                    raise RuntimeError("Concurrent catalog change")
                atomic_write(root / name, data)
                written.append(name)
            atomic_write(backup / "receipt.json", json.dumps(report, indent=2).encode())
        except BaseException:
            for k in reversed(written):
                if (root / k).read_bytes() == output[k]:
                    atomic_write(root / k, before[k])
            raise
        return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    print(json.dumps(migrate(Path("assets"), parser.parse_args().apply), indent=2))
