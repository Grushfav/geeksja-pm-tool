export type VapidKeys = {
  publicKey: string;
  privateKey: string;
  subject: string;
};

export type PushRequest = {
  endpoint: string;
  p256dh: string;
  auth: string;
  payload: string;
  vapid: VapidKeys;
  ttl?: number;
};

export type WebPushSecrets = {
  ecdhSecret: Uint8Array;
  ikm: Uint8Array;
  cek: Uint8Array;
  nonce: Uint8Array;
};

const RECORD_SIZE = 4096;

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export function base64UrlToBytes(value: string): Uint8Array {
  const cleaned = value.trim().replaceAll("-", "+").replaceAll("_", "/");
  const pad = cleaned.length % 4 === 0 ? "" : "=".repeat(4 - (cleaned.length % 4));
  const binary = atob(cleaned + pad);
  const out = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) out[index] = binary.charCodeAt(index);
  return out;
}

function raw(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function fixedLength(bytes: Uint8Array, length: number): Uint8Array {
  if (bytes.length === length) return bytes;
  if (bytes.length > length) return bytes.slice(bytes.length - length);
  const out = new Uint8Array(length);
  out.set(bytes, length - bytes.length);
  return out;
}

export function isMailtoOrHttps(subject: string): boolean {
  try {
    const url = new URL(subject);
    return url.protocol === "mailto:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function isValidVapid(publicKey: string, privateKey: string, subject: string): boolean {
  if (!isMailtoOrHttps(subject)) return false;
  try {
    const pub = base64UrlToBytes(publicKey);
    const priv = base64UrlToBytes(privateKey);
    return pub.length === 65 && pub[0] === 4 && priv.length > 0 && priv.length <= 32;
  } catch {
    return false;
  }
}

export function readVapidConfig(env: {
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
}): VapidKeys | null {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim() ?? "";
  const privateKey = env.VAPID_PRIVATE_KEY?.trim() ?? "";
  const subject = env.VAPID_SUBJECT?.trim() ?? "";
  if (!publicKey && !privateKey && !subject) return null;
  if (!publicKey || !privateKey || !subject || !isValidVapid(publicKey, privateKey, subject)) {
    console.warn(
      JSON.stringify({
        event: "push_disabled",
        message: "Set VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and VAPID_SUBJECT together. Push is disabled.",
      }),
    );
    return null;
  }
  return { publicKey, privateKey, subject };
}

export function usableVapid(value: VapidKeys | null | undefined): VapidKeys | null {
  if (!value) return null;
  return isValidVapid(value.publicKey, value.privateKey, value.subject) ? value : null;
}

function keyPair(value: CryptoKey | CryptoKeyPair): CryptoKeyPair {
  if ("publicKey" in value && "privateKey" in value) return value;
  throw new Error("Expected a key pair.");
}

function jwkOf(value: ArrayBuffer | JsonWebKey): JsonWebKey {
  if (value instanceof ArrayBuffer) throw new Error("Expected a JWK.");
  return value;
}

function rawBytes(value: ArrayBuffer | JsonWebKey): Uint8Array {
  if (!(value instanceof ArrayBuffer)) throw new Error("Expected raw key bytes.");
  return new Uint8Array(value);
}

export async function generateVapidKeys(): Promise<{ publicKey: string; privateKey: string }> {
  const pair = keyPair(await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]));
  const publicJwk = jwkOf(await crypto.subtle.exportKey("jwk", pair.publicKey));
  const privateJwk = jwkOf(await crypto.subtle.exportKey("jwk", pair.privateKey));
  if (!publicJwk.x || !publicJwk.y || !privateJwk.d) throw new Error("Could not export a VAPID key pair.");
  const x = fixedLength(base64UrlToBytes(publicJwk.x), 32);
  const y = fixedLength(base64UrlToBytes(publicJwk.y), 32);
  const point = new Uint8Array(65);
  point[0] = 4;
  point.set(x, 1);
  point.set(y, 33);
  return {
    publicKey: bytesToBase64Url(point),
    privateKey: bytesToBase64Url(fixedLength(base64UrlToBytes(privateJwk.d), 32)),
  };
}

async function importEcdhPrivate(privateKey: Uint8Array, publicKey: Uint8Array): Promise<CryptoKey> {
  const scalar = fixedLength(privateKey, 32);
  if (publicKey.length !== 65 || publicKey[0] !== 4) throw new Error("Invalid P-256 public key.");
  return crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      x: bytesToBase64Url(publicKey.slice(1, 33)),
      y: bytesToBase64Url(publicKey.slice(33, 65)),
      d: bytesToBase64Url(scalar),
    },
    { name: "ECDH", namedCurve: "P-256" },
    false,
    ["deriveBits"],
  );
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", raw(ikm), "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: raw(salt), info: raw(info) },
    key,
    bytes * 8,
  );
  return new Uint8Array(bits);
}

export async function webPushSecrets(input: {
  privateKey: Uint8Array;
  ownPublicKey: Uint8Array;
  remotePublicKey: Uint8Array;
  receiverPublicKey: Uint8Array;
  senderPublicKey: Uint8Array;
  authSecret: Uint8Array;
  salt: Uint8Array;
}): Promise<WebPushSecrets> {
  const local = await importEcdhPrivate(input.privateKey, input.ownPublicKey);
  const remote = await crypto.subtle.importKey(
    "raw",
    raw(input.remotePublicKey),
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  // workers-types names this field `$public`. workerd strips the `$`, so the runtime reads `public`.
  const ecdh = { name: "ECDH", public: remote };
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits(ecdh, local, 256));
  const ikm = await hkdf(
    input.authSecret,
    ecdhSecret,
    concat([new TextEncoder().encode("WebPush: info\0"), input.receiverPublicKey, input.senderPublicKey]),
    32,
  );
  const cek = await hkdf(input.salt, ikm, new TextEncoder().encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(input.salt, ikm, new TextEncoder().encode("Content-Encoding: nonce\0"), 12);
  return { ecdhSecret, ikm, cek, nonce };
}

function contentHeader(salt: Uint8Array, senderPublicKey: Uint8Array): Uint8Array {
  const header = new Uint8Array(21 + senderPublicKey.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, RECORD_SIZE, false);
  header[20] = senderPublicKey.length;
  header.set(senderPublicKey, 21);
  return header;
}

export async function encryptWebPush(input: {
  payload: Uint8Array;
  userAgentPublicKey: Uint8Array;
  authSecret: Uint8Array;
  applicationServerPublicKey: Uint8Array;
  applicationServerPrivateKey: Uint8Array;
  salt: Uint8Array;
}): Promise<{ body: Uint8Array; secrets: WebPushSecrets }> {
  const secrets = await webPushSecrets({
    privateKey: input.applicationServerPrivateKey,
    ownPublicKey: input.applicationServerPublicKey,
    remotePublicKey: input.userAgentPublicKey,
    receiverPublicKey: input.userAgentPublicKey,
    senderPublicKey: input.applicationServerPublicKey,
    authSecret: input.authSecret,
    salt: input.salt,
  });
  const padded = concat([input.payload, new Uint8Array([2])]);
  const key = await crypto.subtle.importKey("raw", raw(secrets.cek), "AES-GCM", false, ["encrypt"]);
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: raw(secrets.nonce) }, key, raw(padded)),
  );
  return {
    body: concat([contentHeader(input.salt, input.applicationServerPublicKey), cipher]),
    secrets,
  };
}

function decodeSubscriptionKey(value: string, label: string, length: number, exact: boolean): Uint8Array {
  let bytes: Uint8Array;
  try {
    bytes = base64UrlToBytes(value);
  } catch {
    throw new Error(`Invalid ${label}.`);
  }
  if (exact ? bytes.length !== length : bytes.length < length) {
    throw new Error(`Invalid ${label}.`);
  }
  return bytes;
}

async function vapidJwt(audience: string, vapid: VapidKeys, expiresAt: number): Promise<string> {
  const publicKey = base64UrlToBytes(vapid.publicKey);
  const privateKey = fixedLength(base64UrlToBytes(vapid.privateKey), 32);
  const signingKey = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      x: bytesToBase64Url(publicKey.slice(1, 33)),
      y: bytesToBase64Url(publicKey.slice(33, 65)),
      d: bytesToBase64Url(privateKey),
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const header = bytesToBase64Url(new TextEncoder().encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payload = bytesToBase64Url(
    new TextEncoder().encode(JSON.stringify({ aud: audience, exp: expiresAt, sub: vapid.subject })),
  );
  const unsigned = `${header}.${payload}`;
  const signature = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, signingKey, new TextEncoder().encode(unsigned)),
  );
  return `${unsigned}.${bytesToBase64Url(signature)}`;
}

export async function sendWebPush(input: PushRequest, fetchImpl: typeof fetch = fetch): Promise<number> {
  const endpoint = new URL(input.endpoint);
  if (endpoint.protocol !== "https:" && endpoint.hostname !== "localhost" && endpoint.hostname !== "127.0.0.1") {
    throw new Error("Push endpoint must be https.");
  }
  if (!isValidVapid(input.vapid.publicKey, input.vapid.privateKey, input.vapid.subject)) {
    throw new Error("VAPID keys are not configured.");
  }
  const userAgentPublicKey = decodeSubscriptionKey(input.p256dh, "p256dh key", 65, true);
  if (userAgentPublicKey[0] !== 4) throw new Error("Invalid p256dh key.");
  const authSecret = decodeSubscriptionKey(input.auth, "auth secret", 16, false);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const ephemeral = keyPair(await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]));
  const ephemeralPublic = rawBytes(await crypto.subtle.exportKey("raw", ephemeral.publicKey));
  const ephemeralPrivateJwk = jwkOf(await crypto.subtle.exportKey("jwk", ephemeral.privateKey));
  if (!ephemeralPrivateJwk.d) throw new Error("Could not export the push encryption key.");
  const { body } = await encryptWebPush({
    payload: new TextEncoder().encode(input.payload),
    userAgentPublicKey,
    authSecret,
    applicationServerPublicKey: ephemeralPublic,
    applicationServerPrivateKey: fixedLength(base64UrlToBytes(ephemeralPrivateJwk.d), 32),
    salt,
  });
  const jwt = await vapidJwt(endpoint.origin, input.vapid, Math.floor(Date.now() / 1000) + 12 * 60 * 60);
  const response = await fetchImpl(input.endpoint, {
    method: "POST",
    headers: {
      TTL: String(input.ttl ?? 60 * 60 * 24),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      Authorization: `vapid t=${jwt}, k=${input.vapid.publicKey}`,
    },
    body: raw(body),
    signal: AbortSignal.timeout(10_000),
  });
  return response.status;
}
