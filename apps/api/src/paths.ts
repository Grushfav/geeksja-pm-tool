import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const srcDir = dirname(fileURLToPath(import.meta.url));

export const repoRoot = resolve(srcDir, "../../..");
export const migrationsFolder = resolve(repoRoot, "packages/db/drizzle");
