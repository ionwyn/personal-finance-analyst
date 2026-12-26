// ─── Who may do what ────────────────────────────────────────────────────────
// Pure, so the server and the team page read the same rules. Roles only open
// things under /admin. None of them opens another person's workspace.

export const ACCESS_ROLES = ["MEMBER", "ANALYST", "ADMIN", "OWNER"] as const;
export type AccessRole = (typeof ACCESS_ROLES)[number];

/** How long a removed person's data is kept, in case they're added back. */
export const KEEP_DAYS = 30;

export type Permission =
  | "admin:open"
  | "analytics:read"
  | "experiments:manage"
  | "team:manage"
  | "privacy:erase";

const ANALYST: readonly Permission[] = ["admin:open", "analytics:read"];
const ADMIN: readonly Permission[] = [...ANALYST, "experiments:manage", "team:manage"];

const PERMISSIONS: Record<AccessRole, readonly Permission[]> = {
  MEMBER: [],
  ANALYST,
  ADMIN,
  OWNER: [...ADMIN, "privacy:erase"],
};

export function can(role: AccessRole | null | undefined, permission: Permission): boolean {
  return role ? PERMISSIONS[role].includes(permission) : false;
}

const ASSIGNABLE: Record<AccessRole, readonly AccessRole[]> = {
  MEMBER: [],
  ANALYST: [],
  // Not ADMIN: otherwise one admin could add any number of others.
  ADMIN: ["MEMBER", "ANALYST"],
  OWNER: ACCESS_ROLES,
};

/** The roles this person may hand out, change or take away. */
export function assignableRoles(role: AccessRole): readonly AccessRole[] {
  return ASSIGNABLE[role];
}

/**
 * Whoever holds a setup link can open the account it's for, so an admin may not make one
 * for the people who share the owner's workspace.
 */
export function mayInvite(
  actor: AccessRole,
  person: { role: AccessRole; sharesWorkspace: boolean }
): boolean {
  if (person.sharesWorkspace && actor !== "OWNER") return false;
  return assignableRoles(actor).includes(person.role);
}

export const ROLE_INFO: Record<AccessRole, { label: string; summary: string }> = {
  MEMBER: { label: "Member", summary: "Uses the app, and can't open Admin." },
  ANALYST: {
    label: "Analyst",
    summary: "Can open Admin and see how the app is used. Small groups are hidden.",
  },
  ADMIN: {
    label: "Admin",
    summary: "Can open Admin, run experiments, and add or remove members and analysts.",
  },
  OWNER: { label: "Owner", summary: "Can do everything, including adding admins." },
};
