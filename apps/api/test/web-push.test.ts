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
const UA_PUBLIC = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
const AS_PUBLIC = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
const AS_PRIVATE = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw";
const AUTH = "BTBZMqHH6r4Tts7J_aSIgg";
const SALT = "DGv6ra1nlYgDCS1FRnbzlw";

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
    const userAgentPublicKey = base64UrlToBytes(UA_PUBLIC);
    const applicationServerPublicKey = base64UrlToBytes(AS_PUBLIC);
    const authSecret = base64UrlToBytes(AUTH);
    const salt = base64UrlToBytes(SALT);
    const { body, secrets } = await encryptWebPush({
      payload: new TextEncoder().encode(PLAINTEXT),
      userAgentPublicKey,
      authSecret,
      applicationServerPublicKey,
      applicationServerPrivateKey: base64UrlToBytes(AS_PRIVATE),
      salt,
    });

    expect(bytesToBase64Url(secrets.ecdhSecret)).toBe("kyrL1jIIOHEzg3sM2ZWRHDRB62YACZhhSlknJ672kSs");
    expect(bytesToBase64Url(secrets.ikm)).toBe("S4lYMb_L0FxCeq0WhDx813KgSYqU26kOyzWUdsXYyrg");
    expect(bytesToBase64Url(secrets.cek)).toBe("oIhVW04MRdy2XN9CiKLxTg");
    expect(bytesToBase64Url(secrets.nonce)).toBe("4h_95klXJ5E_qnoN");

    const header = base64UrlToBytes(
      "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
    );
    const cipher = base64UrlToBytes(
      "8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ",
    );
    expect(bytesToBase64Url(body)).toBe(bytesToBase64Url(concat([header, cipher])));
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
        p256dh: UA_PUBLIC,
        auth: AUTH,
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
