import { beforeEach, describe, expect, it, vi } from "vitest";

const { library, copies } = vi.hoisted(() => ({
  library: { signIn: { passkey: vi.fn() }, passkey: { addPasskey: vi.fn() }, signOut: vi.fn() },
  copies: { claimOfflineSnapshots: vi.fn(), clearOfflineSnapshots: vi.fn() },
}));
vi.mock("better-auth/client", () => ({ createAuthClient: () => library }));
vi.mock("@/lib/pwa/offline-snapshots", () => copies);

import { createPasskey, signInWithPasskey, signOut } from "./client";

const assign = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  copies.clearOfflineSnapshots.mockResolvedValue(undefined);
  copies.claimOfflineSnapshots.mockResolvedValue(undefined);
  vi.stubGlobal("window", {
    PublicKeyCredential: class {},
    location: { assign },
    matchMedia: () => ({ matches: false }),
  });
});

describe("offline copies", () => {
  it("are deleted before signing out, even if signing out then fails", async () => {
    library.signOut.mockImplementation(async () => {
      expect(copies.clearOfflineSnapshots).toHaveBeenCalledOnce();
      throw new Error("offline");
    });
    await expect(signOut()).rejects.toThrow("Couldn't sign out");
    expect(assign).not.toHaveBeenCalled();

    library.signOut.mockResolvedValue({ error: null });
    await signOut();
    expect(assign).toHaveBeenCalledWith("/signin");
  });

  it("go to whoever signed in, and are left alone when nobody did", async () => {
    library.signIn.passkey.mockResolvedValue({ error: { status: 400, code: "AUTH_CANCELLED" } });
    await expect(signInWithPasskey()).rejects.toThrow("No passkey was used");
    expect(copies.claimOfflineSnapshots).not.toHaveBeenCalled();

    library.signIn.passkey.mockResolvedValue({ data: { user: { id: "anna" } }, error: null });
    await signInWithPasskey();
    expect(copies.claimOfflineSnapshots).toHaveBeenLastCalledWith("anna");

    library.passkey.addPasskey.mockResolvedValue({ data: { userId: "ben" }, error: null });
    await createPasskey({ signIn: true });
    expect(copies.claimOfflineSnapshots).toHaveBeenLastCalledWith("ben");
  });
});
