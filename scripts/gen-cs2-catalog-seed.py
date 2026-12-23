#!/usr/bin/env python3
"""Generate the CS2 skin catalog seed from the ByMykel/CSGO-API dataset.

Output: seed JSONL for the skin_catalog table — one line per marketable
skin/wear variant with steamItemId placeholder, market hash name, display
name, weapon type/category, rarity, quality (wear), StatTrak/Souvenir flags,
icon URL, and description kept alongside (catalog API serves it later).

Run:
  python3 scripts/gen-cs2-catalog-seed.py <skins.json> <out.jsonl>

The dataset is refreshed upstream automatically (it tracks the live CS2
item schema), so re-running this script picks up new skins.
"""

import json
import sys
from collections import OrderedDict

WEAR_BY_LABEL = {
    "Factory New": "factory_new",
    "Minimal Wear": "minimal_wear",
    "Field-Tested": "field_tested",
    "Well-Worn": "well_worn",
    "Battle-Scarred": "battle_scarred",
}

CATEGORY_MAP = {
    "Rifles": "Rifle",
    "Sniper Rifles": "Sniper Rifle",
    "Pistols": "Pistol",
    "SMGs": "SMG",
    "Heavy": "Heavy",
    "Knives": "Knife",
    "Gloves": "Gloves",
    "Equipment": "Equipment",
}


def weapon_category_from_hash(market_hash_name: str) -> str | None:
    """Mirror of the server-side helper: category from the weapon prefix."""
    prefix = market_hash_name.split(" |")[0].lower()
    for needle, cat in [
        ("knife", "Knife"),
        ("bayonet", "Knife"),
        ("karambit", "Knife"),
        ("m9", "Knife"),
        ("gloves", "Gloves"),
        ("hand wraps", "Gloves"),
        ("awp", "Sniper Rifle"),
        ("ssg", "Sniper Rifle"),
        ("sg ", "Sniper Rifle"),
        ("scar", "Sniper Rifle"),
        ("ak-47", "Rifle"),
        ("m4", "Rifle"),
        ("famas", "Rifle"),
        ("galil", "Rifle"),
        ("aug", "Rifle"),
        ("mac-10", "SMG"),
        ("mp", "SMG"),
        ("pp-bizon", "SMG"),
        ("p90", "SMG"),
        ("ump", "SMG"),
        ("nova", "Heavy"),
        ("xm", "Heavy"),
        ("mag", "Heavy"),
        ("m249", "Heavy"),
        ("negev", "Heavy"),
        ("glock", "Pistol"),
        ("usp", "Pistol"),
        ("p2000", "Pistol"),
        ("p250", "Pistol"),
        ("five-seven", "Pistol"),
        ("tec-9", "Pistol"),
        ("cz75", "Pistol"),
        ("deagle", "Pistol"),
        ("dual", "Pistol"),
        ("r8", "Pistol"),
    ]:
        if prefix.startswith(needle) or f"★ {needle}" in market_hash_name.lower():
            return cat
    return "Other"


def main() -> None:
    if len(sys.argv) != 3:
        print(__doc__)
        raise SystemExit(2)
    src, out = sys.argv[1], sys.argv[2]
    data = json.load(open(src, encoding="utf-8"))
    seen = set()
    rows = []
    for skin in data:
        base_name = skin["name"].strip()
        if not base_name:
            continue
        weapon_name = skin["weapon"]["name"]
        category_name = skin["category"]["name"]
        weapon_category = CATEGORY_MAP.get(category_name) or (
            weapon_category_from_hash(base_name) if category_name != "Gloves" else "Gloves"
        )
        if weapon_category == "Other":
            weapon_category = None
        rarity = skin.get("rarity", {}).get("name")
        stattrak = bool(skin.get("stattrak"))
        souvenir = bool(skin.get("souvenir"))
        image = skin.get("image")
        desc = skin.get("description")
        min_float = skin.get("min_float")
        max_float = skin.get("max_float")
        paint_index = skin.get("paint_index")

        def emit(hash_name: str, quality: str | None) -> None:
            if hash_name in seen:
                return
            seen.add(hash_name)
            rows.append(
                OrderedDict(
                    steamItemId=str(skin["weapon"]["weapon_id"]),
                    marketHashName=hash_name,
                    displayName=base_name,
                    weaponType=weapon_name,
                    weaponCategory=weapon_category,
                    rarity=rarity,
                    quality=quality,
                    isStatTrak="StatTrak™" in hash_name,
                    isSouvenir="Souvenir " in hash_name,
                    iconUrl=image,
                    marketPrice=None,
                    description=desc,
                    minFloat=min_float,
                    maxFloat=max_float,
                    paintIndex=paint_index,
                )
            )

        # Steam market hash names: knives/gloves get «★», StatTrak™ prefix for
        # stattrak-enabled skins, Souvenir prefix for souvenir-enabled skins.
        star = "★ " if category_name in ("Knives", "Gloves") and not base_name.startswith("★") else ""
        stattrak_prefix = "StatTrak™ " if stattrak else ""
        souvenir_prefix = "Souvenir " if souvenir else ""

        wears = skin.get("wears") or []
        if wears:
            for wear in wears:
                label = wear["name"]
                code = WEAR_BY_LABEL.get(label)
                if not code:
                    continue
                # Plain variant exists for every skin.
                emit(f"{star}{base_name} ({label})", code)
                # StatTrak™ variant only when the skin supports it.
                if stattrak:
                    emit(f"{star}{stattrak_prefix}{base_name} ({label})", code)
                # Souvenir variant only when the skin supports it.
                if souvenir:
                    emit(f"{star}{souvenir_prefix}{base_name} ({label})", code)
        else:
            emit(f"{star}{base_name}", None)
            if stattrak:
                emit(f"{star}{stattrak_prefix}{base_name}", None)

    with open(out, "w", encoding="utf-8") as f:
        for row in rows:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")
    print(f"written {len(rows)} catalog rows -> {out}")
    knives = sum(1 for r in rows if r["weaponCategory"] == "Knife")
    gloves = sum(1 for r in rows if r["weaponCategory"] == "Gloves")
    st = sum(1 for r in rows if r["isStatTrak"])
    sv = sum(1 for r in rows if r["isSouvenir"])
    print(f"knives={knives} gloves={gloves} stattrak={st} souvenir={sv}")


if __name__ == "__main__":
    main()
