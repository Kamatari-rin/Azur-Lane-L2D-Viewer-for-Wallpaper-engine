"""Recover only audited missing JP voice cues from installed MuMu ACB banks."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import tempfile
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"
STATIC_CATALOG = ASSETS / "static-skin-catalog.json"
AUDIT_REPORT = ROOT / "reports" / "voice-routing-audit.json"
RECOVERY_ROOT = ASSETS / "alr097-voice-recovery"
EXTRACTION_REPORT = ROOT / "reports" / "voice-recovery-manifest.json"
REMOTE_ROOT = "/sdcard/Android/data/com.YoStarJP.AzurLane/files/"


def digest(data: bytes, algorithm: str = "md5") -> str:
    return hashlib.new(algorithm, data).hexdigest()


def find_adb(explicit: str | None) -> str:
    if explicit:
        return explicit
    found = shutil.which("adb.exe") or shutil.which("adb")
    if not found:
        raise FileNotFoundError("MuMu ADB was not found. Pass --adb-path.")
    return found


def find_serial(adb: str, explicit: str | None) -> str:
    if explicit:
        return explicit
    output = subprocess.check_output([adb, "devices"], text=True, timeout=20)
    devices = [line.split()[0] for line in output.splitlines()[1:] if "\tdevice" in line]
    if len(devices) != 1:
        raise RuntimeError(f"Expected one connected ADB device, found {len(devices)}. Pass --serial.")
    return devices[0]


def adb_output(adb: str, serial: str, *arguments: str) -> bytes:
    return subprocess.check_output([adb, "-s", serial, *arguments], timeout=120)


def load_bank_manifest(data: bytes) -> dict[str, dict[str, object]]:
    result = {}
    for line in data.decode("utf-8-sig").splitlines():
        fields = line.split(",")
        if len(fields) < 3 or not fields[0].startswith("cue/") or not fields[0].endswith(".b"):
            continue
        try:
            size = int(fields[1])
        except ValueError:
            continue
        result[fields[0][4:-2]] = {"size": size, "md5": fields[2]}
    return result


def indexed_missing_cues(report: dict, catalog: dict) -> list[dict]:
    skin_by_key = {
        (str(ship["shipId"]), str(skin["skinId"])): skin
        for ship in catalog.get("ships", [])
        for skin in ship.get("skins", [])
    }
    cues: dict[str, dict] = {}
    for skin in report.get("skins", []):
        identity = (str(skin["shipId"]), str(skin["skinId"]))
        catalog_skin = skin_by_key.get(identity)
        if not catalog_skin:
            continue
        voices = {str(voice.get("audioPath")): voice for voice in catalog_skin.get("voices", [])}
        for action in skin.get("staticFallback", {}).get("actions", []):
            relative = action.get("path")
            if not relative or action.get("fileStatus") != "missing":
                continue
            voice = voices.get(relative)
            if not voice or not voice.get("cue"):
                continue
            match = re.fullmatch(r"assets/static-skins/audio/(cv-[A-Za-z0-9_-]+)/([A-Za-z0-9_-]+)\.ogg", relative)
            if not match:
                continue
            cue = f"{match.group(1)}/{match.group(2)}"
            entry = cues.setdefault(cue, {
                "cue": cue,
                "bank": match.group(1),
                "audioPath": relative,
                "action": action.get("action"),
                "references": [],
            })
            reference = {"shipId": identity[0], "skinId": identity[1], "action": action.get("action")}
            if reference not in entry["references"]:
                entry["references"].append(reference)
    return [cues[key] for key in sorted(cues)]


def inspect_bank(cli: str, bank_path: Path, work: Path) -> dict[str, dict]:
    acb_path = work / f"{bank_path.stem}.acb"
    shutil.copyfile(bank_path, acb_path)
    output = subprocess.check_output([cli, "-m", "-I", "-S", "0", str(acb_path)], timeout=120)
    records = [json.loads(line) for line in output.splitlines() if line.strip()]
    counts: dict[str, int] = {}
    for record in records:
        name = record["streamInfo"]["name"]
        counts[name] = counts.get(name, 0) + 1
    return {
        record["streamInfo"]["name"]: record
        for record in records
        if counts[record["streamInfo"]["name"]] == 1
    }


def decode_cue(cli: str, bank_path: Path, cue: dict, stream: dict, work: Path) -> bytes:
    acb_path = work / f"{bank_path.stem}.acb"
    stream_index = stream["streamInfo"]["index"]
    output_path = work / f"{bank_path.stem}-{stream_index}.wav"
    subprocess.run([cli, "-s", str(stream_index), "-o", str(output_path), str(acb_path)],
                   stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=120, check=True)
    validate_pcm(output_path, stream)
    return output_path.read_bytes()


def validate_pcm(path: Path, stream: dict) -> None:
    with wave.open(str(path), "rb") as decoded:
        expected = (stream["channels"], stream["sampleRate"], stream["playSamples"], 2)
        actual = (decoded.getnchannels(), decoded.getframerate(), decoded.getnframes(), decoded.getsampwidth())
        pcm = decoded.readframes(decoded.getnframes())
        if actual != expected or len(pcm) != decoded.getnframes() * decoded.getnchannels() * 2 or not any(pcm):
            raise ValueError("decoded PCM validation failed")


def atomic_write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    try:
        temporary.write_bytes(data)
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def cumulative_recovery_counts(previous: dict, catalog: dict, root: Path = ROOT) -> dict:
    outputs = [item for item in previous.get("outputs", []) if item.get("cue") and item.get("path")]
    retained = [item for item in outputs if (root / item["path"]).is_file() and hashlib.sha256((root / item["path"]).read_bytes()).hexdigest() == item.get("sha256")]
    banks = previous.get("bankOperations", [])
    catalog_records = sum(
        1 for ship in catalog.get("ships", []) for skin in ship.get("skins", [])
        for voice in skin.get("voices", [])
        if voice.get("recoverySource", {}).get("kind") == "installed-mumu-jp-voice-bank"
    )
    return {
        "verifiedBanks": sum(item.get("status") in ("matched", "partial") for item in banks),
        "recoveredUniqueCues": len(retained),
        "verifiedExistingOutputs": len(retained),
        "updatedCatalogVoiceRecords": catalog_records,
    }


def recover(adb: str, serial: str | None, cli: str) -> dict:
    catalog = json.loads(STATIC_CATALOG.read_text(encoding="utf-8"))
    audit = json.loads(AUDIT_REPORT.read_text(encoding="utf-8"))
    previous = {}
    if EXTRACTION_REPORT.is_file():
        try:
            previous = json.loads(EXTRACTION_REPORT.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            previous = {}
    previous_output_by_cue = {item["cue"]: item for item in previous.get("outputs", []) if item.get("cue") and item.get("path")}
    cues = indexed_missing_cues(audit, catalog)
    if not cues and previous_output_by_cue:
        bank_operations = previous.get("bankOperations", [])
        cumulative = cumulative_recovery_counts(previous, catalog)
        result = {
            "schemaVersion": 1,
            "source": previous.get("source", {"kind": "installed-mumu-jp", "manifest": "hashes-cv.csv", "package": "com.YoStarJP.AzurLane"}),
            "requestedUniqueCues": 0,
            "verifiedBanks": cumulative["verifiedBanks"],
            "verifiedBanksThisRun": 0,
            "recoveredUniqueCues": cumulative["recoveredUniqueCues"],
            "newlyRecoveredUniqueCues": 0,
            "verifiedExistingOutputs": cumulative["verifiedExistingOutputs"],
            "updatedCatalogVoiceRecords": cumulative["updatedCatalogVoiceRecords"],
            "newlyUpdatedCatalogVoiceRecords": 0,
            "bankOperations": bank_operations,
            "cueFailures": [],
            "outputs": [item for item in previous.get("outputs", []) if item.get("cue") and item.get("path") and (ROOT / item["path"]).is_file()],
        }
        EXTRACTION_REPORT.parent.mkdir(parents=True, exist_ok=True)
        EXTRACTION_REPORT.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        return result
    if serial is None:
        serial = find_serial(adb, None)
    manifest_data = adb_output(adb, serial, "exec-out", "cat", REMOTE_ROOT + "hashes-cv.csv")
    banks = load_bank_manifest(manifest_data)
    bank_names = sorted({cue["bank"] for cue in cues})
    RECOVERY_ROOT.mkdir(parents=True, exist_ok=True)
    bank_directory = RECOVERY_ROOT / "cue"
    work_records = []
    prepared: dict[str, tuple[dict, bytes]] = {}
    errors: dict[str, str] = {}
    with tempfile.TemporaryDirectory(prefix="alr097-voice-") as temporary_directory:
        work = Path(temporary_directory)
        for bank_name in bank_names:
            expected = banks.get(bank_name)
            bank_path = bank_directory / f"{bank_name}.b"
            record = {"bank": bank_name, "source": f"AssetBundles/cue/{bank_name}.b", "destination": f"assets/alr097-voice-recovery/cue/{bank_name}.b"}
            if not expected:
                record.update(status="not-in-installed-manifest", reason="no exact cue-bank row in installed hashes-cv.csv")
                work_records.append(record)
                for cue in cues:
                    if cue["bank"] == bank_name:
                        errors[cue["cue"]] = "bank-not-in-installed-manifest"
                continue
            record.update(expectedSize=expected["size"], expectedMd5=expected["md5"])
            data = None
            if bank_path.is_file():
                candidate = bank_path.read_bytes()
                if len(candidate) == expected["size"] and digest(candidate) == expected["md5"]:
                    data = candidate
            if data is None:
                remote_path = REMOTE_ROOT + f"AssetBundles/cue/{bank_name}.b"
                temporary_bank = work / f"{bank_name}.b"
                try:
                    subprocess.run([adb, "-s", serial, "pull", remote_path, str(temporary_bank)],
                                   stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=180, check=True)
                    candidate = temporary_bank.read_bytes()
                    if len(candidate) != expected["size"] or digest(candidate) != expected["md5"]:
                        raise ValueError("pulled bank size or MD5 does not match installed hashes-cv.csv")
                    bank_directory.mkdir(parents=True, exist_ok=True)
                    if bank_path.exists() and bank_path.read_bytes() != candidate:
                        raise FileExistsError("refusing to replace a different local recovery bank")
                    if not bank_path.exists():
                        atomic_write(bank_path, candidate)
                    data = candidate
                    record["pulledThisRun"] = True
                except Exception as error:
                    record.update(status="pull-or-checksum-failed", reason=type(error).__name__)
                    work_records.append(record)
                    for cue in cues:
                        if cue["bank"] == bank_name:
                            errors[cue["cue"]] = "pull-or-checksum-failed"
                    continue
            else:
                record["pulledThisRun"] = False
            try:
                streams = inspect_bank(cli, bank_path, work)
                bank_cues = [cue for cue in cues if cue["bank"] == bank_name]
                record["requestedCues"] = len(bank_cues)
                record["matchedCues"] = 0
                for cue in bank_cues:
                    stream_name = cue["cue"].split("/", 1)[1]
                    stream = streams.get(stream_name)
                    if not stream:
                        errors[cue["cue"]] = "cue-name-not-found-or-ambiguous-in-verified-bank"
                        continue
                    output_relative = cue["audioPath"][:-4] + ".wav"
                    output_path = ROOT / output_relative
                    prior_output = previous_output_by_cue.get(cue["cue"], {})
                    if output_path.is_file() and prior_output.get("sha256") == hashlib.sha256(output_path.read_bytes()).hexdigest():
                        validate_pcm(output_path, stream)
                        audio_data = output_path.read_bytes()
                    else:
                        audio_data = decode_cue(cli, bank_path, cue, stream, work)
                    if output_path.exists() and output_path.read_bytes() != audio_data:
                        errors[cue["cue"]] = "refusing-to-replace-different-local-audio"
                        continue
                    if not output_path.exists():
                        atomic_write(output_path, audio_data)
                    prepared[cue["cue"]] = ({**cue, "outputPath": output_relative, "streamIndex": stream["streamInfo"]["index"], "bankMd5": expected["md5"]}, audio_data)
                    record["matchedCues"] += 1
                record["status"] = "matched" if record["matchedCues"] == record["requestedCues"] else "partial"
            except Exception as error:
                record.update(status="bank-decode-inspection-failed", reason=type(error).__name__)
                for cue in cues:
                    if cue["bank"] == bank_name and cue["cue"] not in prepared:
                        errors[cue["cue"]] = "bank-decode-inspection-failed"
            work_records.append(record)

    updated_records = 0
    for ship in catalog.get("ships", []):
        for skin in ship.get("skins", []):
            for voice in skin.get("voices", []):
                for cue, (recovered, data) in prepared.items():
                    if voice.get("cue") != cue:
                        continue
                    current_audio_path = voice.get("audioPath")
                    if current_audio_path and (ROOT / current_audio_path).is_file():
                        continue
                    voice["originalAudioPath"] = voice.get("audioPath")
                    voice["audioPath"] = recovered["outputPath"]
                    voice["available"] = True
                    voice["status"] = "mumu"
                    voice["sha256"] = hashlib.sha256(data).hexdigest()
                    voice["recoverySource"] = {
                        "kind": "installed-mumu-jp-voice-bank",
                        "bank": f"AssetBundles/cue/{recovered['bank']}.b",
                        "bankMd5": recovered["bankMd5"],
                        "streamIndex": recovered["streamIndex"],
                    }
                    updated_records += 1

    if updated_records:
        data = (json.dumps(catalog, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
        atomic_write(STATIC_CATALOG, data)
    previous_outputs = {item["cue"]: item for item in previous.get("outputs", []) if item.get("cue") and item.get("path")}
    current_outputs = [{"cue": value[0]["cue"], "path": value[0]["outputPath"], "skinRefs": value[0]["references"], "sourceBank": f"AssetBundles/cue/{value[0]['bank']}.b", "bankMd5": value[0]["bankMd5"], "streamIndex": value[0]["streamIndex"], "sha256": hashlib.sha256(value[1]).hexdigest()} for _, value in sorted(prepared.items())]
    previous_outputs.update({item["cue"]: item for item in current_outputs})
    catalog_references: dict[str, list[dict[str, str]]] = {}
    for ship in catalog.get("ships", []):
        for skin in ship.get("skins", []):
            for voice in skin.get("voices", []):
                cue = voice.get("cue")
                if not cue:
                    continue
                reference = {"shipId": str(ship["shipId"]), "skinId": str(skin["skinId"]), "action": str(voice.get("key", ""))}
                references = catalog_references.setdefault(cue, [])
                if reference not in references:
                    references.append(reference)
    for cue, output in previous_outputs.items():
        if cue in catalog_references:
            output["skinRefs"] = catalog_references[cue]
    retained_outputs = [item for _, item in sorted(previous_outputs.items()) if (ROOT / item["path"]).is_file() and hashlib.sha256((ROOT / item["path"]).read_bytes()).hexdigest() == item.get("sha256")]
    previous_banks = {item["bank"]: item for item in previous.get("bankOperations", [])}
    previous_banks.update({item["bank"]: item for item in work_records})
    cumulative_catalog_recoveries = sum(
        1
        for ship in catalog.get("ships", [])
        for skin in ship.get("skins", [])
        for voice in skin.get("voices", [])
        if voice.get("recoverySource", {}).get("kind") == "installed-mumu-jp-voice-bank"
    )
    cumulative_verified_banks = sum(item.get("status") in ("matched", "partial") for item in previous_banks.values())
    result = {
        "schemaVersion": 1,
        "source": {"kind": "installed-mumu-jp", "manifest": "hashes-cv.csv", "package": "com.YoStarJP.AzurLane"},
        "requestedUniqueCues": len(cues),
        "verifiedBanks": cumulative_verified_banks,
        "verifiedBanksThisRun": sum(row.get("status") in ("matched", "partial") for row in work_records),
        "recoveredUniqueCues": len(retained_outputs),
        "newlyRecoveredUniqueCues": len(prepared),
        "verifiedExistingOutputs": len(retained_outputs) - len(prepared),
        "updatedCatalogVoiceRecords": cumulative_catalog_recoveries,
        "newlyUpdatedCatalogVoiceRecords": updated_records,
        "bankOperations": [previous_banks[key] for key in sorted(previous_banks)],
        "cueFailures": [{"cue": cue, "reason": reason} for cue, reason in sorted(errors.items())],
        "outputs": retained_outputs,
    }
    EXTRACTION_REPORT.parent.mkdir(parents=True, exist_ok=True)
    EXTRACTION_REPORT.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--adb-path")
    parser.add_argument("--serial")
    parser.add_argument("--vgmstream", required=True)
    args = parser.parse_args()
    result = recover(find_adb(args.adb_path), args.serial, args.vgmstream)
    print(json.dumps({key: result[key] for key in ("requestedUniqueCues", "verifiedBanks", "recoveredUniqueCues", "updatedCatalogVoiceRecords", "cueFailures")}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
