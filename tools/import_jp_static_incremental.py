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
    load_targeted_lua_rows,
)

DEFAULT_PLAN = ROOT / "assets/alr078-jp-library-update-plan.json"
DEFAULT_CATALOG = ROOT / "assets/static-skin-catalog.json"
DEFAULT_DOCK_METADATA = ROOT / "assets/dock-source/ships-JP.json"
DEFAULT_RECEIPT = ROOT / "assets/alr080-static-import-receipt.json"
DEFAULT_RUN_SUMMARY = ROOT / "assets/alr080-static-run-summary.json"
DEFAULT_LOCK = ROOT / "assets/alr-static-import.lock"
MAX_PILOT_SKINS = 20
IMAGE_DIRECTORY = Path("assets/static-skins/images")
PAINTING_PATTERN = re.compile(r"[A-Za-z0-9_-]+")


def _pid_alive(pid: int) -> bool:
    if pid <= 0:
        return False
    try:
        os.kill(pid, 0)
    except (OSError, ValueError):
        return False
    return True


class ProcessLock:
    def __init__(self, path: Path):
        self.path = path
        self.acquired = False

    def acquire(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        for _ in range(2):
            try:
                descriptor = os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            except FileExistsError:
                try:
                    payload = json.loads(self.path.read_text(encoding="utf-8"))
                    pid = int(payload.get("pid"))
                except (OSError, ValueError, TypeError, json.JSONDecodeError) as error:
                    raise RuntimeError(f"static importer lock is invalid: {self.path}") from error
                if _pid_alive(pid):
                    raise RuntimeError(f"static importer is already running with pid {pid}")
                self.path.unlink()
                continue
            try:
                payload = {"pid": os.getpid(), "startedAt": datetime.now(timezone.utc).isoformat()}
                os.write(descriptor, json.dumps(payload).encode("utf-8"))
            finally:
                os.close(descriptor)
            self.acquired = True
            return
        raise RuntimeError(f"could not acquire static importer lock: {self.path}")

    def release(self) -> None:
        if self.acquired:
            self.path.unlink(missing_ok=True)
            self.acquired = False

    def __enter__(self):
        self.acquire()
        return self

    def __exit__(self, _type, _value, _traceback):
        self.release()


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


def transaction_path(receipt_path: Path) -> Path:
    return receipt_path.with_name(receipt_path.name + ".pending")


def _resolved(path: Path | str) -> Path:
    return Path(path).resolve()


def _inside(path: Path, directory: Path) -> bool:
    try:
        path.relative_to(directory)
    except ValueError:
        return False
    return True


def _json_bytes(payload: dict) -> bytes:
    return (json.dumps(payload, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def write_run_summary(path: Path, result: dict) -> str | None:
    summary = {
        "schemaVersion": 1,
        "status": "partial" if result.get("failed") and result.get("records") else
                  ("failed" if result.get("failed") else "complete"),
        "finishedAt": datetime.now(timezone.utc).isoformat(),
        "sourceRevision": result.get("sourceRevision"),
        "confirmedSkinIds": [record.get("skinId") for record in result.get("records", [])],
        "failed": result.get("failed", []),
        "downloadedCount": result.get("downloadedCount", 0),
        "reusedCount": result.get("reusedCount", 0),
        "receiptPath": result.get("receiptPath"),
    }
    try:
        atomic_json_write(path, summary)
    except (OSError, ValueError) as error:
        return str(error)
    return None


def _remove_transaction_files(journal: dict) -> None:
    for entry in journal.get("files", []):
        backup = entry.get("backup") if isinstance(entry, dict) else None
        if isinstance(backup, str):
            Path(backup).unlink(missing_ok=True)


def _validate_pending_transaction(receipt_path: Path, catalog_path: Path) -> tuple[dict, list[tuple[Path, bytes | None]]]:
    journal_path = transaction_path(receipt_path)
    journal = read_json(journal_path, "pending import transaction")
    if not isinstance(journal, dict) or not isinstance(journal.get("files"), list):
        raise RuntimeError(f"pending import transaction is invalid: {journal_path}")
    expected_journal = _resolved(journal_path)
    image_root = _resolved(ROOT / IMAGE_DIRECTORY)
    expected_catalog = _resolved(catalog_path)
    expected_receipt = _resolved(receipt_path)
    backup_root = expected_receipt.parent
    expected_targets = {expected_catalog: "catalog", expected_receipt: "receipt"}
    entries: list[tuple[Path, bytes | None]] = []
    seen_targets: set[Path] = set()
    expected_hash = journal.get("expectedReceiptSha256")
    if not isinstance(expected_hash, str) or not re.fullmatch(r"[0-9a-f]{64}", expected_hash):
        raise RuntimeError(f"pending import transaction has an invalid receipt hash: {journal_path}")
    for entry in journal["files"]:
        if not isinstance(entry, dict) or not isinstance(entry.get("path"), str):
            raise RuntimeError(f"pending import transaction has an invalid file entry: {journal_path}")
        target = _resolved(entry["path"])
        if target in seen_targets:
            raise RuntimeError(f"pending import transaction repeats target path: {target}")
        seen_targets.add(target)
        kind = expected_targets.get(target)
        if kind is None:
            if not _inside(target, image_root) or target.suffix.lower() != ".png":
                raise RuntimeError(f"pending import transaction has an uncontrolled target path: {target}")
        backup_value = entry.get("backup")
        if backup_value is None:
            backup = None
        elif isinstance(backup_value, str):
            backup_path = _resolved(backup_value)
            if not _inside(backup_path, backup_root) or not backup_path.name.startswith(".alr080-backup-") or backup_path.suffix != ".part":
                raise RuntimeError(f"pending import transaction has an uncontrolled backup path: {backup_path}")
            if not backup_path.is_file():
                raise RuntimeError(f"pending import transaction backup is missing: {backup_path}")
            backup = backup_path.read_bytes()
            backup_hash = entry.get("sha256")
            if not isinstance(backup_hash, str) or not re.fullmatch(r"[0-9a-f]{64}", backup_hash):
                raise RuntimeError(f"pending import transaction backup hash is missing: {backup_path}")
            if hashlib.sha256(backup).hexdigest() != backup_hash:
                raise RuntimeError(f"pending import transaction backup is corrupt: {backup_path}")
        else:
            raise RuntimeError(f"pending import transaction has an invalid backup path: {target}")
        entries.append((target, backup))
    if seen_targets != set(expected_targets) and not seen_targets.issuperset(set(expected_targets)):
        raise RuntimeError(f"pending import transaction does not cover catalog and receipt: {journal_path}")
    if expected_journal in seen_targets:
        raise RuntimeError(f"pending import transaction targets its own journal: {journal_path}")
    return journal, entries


def pending_transaction_diagnostic(receipt_path: Path, catalog_path: Path = DEFAULT_CATALOG) -> dict:
    journal_path = transaction_path(receipt_path)
    if not journal_path.is_file():
        return {"present": False, "path": str(journal_path)}
    try:
        journal, entries = _validate_pending_transaction(receipt_path, catalog_path)
        return {"present": True, "path": str(journal_path), "valid": True,
                "fileCount": len(entries), "expectedReceiptSha256": journal["expectedReceiptSha256"]}
    except (OSError, RuntimeError, ValueError) as error:
        return {"present": True, "path": str(journal_path), "valid": False, "error": str(error)}


def recover_pending_transaction(receipt_path: Path, catalog_path: Path = DEFAULT_CATALOG) -> None:
    journal_path = transaction_path(receipt_path)
    if not journal_path.is_file():
        return
    journal, entries = _validate_pending_transaction(receipt_path, catalog_path)
    expected = journal.get("expectedReceiptSha256")
    receipt_matches = False
    if isinstance(expected, str) and receipt_path.is_file():
        receipt_matches = hashlib.sha256(receipt_path.read_bytes()).hexdigest() == expected
    if not receipt_matches:
        for target, backup in entries:
            restore_bytes(target, backup)
    _remove_transaction_files(journal)
    journal_path.unlink(missing_ok=True)


def begin_transaction(receipt_path: Path, files: list[tuple[Path, bytes | None]], expected_receipt: bytes) -> dict:
    journal_path = transaction_path(receipt_path)
    backups = []
    for path, data in files:
        if data is None:
            backups.append({"path": str(_resolved(path)), "backup": None})
            continue
        fd, name = tempfile.mkstemp(prefix=".alr080-backup-", suffix=".part", dir=receipt_path.parent)
        try:
            with os.fdopen(fd, "wb") as stream:
                stream.write(data)
        except Exception:
            if os.path.exists(name):
                os.remove(name)
            raise
        backups.append({"path": str(_resolved(path)), "backup": str(_resolved(name)),
                        "sha256": hashlib.sha256(data).hexdigest()})
    journal = {"schemaVersion": 1, "files": backups,
               "expectedReceiptSha256": hashlib.sha256(expected_receipt).hexdigest()}
    atomic_json_write(journal_path, journal)
    return journal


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


# The targeted Lua parser exposes the scalar identity fields below. The ALR-078
# JSON normalizer also carries spine_use_live2d, but Lua does not expose that
# field in the targeted row and it cannot be used for an exact source check.
SOURCE_FIELDS = ("id", "ship_group", "group_index", "name", "painting", "prefab", "skin_type")


def _source_value(value):
    return str(value) if isinstance(value, (int, float)) else value


def validate_current_source(plan: dict, selected: list[dict]) -> str:
    expected = plan.get("source", {}).get("revision") if isinstance(plan.get("source"), dict) else None
    if not isinstance(expected, str) or not expected:
        raise RuntimeError("ALR-078 plan has no JP source revision")
    source_rows, current_revision = load_targeted_lua_rows({str(row["id"]) for row in selected})
    if current_revision != expected:
        raise RuntimeError(f"JP source revision changed: plan={expected} current={current_revision}")
    current_by_id = {str(row.get("id")): row for row in source_rows}
    for planned in selected:
        skin_id = str(planned["id"])
        current = current_by_id.get(skin_id)
        if current is None:
            raise RuntimeError(f"skin {skin_id} is absent from current JP source")
        for field in SOURCE_FIELDS:
            if _source_value(current.get(field)) != _source_value(planned.get(field)):
                raise RuntimeError(f"skin {skin_id} does not match ALR-078 plan field {field}")
        if current.get("l2d_animations"):
            raise RuntimeError(f"skin {skin_id} has dynamic Live2D animation metadata")
    return expected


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
    source_validator=None,
    run_summary_path: Path = DEFAULT_RUN_SUMMARY,
    lock_path: Path = DEFAULT_LOCK,
    lock_acquired: bool = False,
) -> dict:
    if apply and not lock_acquired:
        with ProcessLock(lock_path):
            return import_selected(
                skin_ids,
                apply=True,
                plan_path=plan_path,
                catalog_path=catalog_path,
                dock_metadata_path=dock_metadata_path,
                receipt_path=receipt_path,
                source_validator=source_validator,
                run_summary_path=run_summary_path,
                lock_path=lock_path,
                lock_acquired=True,
            )
    if not skin_ids:
        raise ValueError("--skin-ids requires at least one skin ID")
    if len(skin_ids) > MAX_PILOT_SKINS:
        raise ValueError(f"pilot accepts at most {MAX_PILOT_SKINS} skin IDs")
    normalized = tuple(str(value) for value in skin_ids)
    if len(set(normalized)) != len(normalized):
        raise ValueError("--skin-ids must be unique")
    if _resolved(run_summary_path) == _resolved(receipt_path):
        raise ValueError("run-summary must be separate from receipt")

    pending_diagnostic = pending_transaction_diagnostic(receipt_path, catalog_path)
    if apply:
        recover_pending_transaction(receipt_path, catalog_path)
        pending_diagnostic = {"present": False, "path": str(transaction_path(receipt_path))}
    plan = read_json(plan_path, "ALR-078 JSON plan")
    rows = plan_rows(plan)
    missing = [skin_id for skin_id in normalized if skin_id not in rows]
    if missing:
        raise ValueError("skin IDs are absent from ALR-078 plan: " + ", ".join(missing))
    selected = [rows[skin_id] for skin_id in normalized]
    source_revision = (source_validator or validate_current_source)(plan, selected)
    expected_revision = plan.get("source", {}).get("revision") if isinstance(plan.get("source"), dict) else None
    if source_revision != expected_revision:
        raise RuntimeError(f"JP source revision changed: plan={expected_revision} current={source_revision}")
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
    previous_source = previous_receipt.get("source", {}) if isinstance(previous_receipt, dict) else {}
    if previous_receipt and (not isinstance(previous_source, dict) or
                             previous_source.get("revision") != source_revision):
        raise RuntimeError("existing receipt belongs to a different JP source revision")
    records = []
    failures = []
    pending_by_path: dict[Path, bytes] = {}
    reused_count = 0
    downloaded_count = 0
    planned_cache: dict[Path, bytes] = {}
    for row in selected:
        skin_id = str(row["id"])
        ship_id = str(row["ship_group"])
        try:
            image_rel, image_url = _painting_path(row)
        except (RuntimeError, ValueError) as error:
            failures.append({"shipId": ship_id, "skinId": skin_id, "error": str(error)})
            continue
        image_path = ROOT / image_rel
        data, state = local_valid_image(image_path)
        if data is not None:
            reused_count += 1
        elif image_path in planned_cache:
            data, state = planned_cache[image_path], "downloaded"
        elif not apply:
            state = "would_download"
        else:
            try:
                data = request_bytes(image_url, MAX_IMAGE_BYTES)
            except (OSError, ValueError, urllib.error.URLError) as error:
                failures.append({"shipId": ship_id, "skinId": skin_id, "error": f"image download failed: {error}"})
                continue
            if not valid_image(data):
                failures.append({"shipId": ship_id, "skinId": skin_id, "error": "downloaded image is not a valid PNG"})
                continue
            pending_by_path[image_path] = data
            planned_cache[image_path] = data
            downloaded_count += 1
            state = "downloaded"
        records.append({"shipId": ship_id, "skinId": skin_id, "painting": row.get("painting"),
                        "preparedResourcePath": image_rel, "status": state,
                        **({"sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data)} if data is not None else {})})

    if not apply:
        return {"schemaVersion": 1, "status": "dry-run", "plan": str(plan_path), "records": records,
                "failed": failures, "sourceRevision": source_revision,
                "downloadedCount": 0, "reusedCount": reused_count,
                "pendingTransaction": pending_diagnostic}
    if not records:
        result = {"schemaVersion": 1, "status": "failed", "plan": str(plan_path), "records": [],
                  "failed": failures, "sourceRevision": source_revision,
                  "downloadedCount": 0, "reusedCount": reused_count,
                  "receiptPath": str(receipt_path)}
        result["summaryError"] = write_run_summary(run_summary_path, result)
        return result

    catalog_backup = catalog_path.read_bytes() if catalog_path.is_file() else None
    image_backups = {path: path.read_bytes() if path.is_file() else None for path in pending_by_path}
    updates_by_ship: dict[str, dict] = {}
    for row, record in zip((row for row in selected if str(row["id"]) in {r["skinId"] for r in records}), records):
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
                failures.append({"shipId": ship_id, "skinId": str(row["id"]),
                                 "error": "confirmed Dock metadata has no ship name"})
                continue
            ship = updates_by_ship.setdefault(ship_id, {"shipId": ship_id, "name": dock_name, "skins": []})
        ship["skins"].append(skin)
    records = [record for record in records if not any(
        record["shipId"] == failure.get("shipId") and record["skinId"] == failure.get("skinId")
        for failure in failures
    )]
    if not records:
        result = {"schemaVersion": 1, "status": "failed", "plan": str(plan_path), "records": [],
                  "failed": failures, "sourceRevision": source_revision,
                  "downloadedCount": 0, "reusedCount": reused_count,
                  "receiptPath": str(receipt_path)}
        result["summaryError"] = write_run_summary(run_summary_path, result)
        return result
    updates = {"schemaVersion": catalog.get("schemaVersion", 1), "source": catalog.get("source", {}),
               "ships": list(updates_by_ship.values())}
    merged = merge_catalog(catalog, updates, set(updates_by_ship), images_only=True)
    old_records = {(str(record.get("shipId")), str(record.get("skinId"))): record
                   for record in previous_receipt.get("records", []) if isinstance(record, dict)}
    old_records.update({(record["shipId"], record["skinId"]): record for record in records})
    previous_batches = previous_receipt.get("batches", []) if isinstance(previous_receipt, dict) else []
    if not isinstance(previous_batches, list):
        previous_batches = []
    batch = {"importedAt": datetime.now(timezone.utc).isoformat(), "records": records,
             "failed": failures, "downloadedCount": downloaded_count, "reusedCount": reused_count}
    previous_downloaded = previous_receipt.get("downloadedCount", 0) if isinstance(previous_receipt, dict) else 0
    previous_reused = previous_receipt.get("reusedCount", 0) if isinstance(previous_receipt, dict) else 0
    previous_failed = previous_receipt.get("failedCount", 0) if isinstance(previous_receipt, dict) else 0
    receipt = {"schemaVersion": 1, "status": "imported", "plan": str(plan_path),
               "source": {**plan.get("source", {}), "revision": source_revision},
               "importedAt": batch["importedAt"], "records": list(old_records.values()),
               "batches": [*previous_batches, batch],
               "downloadedCount": previous_downloaded + downloaded_count,
               "reusedCount": previous_reused + reused_count,
               "failed": failures, "failedCount": previous_failed + len(failures)}
    receipt_bytes = _json_bytes(receipt)
    journal_path = transaction_path(receipt_path)
    receipt_path.parent.mkdir(parents=True, exist_ok=True)
    journal = None
    try:
        journal = begin_transaction(receipt_path,
                                    [(catalog_path, catalog_backup), (receipt_path, receipt_backup),
                                     *[(path, backup) for path, backup in image_backups.items()]],
                                    receipt_bytes)
        for path, data in pending_by_path.items():
            write_bytes_atomic(path, data)
        atomic_json_write(catalog_path, merged)
        atomic_json_write(receipt_path, receipt)
        if journal is not None:
            _remove_transaction_files(journal)
        journal_path.unlink(missing_ok=True)
        receipt["receiptPath"] = str(receipt_path)
        receipt["summaryError"] = write_run_summary(run_summary_path, receipt)
        return receipt
    except Exception:
        if journal is not None:
            restore_bytes(catalog_path, catalog_backup)
            for path, backup in image_backups.items():
                restore_bytes(path, backup)
            restore_bytes(receipt_path, receipt_backup)
            _remove_transaction_files(journal)
            journal_path.unlink(missing_ok=True)
        raise


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--skin-ids", nargs="+")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--apply", action="store_true", help="download and update the catalog")
    mode.add_argument("--dry-run", action="store_true", help="show planned work without downloading (default)")
    mode.add_argument("--recover", action="store_true", help="recover a pending transaction without importing")
    parser.add_argument("--plan", type=Path, default=DEFAULT_PLAN)
    parser.add_argument("--catalog", type=Path, default=DEFAULT_CATALOG)
    parser.add_argument("--dock-metadata", type=Path, default=DEFAULT_DOCK_METADATA)
    parser.add_argument("--receipt", type=Path, default=DEFAULT_RECEIPT)
    parser.add_argument("--run-summary", type=Path, default=DEFAULT_RUN_SUMMARY)
    parser.add_argument("--lock", type=Path, default=DEFAULT_LOCK)
    args = parser.parse_args()
    if args.recover:
        with ProcessLock(args.lock):
            recover_pending_transaction(args.receipt, args.catalog)
        print(json.dumps({"status": "recovered", "receipt": str(args.receipt)}, ensure_ascii=False, sort_keys=True))
        return 0
    if not args.skin_ids:
        parser.error("--skin-ids is required unless --recover is used")
    result = import_selected(tuple(args.skin_ids), apply=args.apply, plan_path=args.plan,
                             catalog_path=args.catalog, dock_metadata_path=args.dock_metadata,
                             receipt_path=args.receipt, run_summary_path=args.run_summary,
                             lock_path=args.lock)
    summary = {key: result.get(key, 0) for key in ("status", "downloadedCount", "reusedCount")}
    summary["failedCount"] = len(result.get("failed", []))
    print(json.dumps(summary, ensure_ascii=False, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
