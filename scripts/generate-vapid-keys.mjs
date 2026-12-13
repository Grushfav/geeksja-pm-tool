import { generateKeyPairSync } from "node:crypto";

function pad(value) {
  const bytes = Buffer.from(value, "base64url");
  if (bytes.length >= 32) return bytes.subarray(bytes.length - 32);
  return Buffer.concat([Buffer.alloc(32 - bytes.length), bytes]);
}

const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const pub = publicKey.export({ format: "jwk" });
const priv = privateKey.export({ format: "jwk" });
const point = Buffer.concat([Buffer.from([4]), pad(pub.x), pad(pub.y)]);

console.log("# Web Push VAPID keys. Paste them into Worker secrets or a gitignored env file.");
console.log("# Do not commit the values.");
console.log(`VAPID_PUBLIC_KEY=${point.toString("base64url")}`);
console.log(`VAPID_PRIVATE_KEY=${pad(priv.d).toString("base64url")}`);
console.log("VAPID_SUBJECT=mailto:you@example.com");
