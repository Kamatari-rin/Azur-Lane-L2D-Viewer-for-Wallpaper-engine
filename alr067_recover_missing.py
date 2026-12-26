"""Recover ALR-066 gaps offline from selected MuMu bundles in assets/alr067."""
import argparse
import hashlib
import io
import json
import re
import shutil
import subprocess
import tempfile
import wave
from collections import Counter
from pathlib import Path

from alr065_prepare_jp import OUT, nagami, publish, save, FULL_CATALOG

CACHE = nagami.ASSETS / "alr067"
AUDIO = "assets/static-skins/audio/"


def verified(relative, hashes):
    path = CACHE / relative
    if relative not in hashes or not path.is_file():
        return None
    if hashlib.md5(path.read_bytes()).hexdigest() != hashes[relative]:
        raise ValueError(f"MuMu checksum mismatch: {relative}")
    return path


def install(relative, data):
    dest = nagami.ROOT / relative
    if dest.exists():
        if dest.read_bytes() != data:
            raise ValueError(f"Refusing to replace {relative}")
    else:
        nagami.atomic_write(dest, data)
    return hashlib.sha256(data).hexdigest()


def recover_image(skin, field, hashes, *, bundle_path=None, extract_only=False):
    import UnityPy

    UnityPy.config.FALLBACK_UNITY_VERSION = "2022.3.62f3"
    key = skin["painting"]
    if not re.fullmatch(r"[\w-]+", key):
        raise ValueError(key)
    portrait = field == "dockPortrait"
    role, folder = ("shipyardicon", "ShipYardIcon") if portrait else ("painting", "Paintings")
    base = f"{role}/{key.lower()}"
    if bundle_path is not None:
        if not portrait or hashlib.md5(bundle_path.read_bytes()).hexdigest() != hashes[base]:
            raise ValueError("unexpected portrait bundle")
        bundle = bundle_path
    else:
        bundle = verified(base, hashes)
    if not bundle:
        return
    if not portrait:
        prefab = f"Assets/Prefab/Painting/{key.lower()}.prefab"
        if prefab not in UnityPy.load(str(bundle)).container:
            raise ValueError(prefab)
        base += "_tex"
        bundle = verified(base, hashes)
        if not bundle:
            return
    env = UnityPy.load(str(bundle))
    expected = f"Assets/ArtResource/Atlas/{folder}/{key}.png".lower()
    texture, = [obj.read() for name, obj in env.container.items()
                if name.lower() == expected and obj.type.name == "Texture2D"]
    if texture.m_Name.lower() != key.lower():
        raise ValueError(key)
    image = texture.image
    if portrait:
        if image.size != (216, 288) or image.mode != "RGBA":
            if extract_only:
                raise ValueError(f"unsupported-portrait: {image.width}x{image.height} {image.mode}")
            return
        alpha = image.getchannel("A").histogram()
        if min(alpha[0], alpha[255]) < 216 * 288 // 100:
            if extract_only:
                raise ValueError("insufficient-portrait-alpha-coverage")
            return
    buf = io.BytesIO()
    image.save(buf, "PNG")
    data = buf.getvalue()
    validate = nagami.dock_icon_dimensions if portrait else nagami.valid_image
    if not validate(data):
        raise ValueError(base)
    if extract_only:
        return data
    directory = "dock-icons" if portrait else "images"
    relative = f"assets/static-skins/{directory}/{key}.png"
    if skin[field + "Path"] != relative:
        raise ValueError(relative)
    skin[field + "Sha256"] = install(relative, data)
    skin[field + "Status"] = "mumu"
    skin[field + "Available"] = True
    skin[field + "Width"], skin[field + "Height"] = image.size
    skin[field + "Bundle"] = base


def streams(cli, acb):
    output = subprocess.check_output([cli, "-m", "-I", "-S", "0", acb])
    rows = [json.loads(line) for line in output.splitlines()]
    counts = Counter(row["streamInfo"]["name"] for row in rows)
    return {row["streamInfo"]["name"]: row for row in rows
            if counts[row["streamInfo"]["name"]] == 1}


def check_pcm(path, row):
    with wave.open(str(path)) as wav:
        if (wav.getnchannels(), wav.getframerate(), wav.getnframes(), wav.getsampwidth()) != (
                row["channels"], row["sampleRate"], row["playSamples"], 2):
            raise ValueError(path)
        pcm = wav.readframes(wav.getnframes())
        if len(pcm) != wav.getnframes() * wav.getnchannels() * 2 or not any(pcm):
            raise ValueError(path)


def decode(cue, banks, cli, hashes, work):
    if not isinstance(cue, str) or not re.fullmatch(r"cv-[\w-]+/[\w-]+", cue):
        return None
    bank, name = cue.split("/")
    acb = work / (bank + ".acb")
    if bank not in banks:
        source = verified(f"cue/{bank}.b", hashes)
        if not source:
            return None
        shutil.copyfile(source, acb)
        banks[bank] = streams(cli, acb)
    row = banks[bank].get(name)
    if not row:
        return None
    index = row["streamInfo"]["index"]
    wav = work / f"{bank}-{index}.wav"
    if not wav.exists():
        subprocess.run([cli, "-s", str(index), "-o", wav, acb],
                       stdout=subprocess.DEVNULL, check=True)
        check_pcm(wav, row)
    relative = AUDIO + cue + ".wav"
    return dict(audioPath=relative, sha256=install(relative, wav.read_bytes()),
                audioSource=f"cue/{bank}.b", streamIndex=index, audioCue=cue,
                available=True, status="mumu")


def recover_voices(skin, metadata, resolve):
    if skin["skinId"] == "9704040" and not skin["voices"]:
        skin["voices"] = [dict(key=k, text=v["text"], cue2=v["cue2"], available=False)
                          for k, v in metadata.items() if "cue2" in v and "text" in v]
    for voice in skin["voices"]:
        if voice["available"]:
            continue
        resolve_voice(voice, metadata[voice["key"]], resolve)


def resolve_voice(voice, record, resolve):
    if record.get("cue") != voice.get("cue") or record.get("text") != voice["text"]:
        raise ValueError(voice["key"])
    for field in ("cue", "cue2"):
        if field in record:
            match = resolve(record[field])
            if match:
                voice.update(match, cueField=field)
                voice[field] = record[field]
                break


def run(cli):
    hashes = {}
    for filename in ("hashes.csv", "hashes-cv.csv", "hashes-painting.csv"):
        for line in (CACHE / filename).read_text(encoding="utf-8-sig").splitlines():
            name, size, md5 = line.split(",")[:3]
            hashes[name] = md5
    manifest = json.loads((OUT / "manifest.json").read_bytes())
    summary = manifest["summary"]
    skins = manifest["skins"]
    banks = {}
    with tempfile.TemporaryDirectory(dir=CACHE) as tmp:
        for skin in skins:
            for field in ("image", "dockPortrait"):
                if not skin[field + "Available"]:
                    recover_image(skin, field, hashes)
            if not skin["voices"] or any(not v["available"] for v in skin["voices"]):
                path = OUT / "voices" / (skin["skinId"] + ".json")
                recover_voices(skin, json.loads(path.read_bytes()),
                               lambda cue: decode(cue, banks, cli, hashes, Path(tmp)))
    voices = [v for s in skins for v in s["voices"]]
    for role, field in (("painting", "image"), ("shipyardicon", "dockPortrait"), ("voicelines", "audio")):
        records = voices if field == "audio" else skins
        status = "status" if field == "audio" else field + "Status"
        sources = Counter({r[field + "Path"]: r[status] for r in records if field + "Path" in r}.values())
        summary[role] = dict(ready=sum(sources.values()) - sources["missing"],
                             missing=sources["missing"], sources=sources)
        for r in records:
            if r.get(status) == "mumu":
                original = AUDIO + r["cue"] + ".ogg" if field == "audio" and "cue" in r else r[field + "Path"]
                summary["errors"].pop(original, None)
        print(role, summary[role])
    summary["wavByField"] = dict(Counter({v["audioPath"]: v["cueField"] for v in voices
                                         if v.get("status") == "mumu"}.values()))
    dock = {str(item["shipId"]): item for item in json.loads(FULL_CATALOG.read_bytes())}
    publish(skins, json.loads(nagami.OUTPUT.read_bytes()), dock, manifest["revision"])
    save(OUT / "manifest.json", manifest)
    save(OUT / "report.json", summary)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cli", type=Path, default=Path(r"C:\Projects\vgmstream\vgmstream-cli.exe"))
    run(parser.parse_args().cli)
