"""Prepare the current JP skin library with resumable Nagami and MuMu sources."""
from __future__ import annotations
import argparse, hashlib, json, shutil, time
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor, as_completed
import prepare_static_skin_mvp as nagami

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "assets" / "jp-library"

def good(path: Path, kind: str) -> bool:
    if not path.is_file() or path.stat().st_size == 0: return False
    data = path.read_bytes()
    if kind == "png": return nagami.valid_image(data)
    if kind == "ogg": return nagami.valid_ogg(data)
    return len(data) >= 16

def copy_mumu(root: Path | None, painting: str, destination: Path, kind: str) -> bool:
    if root is None: return False
    candidates = [root / kind / f"{painting}.png", root / "painting" / f"{painting}.png"] if kind == "png" else [root / "voicelines" / f"{painting}.ogg"]
    for source in candidates:
        if good(source, kind):
            destination.parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(source, destination); return True
    return False

def fetch(url: str, destination: Path, kind: str, mumu: Path | None, painting: str = "") -> str:
    if good(destination, kind): return "cached"
    if copy_mumu(mumu, painting or destination.stem, destination, kind): return "mumu"
    try:
        data = nagami.request_bytes(url, nagami.MAX_IMAGE_BYTES if kind == "png" else nagami.MAX_AUDIO_BYTES)
        if (kind == "png" and not nagami.valid_image(data)) or (kind == "ogg" and not nagami.valid_ogg(data)): raise ValueError("invalid media")
        nagami.atomic_write(destination, data); return "nagami"
    except Exception as exc:
        return f"missing:{type(exc).__name__}"

def prepare(mumu: Path | None = None, workers: int = 8, limit: int | None = None, dry_run: bool = False) -> dict:
    rows, revision = nagami.load_source()
    rows = [r for r in rows if isinstance(r, dict) and isinstance(r.get("painting"), str)]
    rows.sort(key=lambda r: (str(r.get("ship_group", "")), int(r.get("id", 0))))
    if limit: rows = rows[:limit]
    manifest = {"schemaVersion": 1, "revision": revision, "sourcePolicy": "Nagami first with verified local MuMu fallback", "skins": []}
    jobs = []
    for row in rows:
        sid, ship, painting = str(row["id"]), str(row.get("ship_group", "")), row["painting"]
        base = OUT / "media" / painting
        item = {"shipId": ship, "skinId": sid, "painting": painting, "animationPrefab": row.get("painting"), "kind": "live2d" if row.get("l2d_animations") else "static", "imagePath": str((base / "image.png").relative_to(ROOT)), "portraitPath": str((base / "portrait.png").relative_to(ROOT)), "voicePath": str((base / "voice").relative_to(ROOT)), "ready": False}
        manifest["skins"].append(item)
        jobs += [(item, "image", f"{nagami.ASSET_BASE}/JP/painting/{painting}.png", base / "image.png", "png", painting), (item, "portrait", f"{nagami.ASSET_BASE}/JP/shipyardicon/{painting}.png", base / "portrait.png", "png", painting)]
        try:
            voice_meta = json.loads(nagami.request_bytes(f"{nagami.DATA_BASE}/voices/JP/{sid}.json", 2 * 1024 * 1024))
        except Exception:
            voice_meta = {}
        item["voices"] = []
        for value in voice_meta.values() if isinstance(voice_meta, dict) else []:
            cue = value.get("cue") if isinstance(value, dict) else None
            if isinstance(cue, str) and cue.replace("/", "_").isalnum():
                voice_path = OUT / "media" / "voice" / f"{cue.replace('/', '_')}.ogg"
                item["voices"].append({"cue": cue, "path": str(voice_path.relative_to(ROOT))})
                jobs.append((item, "voice", f"{nagami.ASSET_BASE}/JP/voicelines/{cue}.ogg", voice_path, "ogg", cue))
    if not dry_run:
        with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
            futures = {pool.submit(fetch, url, dest, kind, mumu, painting):(item, field) for item, field, url, dest, kind, painting in jobs}
            for future in as_completed(futures):
                item, field = futures[future]; item[field + "Status"] = future.result()
        for item in manifest["skins"]:
            item["ready"] = item.get("imageStatus") in {"cached", "nagami", "mumu"} and item.get("portraitStatus") in {"cached", "nagami", "mumu"}
    manifest["summary"] = {"skins": len(rows), "ready": sum(x["ready"] for x in manifest["skins"]), "missing": sum(not x["ready"] for x in manifest["skins"]), "generatedAt": int(time.time())}
    if not dry_run:
        nagami.atomic_write(OUT / "manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2).encode())
        nagami.atomic_write(OUT / "report.json", json.dumps(manifest["summary"], indent=2).encode())
    return manifest

def main() -> int:
    p = argparse.ArgumentParser(); p.add_argument("--mumu-root", type=Path); p.add_argument("--workers", type=int, default=8); p.add_argument("--limit", type=int); p.add_argument("--dry-run", action="store_true"); a = p.parse_args()
    result = prepare(a.mumu_root, a.workers, a.limit, a.dry_run); print(json.dumps(result["summary"], ensure_ascii=False)); return 0
if __name__ == "__main__": raise SystemExit(main())
