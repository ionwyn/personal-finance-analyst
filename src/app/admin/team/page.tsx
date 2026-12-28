import type { Metadata } from "next";

import styles from "@/components/features/admin/admin.module.scss";
import { TeamView } from "@/components/features/admin/team-view";
import { PageHeader, Panel } from "@/components/ui";
import { requirePagePermission } from "@/lib/access/page";
import { assignableRoles, ROLE_INFO } from "@/lib/access/permissions";
import { getTeam, type Team } from "@/lib/access/team";
import { formatDate, formatRelativeTime } from "@/lib/format";

function describe({ action, targetEmail, fromRole, toRole }: Team["audit"][number]) {
  const label = (role: typeof toRole) => (role ? ROLE_INFO[role].label.toLowerCase() : "");
  if (action === "GRANTED") return `added ${targetEmail} as ${label(toRole)}`;
  if (action === "INVITED") return `made a setup link for ${targetEmail}`;
  if (action === "REVOKED") return `removed ${targetEmail}`;
  if (action === "ACCOUNT_DELETED") return "deleted their account";
  if (action === "DATA_DELETED") return `deleted what ${targetEmail} left behind`;
  return `changed ${targetEmail} from ${label(fromRole)} to ${label(toRole)}`;
}

export const metadata: Metadata = { title: "Team" };

export default async function TeamPage() {
  const { actor } = await requirePagePermission("team:manage");
  const { members, leaving, audit } = await getTeam();

  return (
    <>
      <PageHeader
        title="Team"
        subtitle={`${members.length} ${members.length === 1 ? "PERSON" : "PEOPLE"}`}
      />
      <TeamView
        members={members}
        assignable={assignableRoles(actor.role)}
        actorRole={actor.role}
        self={actor.email.toLowerCase()}
      />
      {leaving.length > 0 ? (
        <Panel title="Removed people">
          {leaving.map(({ email, deleteAfter }) => (
            <div key={email} className={styles.row}>
              <span className={styles.main}>{email}</span>
              <span className={styles.detail}>Data deleted on {formatDate(deleteAfter)}</span>
            </div>
          ))}
          <p className={styles.detail}>
            Their banks are disconnected. Add someone back before their date and they keep their
            history.
          </p>
        </Panel>
      ) : null}
      <Panel title="Recent changes">
        {audit.length === 0 ? <p className={styles.detail}>No changes yet.</p> : null}
        {audit.map((entry) => (
          <div key={entry.id} className={styles.row}>
            <span className={styles.main}>
              {entry.actorEmail} {describe(entry)}
            </span>
            <span className={styles.detail}>{formatRelativeTime(entry.createdAt)}</span>
          </div>
        ))}
      </Panel>
    </>
  );
}
