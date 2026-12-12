export type StoredObject = {
  body: ReadableStream;
  httpMetadata?: { contentType?: string };
  arrayBuffer: () => Promise<ArrayBuffer>;
};

export type ObjectStore = {
  put: (
    key: string,
    value: Uint8Array | ArrayBuffer | string,
    options?: { httpMetadata?: { contentType?: string } },
  ) => Promise<unknown>;
  get: (key: string) => Promise<StoredObject | null>;
  delete: (key: string) => Promise<unknown>;
};

export function createMemoryBucket(): ObjectStore {
  const objects = new Map<string, { body: Uint8Array; contentType?: string }>();
  return {
    async put(key, value, options) {
      const bytes =
        typeof value === "string"
          ? new TextEncoder().encode(value)
          : value instanceof Uint8Array
            ? value
            : new Uint8Array(value);
      objects.set(key, { body: bytes, contentType: options?.httpMetadata?.contentType });
    },
    async get(key) {
      const object = objects.get(key);
      if (!object) return null;
      const copy = object.body.slice();
      return {
        body: new Blob([copy]).stream(),
        httpMetadata: { contentType: object.contentType },
        arrayBuffer: async () =>
          copy.buffer.slice(copy.byteOffset, copy.byteOffset + copy.byteLength) as ArrayBuffer,
      };
    },
    async delete(key) {
      objects.delete(key);
    },
  };
}
