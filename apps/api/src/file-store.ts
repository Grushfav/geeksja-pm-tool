import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, normalize, sep } from "node:path";
import type { ObjectStore } from "./storage";

export function createFileBucket(root: string): ObjectStore {
  const base = normalize(root);
  function resolveKey(key: string) {
    if (key.includes("..") || key.startsWith("/") || key.includes("\\")) {
      throw new Error("Invalid object key");
    }
    const path = normalize(join(base, key));
    if (path !== base && !path.startsWith(base + sep)) throw new Error("Invalid object key");
    return path;
  }

  return {
    async put(key, value, options) {
      const path = resolveKey(key);
      await mkdir(dirname(path), { recursive: true });
      const bytes =
        typeof value === "string"
          ? new TextEncoder().encode(value)
          : value instanceof Uint8Array
            ? value
            : new Uint8Array(value);
      await writeFile(path, bytes);
      await writeFile(`${path}.meta`, options?.httpMetadata?.contentType ?? "application/octet-stream");
    },
    async get(key) {
      const path = resolveKey(key);
      try {
        const bytes = await readFile(path);
        const contentType = await readFile(`${path}.meta`, "utf8").catch(() => "application/octet-stream");
        const copy = new Uint8Array(bytes);
        return {
          body: new Blob([copy]).stream(),
          httpMetadata: { contentType },
          arrayBuffer: async () =>
            copy.buffer.slice(copy.byteOffset, copy.byteOffset + copy.byteLength) as ArrayBuffer,
        };
      } catch (error) {
        if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
        throw error;
      }
    },
    async delete(key) {
      const path = resolveKey(key);
      await rm(path, { force: true });
      await rm(`${path}.meta`, { force: true });
    },
  };
}
