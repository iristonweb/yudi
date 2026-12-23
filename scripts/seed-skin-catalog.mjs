/**
 * Seed the skin_catalog table from lib/db/seed/skin_catalog.jsonl
 * (full CS2 catalog — 20 778 rows: every skin × wear × ST™/Souvenir).
 *
 * Usage (needs DATABASE_URL in the environment or repo-root .env):
 *   node scripts/seed-skin-catalog.mjs [--dry-run] [--limit N]
 *
 * The JSONL is generated, not committed (18 MB of data does not belong in
 * git). Regenerate it first — byte-identical to the reviewed baseline:
 *   curl -o /tmp/skins.json \
 *     https://raw.githubusercontent.com/ByMykel/CSGO-API/main/public/api/en/skins.json
 *   python3 scripts/gen-cs2-catalog-seed.py /tmp/skins.json \
 *     lib/db/seed/skin_catalog.jsonl
 *
 * The JSONL rows carry: steamItemId, marketHashName, displayName,
 * weaponType, weaponCategory, rarity, quality, isStatTrak, isSouvenir,
 * iconUrl, marketPrice(null — refreshed later via admin catalog sync),
 * description, minFloat, maxFloat, paintIndex.
 *
 * Extra fields (description/minFloat/maxFloat/paintIndex) are NOT in the
 * table yet — this seeder upserts the table columns and ignores the rest,
 * so re-running the generator with richer data never breaks the seed.
 */

import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
// pg lives in the @workspace/db package (not in scripts/), so resolve it from there.
const { Pool } = createRequire(path.resolve(here, "..", "lib", "db", "index.js"))("pg");

// Load DATABASE_URL the same way the api-server does (repo-root .env).
function loadEnv() {
  for (const candidate of [
    path.resolve(here, "..", ".env"),
    path.resolve(here, "..", "artifacts", "api-server", ".env"),
  ]) {
    try {
      const text = readFileSync(candidate, "utf8");
      for (const line of text.split("\n")) {
        const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
        if (m && !process.env[m[1]]) {
          process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
        }
      }
    } catch {
      // missing candidate — skip
    }
  }
}
loadEnv();

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const limitArg = args.indexOf("--limit");
const limit = limitArg >= 0 ? Number(args[limitArg + 1]) : Infinity;

if (!process.env.DATABASE_URL && !dryRun) {
  console.error(
    "DATABASE_URL is not set. Copy the production DATABASE_URL (e.g. from Vercel) into the repo-root .env, then re-run.",
  );
  process.exit(1);
}

const seedPath = path.resolve(here, "..", "lib", "db", "seed", "skin_catalog.jsonl");
const rows = readFileSync(seedPath, "utf8")
  .split("\n")
  .filter(Boolean)
  .map((line) => JSON.parse(line))
  .slice(0, Number.isFinite(limit) ? limit : undefined);

console.log(`loaded ${rows.length} catalog rows from ${path.relative(process.cwd(), seedPath)}`);
if (dryRun) {
  console.log("dry run — sample rows:");
  for (const row of rows.slice(0, 5)) {
    console.log(" ", JSON.stringify(row).slice(0, 160));
  }
  process.exit(0);
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const BATCH = 500;
let inserted = 0;
let updated = 0;

// Upsert in batches via ON CONFLICT (market_hash_name) DO UPDATE — the
// table already has the unique index uq_skin_catalog_market_hash_name.
for (let i = 0; i < rows.length; i += BATCH) {
  const batch = rows.slice(i, i + BATCH).map((r) => ({
    steamItemId: String(r.steamItemId),
    marketHashName: r.marketHashName,
    displayName: r.displayName,
    weaponType: r.weaponType ?? null,
    weaponCategory: r.weaponCategory ?? null,
    rarity: r.rarity ?? null,
    quality: r.quality ?? null,
    isStatTrak: Boolean(r.isStatTrak),
    isSouvenir: Boolean(r.isSouvenir),
    iconUrl: r.iconUrl ?? null,
    marketPrice: r.marketPrice != null ? String(r.marketPrice) : null,
  }));

  const values = batch
    .map(
      (_, idx) =>
        `($${idx * 11 + 1},$${idx * 11 + 2},$${idx * 11 + 3},$${idx * 11 + 4},$${idx * 11 + 5},${
          idx * 11 + 6
        },$${idx * 11 + 7},$${idx * 11 + 8},$${idx * 11 + 9},$${idx * 11 + 10},$${idx * 11 + 11},NOW(),NOW())`,
    )
    .join(",");

  const flat = [];
  for (const r of batch) {
    flat.push(
      r.steamItemId, r.marketHashName, r.displayName, r.weaponType, r.weaponCategory,
      r.rarity, r.quality, r.isStatTrak, r.isSouvenir, r.iconUrl, r.marketPrice,
    );
  }

  const result = await pool.query(
    `INSERT INTO skin_catalog
       (steam_item_id, market_hash_name, display_name, weapon_type, weapon_category,
        rarity, quality, is_stat_trak, is_souvenir, icon_url, market_price, first_seen_at, last_seen_at)
     VALUES ${values}
     ON CONFLICT (market_hash_name) DO UPDATE SET
       steam_item_id = EXCLUDED.steam_item_id,
       display_name = EXCLUDED.display_name,
       weapon_type = EXCLUDED.weapon_type,
       weapon_category = EXCLUDED.weapon_category,
       rarity = EXCLUDED.rarity,
       quality = EXCLUDED.quality,
       is_stat_trak = EXCLUDED.is_stat_trak,
       is_souvenir = EXCLUDED.is_souvenir,
       icon_url = EXCLUDED.icon_url,
       market_price = COALESCE(EXCLUDED.market_price, skin_catalog.market_price),
       last_seen_at = NOW()
     RETURNING (xmax = 0) AS inserted;`,
    flat,
  );
  for (const r of result.rows) {
    if (r.inserted) inserted += 1;
    else updated += 1;
  }
  process.stdout.write(`\r${Math.min(i + BATCH, rows.length)}/${rows.length} rows upserted`);
}
console.log(
  `\nDone: ${inserted} inserted, ${updated} updated. Run "POST /v1/admin/catalog/sync" later to refresh market prices from Steam.`,
);
await pool.end();
