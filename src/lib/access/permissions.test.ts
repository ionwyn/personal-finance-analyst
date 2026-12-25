import { describe, expect, it } from "vitest";

import { navEntriesFor } from "@/components/layout/nav-items";
import { ACCESS_ROLES, assignableRoles, can } from "@/lib/access/permissions";

describe("roles", () => {
  it("open only what they should", () => {
    expect(ACCESS_ROLES.filter((role) => can(role, "admin:open"))).toEqual([
      "ANALYST",
      "ADMIN",
      "OWNER",
    ]);
    expect(ACCESS_ROLES.filter((role) => can(role, "team:manage"))).toEqual(["ADMIN", "OWNER"]);
    expect(ACCESS_ROLES.filter((role) => can(role, "privacy:erase"))).toEqual(["OWNER"]);
    expect(can(null, "admin:open")).toBe(false);
    expect(can(undefined, "admin:open")).toBe(false);
  });

  it("can't hand out a role as high as their own, except the owner", () => {
    expect(assignableRoles("ADMIN")).toEqual(["MEMBER", "ANALYST"]);
    expect(assignableRoles("ANALYST")).toEqual([]);
    expect(assignableRoles("MEMBER")).toEqual([]);
    expect(assignableRoles("OWNER")).toContain("ADMIN");
  });

  it("decide whether the menu shows Admin", () => {
    const has = (audience: Parameters<typeof navEntriesFor>[0]) =>
      navEntriesFor(audience).some((entry) => entry.key === "admin");
    expect(has({ mode: "private", isStaff: true })).toBe(true);
    expect(has({ mode: "private" })).toBe(false);
    expect(has({ mode: "demo", isStaff: true })).toBe(false);
  });
});
