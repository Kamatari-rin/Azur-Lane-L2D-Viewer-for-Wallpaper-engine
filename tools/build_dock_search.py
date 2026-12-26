"""Build offline search metadata from existing JP/EN ship exports and the JP skin template."""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from tools.audit_jp_default_skins import DEFAULT_LUA, parse_jp_rows


def build(jp: Path, en: Path, template: Path) -> dict:
    ships = json.loads(jp.read_text(encoding="utf-8-sig"))["ships"]
    names = json.loads(en.read_text(encoding="utf-8-sig"))["ships"]
    rows = {str(ship["groupId"]): {"en": "", "skins": []} for ship in ships}
    for ship in names:
        key = str(ship["groupId"])
        if key in rows and isinstance(ship.get("name"), str):
            rows[key]["en"] = ship["name"].strip()
    for skin in parse_jp_rows(template.read_text(encoding="utf-8-sig")):
        key = str(skin["ship_group"])
        if key in rows:
            rows[key]["skins"].append(str(skin["id"]))
    for row in rows.values():
        row["skins"].sort()
    if not any(row["en"] for row in rows.values()) or not any(row["skins"] for row in rows.values()):
        raise ValueError("Missing EN names or JP skin metadata")
    return rows


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--en", type=Path, required=True)
    parser.add_argument("--jp", type=Path, default=Path("assets/dock-source/ships-JP.json"))
    parser.add_argument("--template", type=Path, default=DEFAULT_LUA)
    parser.add_argument("--output", type=Path, default=Path("src/viewer/dock-search-data.json"))
    args = parser.parse_args()
    rows = build(args.jp, args.en, args.template)
    lines = [f'  "{key}": {json.dumps(rows[key], ensure_ascii=False)}' for key in sorted(rows)]
    args.output.write_text("{\n" + ",\n".join(lines) + "\n}\n", encoding="utf-8", newline="\n")
    print(len(rows), "JP ships,", sum(bool(row["en"]) for row in rows.values()), "EN names,",
          sum(len(row["skins"]) for row in rows.values()), "JP skin IDs")
