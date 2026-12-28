"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";

import { useConfirmIdentity } from "@/components/actions/confirm-identity";
import { CopyButton } from "@/components/actions/copy-button";
import { useMessages } from "@/components/actions/messages";
import { Button, Input, Panel } from "@/components/ui";
import { KEEP_DAYS, mayInvite, ROLE_INFO, type AccessRole } from "@/lib/access/permissions";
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
  actorRole,
  self,
}: {
  members: TeamMember[];
  assignable: readonly AccessRole[];
  actorRole: AccessRole;
  self: string;
}) {
  const router = useRouter();
  const { ask } = useMessages();
  const confirmThen = useConfirmIdentity();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AccessRole>("ANALYST");
  const [saving, setSaving] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [invite, setInvite] = useState<{ email: string; url: string } | null>(null);
  const busy = saving || refreshing;

  /** The server's answer, or null when nothing was saved. */
  async function send(url: string, method: "POST" | "PATCH" | "DELETE", body?: object) {
    setSaving(true);
    setError(null);
    setInvite(null);
    try {
      const response = await confirmThen(() =>
        requestApi(url, {
          method,
          headers: { "Content-Type": "application/json" },
          body: body ? JSON.stringify(body) : undefined,
        })
      );
      if (response) startRefresh(() => router.refresh());
      return response;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't save that. Try again.");
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    if (!(await send(TEAM_API, "POST", { email, role }))) return;
    setEmail("");
    await makeInvite(email);
  }

  async function makeInvite(address: string) {
    const response = await send(`${TEAM_API}/invite`, "POST", { email: address });
    if (!response) return;
    const { url } = (await response.json()) as { url: string };
    setInvite({ email: address, url });
  }

  async function remove(member: TeamMember) {
    const consequence = member.sharesWorkspace
      ? "They keep using the owner's workspace, because ADMIN_EMAILS lists them."
      : `They're signed out and their banks are disconnected now. Their data is deleted in ${KEEP_DAYS} days, unless you add them back before then.`;
    const sure = await ask({
      title: `Remove ${member.email}?`,
      text: consequence,
      yes: "Remove",
      danger: true,
    });
    if (!sure) return;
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
          link or ask the assistant uses this app&rsquo;s Plaid and AI accounts. No email is sent:
          you get a setup link to send them yourself.
        </p>
        {invite ? (
          <div className={styles.invite} role="status">
            <div className={styles.name}>Setup link for {invite.email}</div>
            <div className={styles.inviteLink}>
              <input
                readOnly
                aria-label={`Setup link for ${invite.email}`}
                value={invite.url}
                onFocus={(event) => event.target.select()}
              />
              <CopyButton value={invite.url} label="Copy link" />
            </div>
            <p className={styles.detail}>
              Works once, within 24 hours, and is only shown here now. Whoever opens it gets into
              the account, so send it privately.
            </p>
          </div>
        ) : null}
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
                {!member.hasPasskey && member.email !== self && mayInvite(actorRole, member) ? (
                  <Button size="sm" disabled={busy} onClick={() => void makeInvite(member.email)}>
                    Get setup link
                  </Button>
                ) : null}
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
