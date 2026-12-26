"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";

import { useConfirmIdentity } from "@/components/actions/confirm-identity";
import { Button, Input, Panel } from "@/components/ui";
import { ROLE_INFO, type AccessRole } from "@/lib/access/permissions";
import type { TeamMember } from "@/lib/access/team";
import { requestApi } from "@/lib/client-api";

import styles from "./admin.module.scss";

const TEAM_API = "/api/admin/team";

function RoleSelect({
  label,
  value,
  roles,
  disabled,
  onChange,
}: {
  label: string;
  value: AccessRole;
  roles: readonly AccessRole[];
  disabled: boolean;
  onChange: (role: AccessRole) => void;
}) {
  return (
    <select
      className={styles.select}
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value as AccessRole)}
    >
      {roles.map((role) => (
        <option key={role} value={role}>
          {ROLE_INFO[role].label}
        </option>
      ))}
    </select>
  );
}

export function TeamView({
  members,
  assignable,
  self,
}: {
  members: TeamMember[];
  assignable: readonly AccessRole[];
  self: string;
}) {
  const router = useRouter();
  const confirmThen = useConfirmIdentity();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AccessRole>("ANALYST");
  const [saving, setSaving] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const busy = saving || refreshing;

  async function send(url: string, method: "POST" | "PATCH" | "DELETE", body?: object) {
    setSaving(true);
    setError(null);
    try {
      const done = await confirmThen(() =>
        requestApi(url, {
          method,
          headers: { "Content-Type": "application/json" },
          body: body ? JSON.stringify(body) : undefined,
        })
      );
      if (!done) return false;
      startRefresh(() => router.refresh());
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't save that. Try again.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    if (await send(TEAM_API, "POST", { email, role })) setEmail("");
  }

  function remove(member: TeamMember) {
    if (!window.confirm(`Remove ${member.email}? They will be signed out.`)) return;
    void send(`${TEAM_API}/${member.grantId}`, "DELETE");
  }

  return (
    <>
      <Panel title="Add someone">
        <form className={styles.form} onSubmit={add}>
          <Input
            type="email"
            required
            aria-label="Email address"
            placeholder="Their email address"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <RoleSelect
            label="Role"
            value={role}
            roles={assignable}
            disabled={busy}
            onChange={setRole}
          />
          <Button type="submit" variant="primary" disabled={busy}>
            Add
          </Button>
        </form>
        <p className={styles.detail}>
          {ROLE_INFO[role].summary} They get their own empty workspace and can&rsquo;t see the
          owner&rsquo;s finances, unless <code>ADMIN_EMAILS</code> already lists them. Anything they
          link or ask the assistant uses this app&rsquo;s Plaid and AI accounts. No email is sent.
          To let them in, make a setup link on the server with{" "}
          <code>npm run auth:setup-link -- --email their@address</code> and send it to them.
        </p>
        {error ? (
          <p className="inline-error" role="alert">
            {error}
          </p>
        ) : null}
      </Panel>

      <Panel title="People with access">
        {members.map((member) => {
          const editable =
            member.grantId !== null && member.email !== self && assignable.includes(member.role);
          return (
            <div key={member.email} className={styles.row}>
              <div className={styles.main}>
                <div className={styles.name}>{member.name ?? member.email}</div>
                <div className={styles.detail}>
                  {[
                    member.name ? member.email : null,
                    member.sharesWorkspace ? "Shares the owner's workspace" : "Own workspace",
                    member.hasPasskey ? null : "No passkey yet",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              </div>
              <div className={styles.controls}>
                {editable ? (
                  <>
                    <RoleSelect
                      label={`Role for ${member.email}`}
                      value={member.role}
                      roles={assignable}
                      disabled={busy}
                      onChange={(next) =>
                        void send(`${TEAM_API}/${member.grantId}`, "PATCH", { role: next })
                      }
                    />
                    <Button
                      variant="danger"
                      size="sm"
                      disabled={busy}
                      onClick={() => remove(member)}
                    >
                      Remove
                    </Button>
                  </>
                ) : (
                  <span className={styles.detail}>{ROLE_INFO[member.role].label}</span>
                )}
              </div>
            </div>
          );
        })}
      </Panel>
    </>
  );
}
