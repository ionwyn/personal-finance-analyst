import { createHmac, randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createLock, openLock, readCopy, sealCopy } from "./offline-lock";
import { turnOnOfflineCopies } from "./offline-snapshots";

const owner = { userId: "anna", passkeyDomain: "finance.example.test" };
const label = "dashboard 2026-12-25T12:00:00.000Z";
const page = {
  transactions: [{ name: "Corner Bakery", amount: 41.37 }],
  account: "Everyday Chequing",
};

/** Gives the same secret for the same question, as real passkeys do. */
class FakePasskey {
  private readonly key = randomBytes(32);
  readonly rawId = new Uint8Array(randomBytes(16)).buffer;
  readonly asked: PublicKeyCredentialRequestOptions[] = [];
  constructor(private readonly canLock = true) {}

  get = async ({ publicKey }: CredentialRequestOptions) => {
    this.asked.push(publicKey!);
    const salt = publicKey!.extensions!.prf!.eval!.first as Uint8Array;
    const first = new Uint8Array(createHmac("sha256", this.key).update(salt).digest());
    return {
      rawId: this.rawId,
      getClientExtensionResults: () => ({ prf: this.canLock ? { results: { first } } : {} }),
    };
  };
}

const use = (passkey: { get: unknown }) => vi.stubGlobal("navigator", { credentials: passkey });

/** Everything stored on the device, as the text someone would search it for. */
const readable = (stored: object) =>
  Object.values(stored)
    .map((value) => (typeof value === "string" ? value : Buffer.from(value).toString("latin1")))
    .join("\n");

describe("offline copies", () => {
  beforeEach(() => vi.unstubAllGlobals());

  it("open with the passkey that locked them, and only that one", async () => {
    const passkey = new FakePasskey();
    use(passkey);
    const lock = await createLock(owner);
    const copy = await sealCopy(lock, label, page);
    expect(await readCopy(await openLock(lock), label, copy)).toEqual(page);

    use(new FakePasskey());
    await expect(openLock(lock)).rejects.toThrow("doesn't open these copies");

    expect(passkey.asked).toHaveLength(2);
    for (const request of passkey.asked) {
      expect(request).toMatchObject({
        rpId: owner.passkeyDomain,
        userVerification: "required",
      });
    }
    expect(passkey.asked[1].allowCredentials).toEqual([{ type: "public-key", id: passkey.rawId }]);
  });

  it("hold no readable names or amounts", async () => {
    use(new FakePasskey());
    const lock = await createLock(owner);
    const stored = readable(lock) + readable(await sealCopy(lock, label, page));
    for (const secret of ["Corner Bakery", "41.37", "Everyday Chequing", "transactions"]) {
      expect(stored).not.toContain(secret);
    }
  });

  it("can't be changed or swapped without being noticed", async () => {
    use(new FakePasskey());
    const lock = await createLock(owner);
    const copy = await sealCopy(lock, label, page);
    const key = await openLock(lock);
    await expect(readCopy(key, label.replace("2026", "2027"), copy)).rejects.toThrow();

    const body = new Uint8Array(copy.body.slice(0));
    body[0] ^= 1;
    await expect(readCopy(key, label, { ...copy, body: body.buffer })).rejects.toThrow();
  });

  it("stay off, with nothing stored, when the passkey can't lock them or isn't used", async () => {
    const open = vi.fn();
    vi.stubGlobal("indexedDB", { open });

    use(new FakePasskey(false));
    await expect(turnOnOfflineCopies(owner)).rejects.toThrow("can't lock offline copies");
    use({ get: async () => Promise.reject(new DOMException("", "NotAllowedError")) });
    await expect(turnOnOfflineCopies(owner)).rejects.toThrow("No passkey was used");
    expect(open).not.toHaveBeenCalled();
  });
});
