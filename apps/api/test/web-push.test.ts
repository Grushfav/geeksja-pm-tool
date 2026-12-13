import { describe, expect, it, vi } from "vitest";
import {
  base64UrlToBytes,
  bytesToBase64Url,
  encryptWebPush,
  generateVapidKeys,
  readVapidConfig,
  sendWebPush,
  webPushSecrets,
  type VapidKeys,
} from "../src/web-push";

const PLAINTEXT = "When I grow up, I want to be a watermelon";

// RFC 8291 appendix A, stored as bytes. These are the published sample values, not credentials.
const UA_PUBLIC = bytes([
  4, 37, 113, 178, 190, 205, 253, 227, 96, 85, 26, 175, 30, 208, 244, 205, 54, 108, 17, 206, 190, 85, 95, 137, 188,
  183, 177, 134, 165, 51, 57, 23, 49, 104, 236, 226, 235, 224, 24, 89, 123, 211, 4, 121, 184, 110, 60, 143, 142, 206,
  213, 119, 202, 89, 24, 126, 146, 70, 153, 13, 182, 130, 0, 139, 14,
]);
const AS_PUBLIC = bytes([
  4, 254, 51, 244, 171, 13, 234, 113, 145, 77, 181, 88, 35, 247, 59, 84, 148, 143, 65, 48, 109, 146, 7, 50, 219, 185,
  165, 154, 83, 40, 100, 130, 32, 14, 89, 122, 123, 123, 194, 96, 186, 28, 34, 121, 152, 88, 9, 146, 233, 57, 115, 0,
  47, 48, 18, 162, 138, 232, 240, 107, 187, 120, 229, 236, 15,
]);
const AS_PRIVATE = bytes([
  201, 245, 143, 137, 129, 62, 159, 142, 135, 46, 113, 244, 42, 166, 78, 23, 87, 201, 37, 77, 204, 98, 183, 45, 220, 1,
  11, 180, 4, 62, 161, 28,
]);
const AUTH = bytes([5, 48, 89, 50, 161, 199, 234, 190, 19, 182, 206, 201, 253, 164, 136, 130]);
const SALT = bytes([12, 107, 250, 173, 173, 103, 149, 136, 3, 9, 45, 69, 70, 118, 243, 151]);
const ECDH = bytes([
  147, 42, 203, 214, 50, 8, 56, 113, 51, 131, 123, 12, 217, 149, 145, 28, 52, 65, 235, 102, 0, 9, 152, 97, 74, 89, 39,
  39, 174, 246, 145, 43,
]);
const IKM = bytes([
  75, 137, 88, 49, 191, 203, 208, 92, 66, 122, 173, 22, 132, 60, 124, 215, 114, 160, 73, 138, 148, 219, 169, 14, 203,
  53, 148, 118, 197, 216, 202, 184,
]);
const CEK = bytes([160, 136, 85, 91, 78, 12, 69, 220, 182, 92, 223, 66, 136, 162, 241, 78]);
const NONCE = bytes([226, 31, 253, 230, 73, 87, 39, 145, 63, 170, 122, 13]);
const HEADER = bytes([
  12, 107, 250, 173, 173, 103, 149, 136, 3, 9, 45, 69, 70, 118, 243, 151, 0, 0, 16, 0, 65, 4, 254, 51, 244, 171, 13,
  234, 113, 145, 77, 181, 88, 35, 247, 59, 84, 148, 143, 65, 48, 109, 146, 7, 50, 219, 185, 165, 154, 83, 40, 100, 130,
  32, 14, 89, 122, 123, 123, 194, 96, 186, 28, 34, 121, 152, 88, 9, 146, 233, 57, 115, 0, 47, 48, 18, 162, 138, 232, 240,
  107, 187, 120, 229, 236, 15,
]);
const CIPHER = bytes([
  242, 151, 222, 91, 66, 155, 186, 113, 83, 211, 164, 174, 12, 170, 9, 31, 212, 37, 243, 180, 181, 65, 74, 221, 138,
  179, 122, 25, 193, 187, 176, 92, 245, 203, 91, 42, 46, 5, 98, 213, 88, 99, 86, 65, 236, 82, 129, 44, 108, 143, 244,
  46, 149, 204, 184, 107, 231, 205,
]);

function bytes(values: number[]) {
  return Uint8Array.from(values);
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

function sameBytes(left: Uint8Array, right: Uint8Array) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function concat(parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

describe("web push", () => {
  it("matches the RFC 8291 encryption vector", async () => {
    const { body, secrets } = await encryptWebPush({
      payload: new TextEncoder().encode(PLAINTEXT),
      userAgentPublicKey: UA_PUBLIC,
      authSecret: AUTH,
      applicationServerPublicKey: AS_PUBLIC,
      applicationServerPrivateKey: AS_PRIVATE,
      salt: SALT,
    });

    expect(sameBytes(secrets.ecdhSecret, ECDH)).toBe(true);
    expect(sameBytes(secrets.ikm, IKM)).toBe(true);
    expect(sameBytes(secrets.cek, CEK)).toBe(true);
    expect(sameBytes(secrets.nonce, NONCE)).toBe(true);
    expect(sameBytes(body, concat([HEADER, CIPHER]))).toBe(true);
    expect(body.length).toBe(144);
  });

  it("decrypts with the user agent key", async () => {
    const userAgent = keyPair(await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]));
    const userAgentPublic = rawBytes(await crypto.subtle.exportKey("raw", userAgent.publicKey));
    const userAgentPrivateJwk = jwkOf(await crypto.subtle.exportKey("jwk", userAgent.privateKey));
    const authSecret = crypto.getRandomValues(new Uint8Array(16));
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const sender = keyPair(await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]));
    const senderPublic = rawBytes(await crypto.subtle.exportKey("raw", sender.publicKey));
    const senderPrivateJwk = jwkOf(await crypto.subtle.exportKey("jwk", sender.privateKey));
    const payload = new TextEncoder().encode("hello from geeksja");
    const { body } = await encryptWebPush({
      payload,
      userAgentPublicKey: userAgentPublic,
      authSecret,
      applicationServerPublicKey: senderPublic,
      applicationServerPrivateKey: base64UrlToBytes(senderPrivateJwk.d ?? ""),
      salt,
    });

    const idLen = body[20] ?? 0;
    const senderFromHeader = body.slice(21, 21 + idLen);
    const ciphertext = body.slice(21 + idLen);
    const secrets = await webPushSecrets({
      privateKey: base64UrlToBytes(userAgentPrivateJwk.d ?? ""),
      ownPublicKey: userAgentPublic,
      remotePublicKey: senderFromHeader,
      receiverPublicKey: userAgentPublic,
      senderPublicKey: senderFromHeader,
      authSecret,
      salt: body.slice(0, 16),
    });
    const key = await crypto.subtle.importKey("raw", secrets.cek, "AES-GCM", false, ["decrypt"]);
    const padded = new Uint8Array(
      await crypto.subtle.decrypt({ name: "AES-GCM", iv: secrets.nonce }, key, ciphertext),
    );
    expect(new TextDecoder().decode(padded.slice(0, -1))).toBe("hello from geeksja");
    expect(padded[padded.length - 1]).toBe(2);
  });

  it("signs a VAPID token the push service can verify", async () => {
    const keys = await generateVapidKeys();
    const vapid: VapidKeys = { ...keys, subject: "mailto:hub@geeksja.com" };
    let authorization = "";
    const status = await sendWebPush(
      {
        endpoint: "https://push.example.test/subscription",
        p256dh: bytesToBase64Url(UA_PUBLIC),
        auth: bytesToBase64Url(AUTH),
        payload: JSON.stringify({ title: "Hi" }),
        vapid,
      },
      async (_url, init) => {
        authorization = new Headers(init?.headers).get("authorization") ?? "";
        return new Response(null, { status: 201 });
      },
    );
    expect(status).toBe(201);
    expect(authorization.startsWith("vapid t=")).toBe(true);
    expect(authorization.endsWith(`, k=${keys.publicKey}`)).toBe(true);
    const token = authorization.slice("vapid t=".length).split(", k=")[0] ?? "";
    const [header, payload, signature] = token.split(".");
    expect(JSON.parse(new TextDecoder().decode(base64UrlToBytes(header ?? "")))).toEqual({ typ: "JWT", alg: "ES256" });
    const claims = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payload ?? ""))) as {
      aud: string;
      sub: string;
      exp: number;
    };
    expect(claims.aud).toBe("https://push.example.test");
    expect(claims.sub).toBe("mailto:hub@geeksja.com");
    expect(claims.exp).toBeGreaterThan(Math.floor(Date.now() / 1000));
    const publicKey = base64UrlToBytes(keys.publicKey);
    const verifying = await crypto.subtle.importKey(
      "jwk",
      {
        kty: "EC",
        crv: "P-256",
        x: bytesToBase64Url(publicKey.slice(1, 33)),
        y: bytesToBase64Url(publicKey.slice(33, 65)),
      },
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    const valid = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      verifying,
      base64UrlToBytes(signature ?? ""),
      new TextEncoder().encode(`${header}.${payload}`),
    );
    expect(valid).toBe(true);
  });

  it("leaves push disabled when any VAPID value is missing", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(readVapidConfig({})).toBeNull();
    expect(readVapidConfig({ VAPID_PUBLIC_KEY: "abc" })).toBeNull();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
