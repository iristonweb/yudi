/**
 * Fails the build if compiled ESM still uses a directory import `./schema`
 * (Node ERR_UNSUPPORTED_DIR_IMPORT on Vercel). Valid: `./schema/index.js`.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(__dirname, "../dist");

/** `from "./schema"` or `from './schema'` — closing quote immediately after `schema`. */
const forbiddenDirectoryImport = /from\s+["']\.\/schema["']/g;

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, files);
    else if (name.endsWith(".js")) files.push(p);
  }
  return files;
}

function main() {
  let files;
  try {
    files = walk(distDir);
  } catch (e) {
    console.error("verify-esm-dist: dist/ missing; run tsc -b first", e);
    process.exit(1);
  }

  let failed = false;
  for (const file of files) {
    const src = readFileSync(file, "utf8");
    forbiddenDirectoryImport.lastIndex = 0;
    if (forbiddenDirectoryImport.test(src)) {
      console.error(
        `verify-esm-dist: forbidden ./schema directory import in ${path.relative(distDir, file)}`,
      );
      failed = true;
    }
  }

  if (failed) {
    process.exit(1);
  }
  console.log("verify-esm-dist: ok");
}

main();
