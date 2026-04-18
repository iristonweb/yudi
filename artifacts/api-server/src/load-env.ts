import { config } from "dotenv";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const monorepoRootEnv = path.join(here, "../../../.env");
const apiPackageEnv = path.join(here, "../../.env");

if (existsSync(monorepoRootEnv)) {
  config({ path: monorepoRootEnv });
} else if (existsSync(apiPackageEnv)) {
  config({ path: apiPackageEnv });
}
