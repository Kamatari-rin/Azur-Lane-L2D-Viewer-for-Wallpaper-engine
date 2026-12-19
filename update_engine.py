import os
import re
import json
import time
import hashlib
import subprocess

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.join(BASE_DIR, "lib", "nagami-engine")
MANIFEST_PATH = os.path.join(OUT_DIR, "engine_manifest.json")

os.makedirs(OUT_DIR, exist_ok=True)

SITE_URL = "https://azurlane.nagami.moe"
VIEWER_URL = f"{SITE_URL}/live2d-viewer"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0"

def fetch_bytes(url):
    tmp_path = os.path.join(OUT_DIR, ".tmp_download")
    res = subprocess.run([
        "curl.exe", "-s", "-L", "-f",
        "-A", UA,
        "-e", VIEWER_URL,
        "-o", tmp_path, url
    ], capture_output=True, timeout=30)

    if res.returncode == 0 and os.path.exists(tmp_path) and os.path.getsize(tmp_path) > 0:
        with open(tmp_path, "rb") as f:
            data = f.read()
        os.remove(tmp_path)
        if not data.lstrip().startswith(b"<!DOCTYPE"):
            return data
    if os.path.exists(tmp_path):
        os.remove(tmp_path)
    return None

def fetch_html(url):
    tmp_path = os.path.join(OUT_DIR, ".tmp_html")
    subprocess.run([
        "curl.exe", "-s", "-L",
        "-A", UA,
        "-H", "Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "-H", "Accept-Language: en-US,en;q=0.9",
        "-o", tmp_path, url
    ], capture_output=True, timeout=30)
    html = ""
    if os.path.exists(tmp_path):
        with open(tmp_path, "r", encoding="utf-8", errors="ignore") as f:
            html = f.read()
        os.remove(tmp_path)
    return html

def sha256_bytes(data):
    return hashlib.sha256(data).hexdigest()

def discover_entry_nodes():
    """Automatically locates the current Live2D viewer node via HTML -> app.*.js."""
    html = fetch_html(f"{VIEWER_URL}?v={int(time.time())}")
    if not html:
        print("[Error] Could not load HTML from /live2d-viewer.")
        return []

    found = set()
    # 1. Check direct matches in HTML
    for match in re.findall(r'(_app/immutable/(?:nodes/\d+\.[A-Za-z0-9_-]+\.js|chunks/[A-Za-z0-9_-]+\.js))', html):
        found.add(match)

    # 2. Extract app.*.js and start.*.js from HTML and search for the Live2D viewer node
    entry_scripts = re.findall(r'(_app/immutable/(?:entry/)?(?:app|start)\.[A-Za-z0-9_-]+\.js)', html)
    for rel_js in entry_scripts:
        js_data = fetch_bytes(f"{SITE_URL}/{rel_js}")
        if not js_data:
            continue
        js_text = js_data.decode("utf-8", errors="ignore")

        # Find all nodes/XX.Hash.js in the router script and check which file contains "newMainOffset" / "live2d-viewer"
        node_files = re.findall(r'(?:nodes/|\.\./nodes/)(\d+\.[A-Za-z0-9_-]+\.js)', js_text)
        for nf in sorted(set(node_files)):
            node_rel = f"_app/immutable/nodes/{nf}"
            node_data = fetch_bytes(f"{SITE_URL}/{node_rel}")
            if (node_data and b"newMainOffset" in node_data) or (node_data and b"live2d-viewer" in node_data):
                found.add(node_rel)

    if not found:
        print(f"  [Debug] HTML length: {len(html)} chars. Found entry scripts: {entry_scripts}")

    return sorted(found)

def sync_engine():
    print("=== Checking nagami.moe Live2D Engine for updates ===")
    old_manifest = {}
    if os.path.exists(MANIFEST_PATH):
        try:
            with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
                old_manifest = json.load(f)
        except Exception:
            old_manifest = {}

    entry_paths = discover_entry_nodes()
    if not entry_paths:
        print("[Warning] No entry chunks found in HTML – check your internet connection or URL.")
        return

    visited = set()
    new_manifest = {}
    stats = {"new": 0, "updated": 0, "unchanged": 0}

    def process_file(rel_url_path):
        filename = os.path.basename(rel_url_path)
        if filename in visited:
            return
        visited.add(filename)

        full_url = f"{SITE_URL}/{rel_url_path.lstrip('/')}"
        raw_data = fetch_bytes(full_url)
        if not raw_data:
            print(f"  [Missing] {filename}")
            return

        # Rewrite relative import paths (../chunks/XYZ.js -> ./XYZ.js) for 100% offline usage
        text = raw_data.decode("utf-8", errors="ignore")
        patched_text = re.sub(r'from\s*(["\'])\.\./chunks/', r'from\1./', text)
        patched_text = re.sub(r'import\s*(["\'])\.\./chunks/', r'import\1./', patched_text)
        final_bytes = patched_text.encode("utf-8")

        file_hash = sha256_bytes(final_bytes)
        dest_path = os.path.join(OUT_DIR, filename)
        old_hash = old_manifest.get(filename)

        if not os.path.exists(dest_path) or old_hash != file_hash:
            with open(dest_path, "wb") as f:
                f.write(final_bytes)
            if old_hash is None:
                print(f"  [New] {filename}")
                stats["new"] += 1
            else:
                print(f"  [Updated] {filename}")
                stats["updated"] += 1
        else:
            stats["unchanged"] += 1

        new_manifest[filename] = file_hash

        # Recursively fetch all imported sub-chunks
        for imp in re.findall(r'(?:from|import)\s*["\'](?:\.\./chunks/|\./)([A-Za-z0-9_-]+\.js)["\']', text):
            process_file(f"_app/immutable/chunks/{imp}")

    for ep in entry_paths:
        process_file(ep)

    # Clean up obsolete chunks that no longer exist in the new build
    for old_file in list(old_manifest.keys()):
        if old_file not in new_manifest:
            obsolete_path = os.path.join(OUT_DIR, old_file)
            if os.path.exists(obsolete_path):
                os.remove(obsolete_path)
                print(f"  [Removed] Obsolete chunk {old_file}")

    with open(MANIFEST_PATH, "w", encoding="utf-8") as f:
        json.dump(new_manifest, f, indent=2)

    # Identify entry node (54.*.js) from manifest and export as engine-entry.js
    viewer_node = next((f for f in new_manifest if re.match(r"^54\.[A-Za-z0-9_-]+\.js$", f)), None)
    entry_lines = [
        'import * as Live2DCore from "./B2Sngxgx.js";',
        'import * as Live2DTransform from "./DeSwLLh1.js";'
    ]
    if viewer_node:
        entry_lines.append(f'import * as ViewerNode from "./{viewer_node}";')
    else:
        entry_lines.append('const ViewerNode = null;')

    entry_lines.append('window.NagamiEngine = { Live2DCore, Live2DTransform, ViewerNode };')
    entry_lines.append('window.dispatchEvent(new CustomEvent("nagami-engine-ready", { detail: window.NagamiEngine }));')

    with open(os.path.join(OUT_DIR, "engine-entry.js"), "w", encoding="utf-8") as f:
        f.write("\n".join(entry_lines) + "\n")

    # Also build a classic offline bundle without ES modules for Wallpaper Engine (file://)
    core_path = os.path.join(OUT_DIR, "B2Sngxgx.js")
    trans_path = os.path.join(OUT_DIR, "DeSwLLh1.js")
    if os.path.exists(core_path) and os.path.exists(trans_path):
        with open(trans_path, "r", encoding="utf-8", errors="ignore") as f:
            trans_code = f.read()
        with open(core_path, "r", encoding="utf-8", errors="ignore") as f:
            core_code = f.read()

        # Strip import and export statements for classic <script> tag usage
        trans_clean = re.sub(r'^import\s+.*?;', '', trans_code, flags=re.MULTILINE)
        trans_clean = re.sub(r'export\s*\{[^}]+\}\s*;?', '', trans_clean)

        core_clean = re.sub(r'import\s*\{[^}]*\}\s*from\s*["\'][^"\']+["\']\s*;?', '', core_code)
        core_clean = re.sub(r'export\s*\{[^}]+\}\s*;?', '', core_clean)
        core_clean = core_clean.replace("import.meta.url", "window.location.href")

        bundle = (
            "(function(){\n"
            + "const _trans = (function(){\n" + trans_clean + "\nreturn { c: D, r: U };\n})();\n"
            + "const gt = _trans.r;\n"
            + core_clean + "\n"
            + "window.NagamiCore = { Controller: Ee, createTransform: _trans.c, parseAnimator: xe, getClipEventTime: Ce, parseClipEvent: Re };\n"
            + "})();\n"
        )
        with open(os.path.join(OUT_DIR, "nagami-bundle.js"), "w", encoding="utf-8") as f:
            f.write(bundle)
        print("  [Bundle] Created offline bundle lib/nagami-engine/nagami-bundle.js.")

    print(f"\n[Done] New: {stats['new']} | Updated: {stats['updated']} | Unchanged: {stats['unchanged']} (Total: {len(new_manifest)} files)")

if __name__ == "__main__":
    sync_engine()
