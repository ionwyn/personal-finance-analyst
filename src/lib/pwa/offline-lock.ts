/**
 * Locks offline copies with a passkey, using the browser's own Web Crypto.
 *
 * The passkey gives this device a secret (the WebAuthn "prf" extension), the same one
 * each time. The secret locks a private key. Saving a copy needs only the public key, so
 * it asks for nothing; reading one needs the private key, so it needs the passkey.
 */

const PRIVATE_KEY = { name: "RSA-OAEP", hash: "SHA-256" } as const;
const text = new TextEncoder();

type Bytes = Uint8Array<ArrayBuffer>;

/** Safe to keep on the device: nothing here opens a copy without the passkey. */
export type OfflineLock = {
  /** Whose copies these are. */
  userId: string;
  passkeyDomain: string;
  credentialId: ArrayBuffer;
  salt: Bytes;
  publicKey: ArrayBuffer;
  lockedPrivateKey: ArrayBuffer;
  iv: Bytes;
};

export type SealedCopy = { iv: Bytes; lockedKey: ArrayBuffer; body: ArrayBuffer };

const random = (length: number): Bytes => crypto.getRandomValues(new Uint8Array(length));

/** False when the browser says it can't. If it doesn't say, trying it with the passkey decides. */
export async function canLockOfflineCopies(): Promise<boolean> {
  if (typeof PublicKeyCredential === "undefined" || typeof indexedDB === "undefined") return false;
  const able = await PublicKeyCredential.getClientCapabilities?.().catch(() => undefined);
  return able?.["extension:prf"] !== false;
}

/** Asks for a passkey. Call it straight from a click: Safari refuses the prompt otherwise. */
async function askForSecret({
  passkeyDomain,
  salt,
  credentialId,
}: Pick<OfflineLock, "passkeyDomain" | "salt"> & { credentialId?: ArrayBuffer }) {
  const credential = (await navigator.credentials
    .get({
      publicKey: {
        // Nobody checks the answer, so this only has to be there. The secret is what counts.
        challenge: random(32),
        rpId: passkeyDomain,
        userVerification: "required",
        allowCredentials: credentialId ? [{ type: "public-key", id: credentialId }] : [],
        extensions: { prf: { eval: { first: salt } } },
      },
    })
    .catch(() => null)) as PublicKeyCredential | null;
  if (!credential) throw new Error("No passkey was used. Try again.");

  const secret = credential.getClientExtensionResults().prf?.results?.first;
  if (!secret) {
    throw new Error(
      "This passkey can't lock offline copies on this device. Try another passkey, or update the device."
    );
  }
  const material = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: text.encode("offline copies") },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["wrapKey", "unwrapKey"]
  );
  return { key, credentialId: credential.rawId };
}

/** Asks for a passkey and makes a new lock that only that passkey opens. */
export async function createLock(
  owner: Pick<OfflineLock, "userId" | "passkeyDomain">
): Promise<OfflineLock> {
  const salt = random(32);
  const { key, credentialId } = await askForSecret({ ...owner, salt });
  const pair = await crypto.subtle.generateKey(
    { ...PRIVATE_KEY, modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) },
    true,
    ["wrapKey", "unwrapKey"]
  );
  const iv = random(12);
  return {
    ...owner,
    credentialId,
    salt,
    iv,
    publicKey: await crypto.subtle.exportKey("spki", pair.publicKey),
    lockedPrivateKey: await crypto.subtle.wrapKey("pkcs8", pair.privateKey, key, {
      name: "AES-GCM",
      iv,
    }),
  };
}

/** Asks for the same passkey again and returns the key that reads the copies. */
export async function openLock(lock: OfflineLock): Promise<CryptoKey> {
  const { key } = await askForSecret(lock);
  return crypto.subtle
    .unwrapKey(
      "pkcs8",
      lock.lockedPrivateKey,
      key,
      { name: "AES-GCM", iv: lock.iv },
      PRIVATE_KEY,
      false,
      ["unwrapKey"]
    )
    .catch(() => {
      throw new Error("That passkey doesn't open these copies.");
    });
}

/** `label` is stored beside the copy, unlocked. Changing it makes the copy unreadable. */
export async function sealCopy(
  lock: OfflineLock,
  label: string,
  data: unknown
): Promise<SealedCopy> {
  const [publicKey, key] = await Promise.all([
    crypto.subtle.importKey("spki", lock.publicKey, PRIVATE_KEY, false, ["wrapKey"]),
    crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]),
  ]);
  const iv = random(12);
  const [body, lockedKey] = await Promise.all([
    crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: text.encode(label) },
      key,
      text.encode(JSON.stringify(data))
    ),
    crypto.subtle.wrapKey("raw", key, publicKey, PRIVATE_KEY),
  ]);
  return { iv, lockedKey, body };
}

export async function readCopy(
  privateKey: CryptoKey,
  label: string,
  { iv, lockedKey, body }: SealedCopy
): Promise<unknown> {
  const key = await crypto.subtle.unwrapKey(
    "raw",
    lockedKey,
    privateKey,
    PRIVATE_KEY,
    "AES-GCM",
    false,
    ["decrypt"]
  );
  const data = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv, additionalData: text.encode(label) },
    key,
    body
  );
  return JSON.parse(new TextDecoder().decode(data));
}
