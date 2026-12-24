"""Import a small, explicitly selected set of JP static paintings from ALR-078."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
import tempfile
import urllib.error
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from prepare_static_skin_mvp import (
    ASSET_BASE,
    MAX_IMAGE_BYTES,
    atomic_write as write_bytes_atomic,
    merge_catalog,
    request_bytes,
    skin_record,
    valid_image,
)

DEFAULT_PLAN = ROOT / "assets/alr078-jp-library-update-plan.json"
DEFAULT_CATALOG = ROOT / "assets/static-skin-catalog.json"
DEFAULT_DOCK_METADATA = ROOT / "assets/dock-source/ships-JP.json"
DEFAULT_RECEIPT = ROOT / "assets/alr079-static-import-receipt.json"
MAX_PILOT_SKINS = 5
IMAGE_DIRECTORY = Path("assets/static-skins/images")
PAINTING_PATTERN = re.compile(r"[A-Za-z0-9_-]+")


def read_json(path: Path, label: str):
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError) as error:
        raise RuntimeError(f"cannot read {label} {path}: {error}") from error
    return value


def atomic_json_write(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(prefix=path.name + ".", suffix=".part", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as stream:
            json.dump(payload, stream, ensure_ascii=False, indent=2)
            stream.write("\n")
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.remove(temporary)


def restore_bytes(path: Path, data: bytes | None) -> None:
    """Restore a pre-operation file without using an injected writer."""
    if data is None:
        path.unlink(missing_ok=True)
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(prefix=path.name + ".restore.", suffix=".part", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.remove(temporary)


def _id_sort(value: str) -> tuple[int, object]:
    return (0, int(value)) if value.isdigit() else (1, value)


def plan_rows(plan: dict) -> dict[str, dict]:
    if not isinstance(plan, dict) or plan.get("status") != "ready":
        raise RuntimeError("ALR-078 plan must have status=ready")
    changes = plan.get("changes")
    if not isinstance(changes, dict):
        raise RuntimeError("ALR-078 plan has no changes object")
    rows: dict[str, dict] = {}
    for row in changes.get("newSkins", []):
        if isinstance(row, dict) and row.get("id") is not None:
            rows[str(row["id"])] = row
    for change in changes.get("changedSkins", []):
        row = change.get("after") if isinstance(change, dict) else None
        if isinstance(row, dict) and row.get("id") is not None:
            rows[str(row["id"])] = row
    return rows


def dock_ship_rows(path: Path) -> dict[str, dict]:
    payload = read_json(path, "JP Dock metadata")
    ships = payload.get("ships") if isinstance(payload, dict) else None
    if not isinstance(ships, list):
        raise RuntimeError("JP Dock metadata has no ships list")
    return {str(row.get("groupId")): row for row in ships
            if isinstance(row, dict) and row.get("groupId") is not None}


def is_static_row(row: dict) -> bool:
    # ALR-078 normalizes these fields from ship_skin_template. Dynamic and
    # Spine/DualForm rows are deliberately excluded from this painting pilot.
    skin_type = row.get("skin_type")
    if isinstance(skin_type, str) and skin_type.lstrip("-").isdigit():
        skin_type = int(skin_type)
    spine_flag = row.get("spine_use_live2d", 0)
    if isinstance(spine_flag, str) and spine_flag.isdigit():
        spine_flag = int(spine_flag)
    explicit_kind = str(row.get("kind", "")).lower()
    if explicit_kind in {"dynamic", "live2d", "spine", "dualform", "dual_form"}:
        return False
    if any(row.get(field) for field in ("spine", "spineData", "dualForm", "dual_form", "animationPrefab")):
        return False
    return skin_type in (-1, 0) and spine_flag in (0, None)


def catalog_skin_index(catalog: dict) -> dict[tuple[str, str], dict]:
    return {
        (str(ship.get("shipId")), str(skin.get("skinId"))): skin
        for ship in catalog.get("ships", [])
        if isinstance(ship, dict)
        for skin in ship.get("skins", [])
        if isinstance(skin, dict)
    }


def local_valid_image(path: Path) -> tuple[bytes | None, str]:
    try:
        data = path.read_bytes()
    except OSError:
        return None, "missing"
    if len(data) <= MAX_IMAGE_BYTES and valid_image(data):
        return data, "reused"
    return None, "invalid"


def _painting_path(row: dict) -> tuple[str, str]:
    painting = row.get("painting")
    if not isinstance(painting, str) or not PAINTING_PATTERN.fullmatch(painting):
        raise RuntimeError(f"{row.get('id')}: JP painting is missing")
    image_root = (ROOT / IMAGE_DIRECTORY).resolve()
    image_path = (image_root / f"{painting}.png").resolve()
    try:
        image_path.relative_to(image_root)
    except ValueError as error:
        raise RuntimeError(f"{row.get('id')}: JP painting path escapes image directory") from error
    image_rel = image_path.relative_to(ROOT).as_posix()
    return image_rel, f"{ASSET_BASE}/JP/painting/{painting}.png"


def import_selected(
    skin_ids: tuple[str, ...],
    *,
    apply: bool = False,
    plan_path: Path = DEFAULT_PLAN,
    catalog_path: Path = DEFAULT_CATALOG,
    dock_metadata_path: Path = DEFAULT_DOCK_METADATA,
    receipt_path: Path = DEFAULT_RECEIPT,
) -> dict:
    if not skin_ids:
        raise ValueError("--skin-ids requires at least one skin ID")
    if len(skin_ids) > MAX_PILOT_SKINS:
        raise ValueError(f"pilot accepts at most {MAX_PILOT_SKINS} skin IDs")
    normalized = tuple(str(value) for value in skin_ids)
    if len(set(normalized)) != len(normalized):
        raise ValueError("--skin-ids must be unique")

    plan = read_json(plan_path, "ALR-078 JSON plan")
    rows = plan_rows(plan)
    missing = [skin_id for skin_id in normalized if skin_id not in rows]
    if missing:
        raise ValueError("skin IDs are absent from ALR-078 plan: " + ", ".join(missing))
    selected = [rows[skin_id] for skin_id in normalized]
    non_static = [str(row.get("id")) for row in selected if not is_static_row(row)]
    if non_static:
        raise ValueError("dynamic/Spine/DualForm records are excluded: " + ", ".join(non_static))

    dock_rows = dock_ship_rows(dock_metadata_path)
    dock_ids = set(dock_rows)
    unconfirmed = sorted({str(row.get("ship_group")) for row in selected if str(row.get("ship_group")) not in dock_ids}, key=_id_sort)
    if unconfirmed:
        raise ValueError("ship groups are not confirmed in Dock metadata: " + ", ".join(unconfirmed))

    catalog = read_json(catalog_path, "static catalog") if catalog_path.is_file() else {"schemaVersion": 1, "ships": []}
    if not isinstance(catalog, dict) or not isinstance(catalog.get("ships", []), list):
        raise RuntimeError("static catalog is not an object with a ships list")
    existing = catalog_skin_index(catalog)
    existing_ships = {str(ship.get("shipId")): ship for ship in catalog.get("ships", [])
                      if isinstance(ship, dict) and ship.get("shipId") is not None}
    receipt_backup = receipt_path.read_bytes() if receipt_path.is_file() else None
    previous_receipt = read_json(receipt_path, "existing import receipt") if receipt_backup is not None else {}
    if previous_receipt and (not isinstance(previous_receipt, dict) or
                             not isinstance(previous_receipt.get("records", []), list)):
        raise RuntimeError("existing import receipt has no records list")
    records = []
    pending_writes: list[tuple[Path, bytes]] = []
    reused_count = 0
    downloaded_count = 0
    for row in selected:
        skin_id = str(row["id"])
        ship_id = str(row["ship_group"])
        image_rel, image_url = _painting_path(row)
        image_path = ROOT / image_rel
        data, state = local_valid_image(image_path)
        if data is not None:
            reused_count += 1
        elif not apply:
            state = "would_download"
        else:
            try:
                data = request_bytes(image_url, MAX_IMAGE_BYTES)
            except (OSError, ValueError, urllib.error.URLError) as error:
                raise RuntimeError(f"{ship_id}/{skin_id}: image download failed: {error}") from error
            if not valid_image(data):
                raise RuntimeError(f"{ship_id}/{skin_id}: downloaded image is not a valid PNG")
            pending_writes.append((image_path, data))
            downloaded_count += 1
            state = "downloaded"
        records.append({"shipId": ship_id, "skinId": skin_id, "painting": row.get("painting"),
                        "preparedResourcePath": image_rel, "status": state,
                        **({"sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data)} if data is not None else {})})

    if not apply:
        return {"schemaVersion": 1, "status": "dry-run", "plan": str(plan_path), "records": records,
                "downloadedCount": 0, "reusedCount": reused_count}

    catalog_backup = catalog_path.read_bytes() if catalog_path.is_file() else None
    image_backups = {path: path.read_bytes() if path.is_file() else None for path, _ in pending_writes}
    try:
        for path, data in pending_writes:
            write_bytes_atomic(path, data)
        updates_by_ship: dict[str, dict] = {}
        for row, record in zip(selected, records):
            skin = skin_record(row)
            old_skin = existing.get((str(row["ship_group"]), str(row["id"])))
            if old_skin:
                # Keep catalog-owned voice, animation and recovery metadata when a
                # plan row is refreshed. The painting fields below are the only
                # resource fields this importer owns.
                skin = {**skin, **old_skin}
            skin["imagePath"] = record["preparedResourcePath"]
            skin["imageSource"] = f"{ASSET_BASE}/JP/painting/{row['painting']}.png"
            skin["painting"] = row["painting"]
            skin["imageAvailable"] = True
            skin["imageBytes"] = record["bytes"]
            skin["imageSha256"] = record["sha256"]
            ship_id = str(row["ship_group"])
            if ship_id in existing_ships:
                ship = updates_by_ship.setdefault(ship_id, {**existing_ships[ship_id], "skins": []})
            else:
                dock_name = dock_rows[ship_id].get("name")
                if not isinstance(dock_name, str) or not dock_name:
                    raise RuntimeError(f"{ship_id}: confirmed Dock metadata has no ship name")
                ship = updates_by_ship.setdefault(ship_id, {"shipId": ship_id, "name": dock_name, "skins": []})
            ship["skins"].append(skin)
        updates = {"schemaVersion": catalog.get("schemaVersion", 1), "source": catalog.get("source", {}),
                   "ships": list(updates_by_ship.values())}
        merged = merge_catalog(catalog, updates, set(updates_by_ship), images_only=True)
        atomic_json_write(catalog_path, merged)

        old_records = {(
            str(record.get("shipId")), str(record.get("skinId"))
        ): record for record in previous_receipt.get("records", []) if isinstance(record, dict)}
        old_records.update({(record["shipId"], record["skinId"]): record for record in records})
        previous_batches = previous_receipt.get("batches", []) if isinstance(previous_receipt, dict) else []
        if not isinstance(previous_batches, list):
            previous_batches = []
        batch = {"importedAt": datetime.now(timezone.utc).isoformat(), "records": records,
                 "downloadedCount": downloaded_count, "reusedCount": reused_count}
        previous_downloaded = previous_receipt.get("downloadedCount", 0) if isinstance(previous_receipt, dict) else 0
        previous_reused = previous_receipt.get("reusedCount", 0) if isinstance(previous_receipt, dict) else 0
        receipt = {"schemaVersion": 1, "status": "imported", "plan": str(plan_path),
                   "source": plan.get("source", {}), "importedAt": batch["importedAt"],
                   "records": list(old_records.values()), "batches": [*previous_batches, batch],
                   "downloadedCount": previous_downloaded + downloaded_count,
                   "reusedCount": previous_reused + reused_count}
        atomic_json_write(receipt_path, receipt)
        return receipt
    except Exception:
        restore_bytes(catalog_path, catalog_backup)
        for path, backup in image_backups.items():
            restore_bytes(path, backup)
        restore_bytes(receipt_path, receipt_backup)
        raise


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--skin-ids", nargs="+", required=True)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--apply", action="store_true", help="download and update the catalog")
    mode.add_argument("--dry-run", action="store_true", help="show planned work without downloading (default)")
    parser.add_argument("--plan", type=Path, default=DEFAULT_PLAN)
    parser.add_argument("--catalog", type=Path, default=DEFAULT_CATALOG)
    parser.add_argument("--dock-metadata", type=Path, default=DEFAULT_DOCK_METADATA)
    parser.add_argument("--receipt", type=Path, default=DEFAULT_RECEIPT)
    args = parser.parse_args()
    result = import_selected(tuple(args.skin_ids), apply=args.apply, plan_path=args.plan,
                             catalog_path=args.catalog, dock_metadata_path=args.dock_metadata,
                             receipt_path=args.receipt)
    print(json.dumps({key: result[key] for key in ("status", "downloadedCount", "reusedCount")}, ensure_ascii=False, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
