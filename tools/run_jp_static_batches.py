"""Discover and run bounded JP static painting batches on top of ALR-080."""
from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from tools import import_jp_static_incremental as importer

DEFAULT_PLAN = importer.DEFAULT_PLAN
DEFAULT_CATALOG = importer.DEFAULT_CATALOG
DEFAULT_DOCK_METADATA = importer.DEFAULT_DOCK_METADATA
DEFAULT_RECEIPT = ROOT / "assets/alr081-static-import-receipt.json"
DEFAULT_REPORT = ROOT / "assets/alr081-static-batch-report.json"
DEFAULT_LOCK = ROOT / "assets/alr081-static-batch.lock"
MAX_BATCH_SIZE = 20
MAX_RUN_SIZE = 60


def read_json(path: Path, label: str):
    return importer.read_json(path, label)


def _id_sort(value: str) -> tuple[int, object]:
    return (0, int(value)) if value.isdigit() else (1, value)


def _pid_alive(pid: int) -> bool:
    if pid <= 0:
        return False
    try:
        os.kill(pid, 0)
    except (OSError, ValueError):
        return False
    return True


class RunLock:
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
                    raise RuntimeError(f"batch runner lock is invalid: {self.path}") from error
                if _pid_alive(pid):
                    raise RuntimeError(f"batch runner is already running with pid {pid}")
                self.path.unlink()
                continue
            try:
                payload = {"pid": os.getpid(), "startedAt": datetime.now(timezone.utc).isoformat()}
                os.write(descriptor, json.dumps(payload).encode("utf-8"))
            finally:
                os.close(descriptor)
            self.acquired = True
            return
        raise RuntimeError(f"could not acquire batch runner lock: {self.path}")

    def release(self) -> None:
        if self.acquired:
            self.path.unlink(missing_ok=True)
            self.acquired = False

    def __enter__(self):
        self.acquire()
        return self

    def __exit__(self, _type, _value, _traceback):
        self.release()


def discover_candidates(
    plan: dict,
    catalog: dict,
    dock_rows: dict[str, dict],
    *,
    skin_ids: tuple[str, ...] = (),
) -> tuple[list[dict], list[dict]]:
    rows = importer.plan_rows(plan)
    local = importer.catalog_skin_index(catalog)
    requested = set(str(value) for value in skin_ids)
    candidates = []
    skipped = []
    for skin_id in sorted(rows, key=_id_sort):
        row = rows[skin_id]
        if requested and skin_id not in requested:
            continue
        ship_id = str(row.get("ship_group"))
        if not importer.is_static_row(row):
            skipped.append({"skinId": skin_id, "shipId": ship_id, "reason": "dynamic_or_animated"})
            continue
        if ship_id not in dock_rows:
            skipped.append({"skinId": skin_id, "shipId": ship_id, "reason": "unconfirmed_dock_group"})
            continue
        try:
            image_rel, _image_url = importer._painting_path(row)
        except RuntimeError as error:
            skipped.append({"skinId": skin_id, "shipId": ship_id, "reason": "invalid_painting", "error": str(error)})
            continue
        image_path = ROOT / image_rel
        image_data, image_state = importer.local_valid_image(image_path)
        catalog_state = "present" if (ship_id, skin_id) in local else "missing"
        if catalog_state == "present" and image_data is not None:
            continue
        candidates.append({
            "skinId": skin_id,
            "shipId": ship_id,
            "painting": row.get("painting"),
            "reason": "catalog_missing" if catalog_state == "missing" else f"image_{image_state}",
        })
    if requested:
        known = set(rows)
        for skin_id in sorted(requested - known, key=_id_sort):
            skipped.append({"skinId": skin_id, "reason": "absent_from_plan"})
    return candidates, skipped


def _summary_from_results(results: list[dict]) -> tuple[int, int, list[dict]]:
    imported = 0
    reused = 0
    failed = []
    for result in results:
        for record in result.get("records", []):
            if record.get("status") == "downloaded":
                imported += 1
            elif record.get("status") == "reused":
                reused += 1
        failed.extend(result.get("failed", []))
    return imported, reused, failed


def run_batches(
    *,
    apply: bool = False,
    max_skins: int | None = None,
    skin_ids: tuple[str, ...] = (),
    plan_path: Path = DEFAULT_PLAN,
    catalog_path: Path = DEFAULT_CATALOG,
    dock_metadata_path: Path = DEFAULT_DOCK_METADATA,
    receipt_path: Path = DEFAULT_RECEIPT,
    report_path: Path = DEFAULT_REPORT,
    lock_path: Path = DEFAULT_LOCK,
    source_validator=None,
) -> dict:
    if apply and max_skins is None:
        raise ValueError("--max-skins is required for apply")
    if max_skins is not None and (max_skins < 1 or max_skins > MAX_RUN_SIZE):
        raise ValueError(f"max-skins must be between 1 and {MAX_RUN_SIZE}")
    plan = read_json(plan_path, "ALR-078 JSON plan")
    catalog = read_json(catalog_path, "static catalog") if catalog_path.is_file() else {"schemaVersion": 1, "ships": []}
    dock_rows = importer.dock_ship_rows(dock_metadata_path)
    candidates, skipped = discover_candidates(plan, catalog, dock_rows, skin_ids=skin_ids)
    selected = candidates if max_skins is None else candidates[:max_skins]
    selected_ids = [item["skinId"] for item in selected]
    source_revision = None
    if selected:
        source_rows = [importer.plan_rows(plan)[skin_id] for skin_id in selected_ids]
        source_revision = (source_validator or importer.validate_current_source)(plan, source_rows)
        expected = plan.get("source", {}).get("revision") if isinstance(plan.get("source"), dict) else None
        if source_revision != expected:
            raise RuntimeError(f"JP source revision changed: plan={expected} current={source_revision}")
    report = {
        "schemaVersion": 1,
        "status": "dry-run" if not apply else "running",
        "startedAt": datetime.now(timezone.utc).isoformat(),
        "plan": str(plan_path),
        "sourceRevision": source_revision,
        "maxSkins": max_skins,
        "candidateCount": len(candidates),
        "selectedSkinIds": selected_ids,
        "skipped": skipped,
        "batches": [],
    }
    if not apply:
        report["status"] = "dry-run"
        report["wouldRunBatches"] = [selected_ids[index:index + MAX_BATCH_SIZE]
                                      for index in range(0, len(selected_ids), MAX_BATCH_SIZE)]
        return report
    results = []
    with RunLock(lock_path):
        for offset in range(0, len(selected_ids), MAX_BATCH_SIZE):
            batch_ids = tuple(selected_ids[offset:offset + MAX_BATCH_SIZE])
            result = importer.import_selected(
                batch_ids,
                apply=True,
                plan_path=plan_path,
                catalog_path=catalog_path,
                dock_metadata_path=dock_metadata_path,
                receipt_path=receipt_path,
                source_validator=source_validator,
            )
            batch_id_set = set(batch_ids)
            batch_records = [record for record in result.get("records", [])
                             if str(record.get("skinId")) in batch_id_set]
            batch_result = {**result, "records": batch_records}
            results.append(batch_result)
            report["batches"].append({
                "index": len(report["batches"]) + 1,
                "skinIds": list(batch_ids),
                "status": result.get("status"),
                "records": batch_records,
                "failed": result.get("failed", []),
            })
    imported, reused, failed = _summary_from_results(results)
    report["status"] = "partial" if failed else "complete"
    report["finishedAt"] = datetime.now(timezone.utc).isoformat()
    report["importedCount"] = imported
    report["reusedCount"] = reused
    report["failedCount"] = len(failed)
    report["failed"] = failed
    report["confirmedSkinIds"] = [record.get("skinId") for result in results
                                   for record in result.get("records", [])]
    importer.atomic_json_write(report_path, report)
    return report


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--max-skins", type=int, help=f"apply at most N candidates, maximum {MAX_RUN_SIZE}")
    parser.add_argument("--skin-ids", nargs="+", help="restrict automatic candidates to these skin IDs")
    parser.add_argument("--dry-run", action="store_true", help="report candidates without changing files (default)")
    parser.add_argument("--plan", type=Path, default=DEFAULT_PLAN)
    parser.add_argument("--catalog", type=Path, default=DEFAULT_CATALOG)
    parser.add_argument("--dock-metadata", type=Path, default=DEFAULT_DOCK_METADATA)
    parser.add_argument("--receipt", type=Path, default=DEFAULT_RECEIPT)
    parser.add_argument("--report", type=Path, default=DEFAULT_REPORT)
    parser.add_argument("--lock", type=Path, default=DEFAULT_LOCK)
    args = parser.parse_args()
    apply = args.max_skins is not None and not args.dry_run
    result = run_batches(apply=apply, max_skins=args.max_skins,
                         skin_ids=tuple(args.skin_ids or ()), plan_path=args.plan,
                         catalog_path=args.catalog, dock_metadata_path=args.dock_metadata,
                         receipt_path=args.receipt, report_path=args.report, lock_path=args.lock)
    print(json.dumps({key: result.get(key) for key in
                      ("status", "candidateCount", "importedCount", "reusedCount", "failedCount")},
                     ensure_ascii=False, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
