import { beforeEach, describe, expect, it, vi } from "vitest";

const { library, copies, notifications } = vi.hoisted(() => ({
  library: { signIn: { passkey: vi.fn() }, passkey: { addPasskey: vi.fn() }, signOut: vi.fn() },
  copies: { claimOfflineSnapshots: vi.fn(), clearOfflineSnapshots: vi.fn() },
  notifications: { claimNotifications: vi.fn(), turnOffNotifications: vi.fn() },
}));
vi.mock("better-auth/client", () => ({ createAuthClient: () => library }));
vi.mock("@/lib/pwa/offline-snapshots", () => copies);
vi.mock("@/lib/notifications/browser", () => notifications);

import { createPasskey, signInWithPasskey, signOut } from "./client";

const replace = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  copies.clearOfflineSnapshots.mockResolvedValue(undefined);
  copies.claimOfflineSnapshots.mockResolvedValue(undefined);
  notifications.turnOffNotifications.mockResolvedValue(undefined);
  vi.stubGlobal("window", {
    PublicKeyCredential: class {},
    location: { replace },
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
    expect(replace).not.toHaveBeenCalled();

    library.signOut.mockResolvedValue({ error: null });
    await signOut();
    expect(replace).toHaveBeenCalledWith("/signin");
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

describe("notifications", () => {
  it("are turned off while still signed in, and never stand in the way of signing out", async () => {
    notifications.turnOffNotifications.mockRejectedValue(new Error("offline"));
    library.signOut.mockImplementation(async () => {
      expect(notifications.turnOffNotifications).toHaveBeenCalledOnce();
      return { error: null };
    });
    await signOut();
    expect(replace).toHaveBeenCalledWith("/signin");
  });

  it("stop here when someone else signs in, whatever happens to the offline copies", async () => {
    copies.claimOfflineSnapshots.mockRejectedValue(new Error("no storage"));
    library.signIn.passkey.mockResolvedValue({ data: { user: { id: "anna" } }, error: null });
    await signInWithPasskey();
    expect(notifications.claimNotifications).toHaveBeenCalledWith("anna");
  });
});
