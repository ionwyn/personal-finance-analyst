import styles from "@/components/features/admin/admin.module.scss";
import { TeamView } from "@/components/features/admin/team-view";
import { PageHeader, Panel } from "@/components/ui";
import { requirePagePermission } from "@/lib/access/page";
import { assignableRoles, ROLE_INFO } from "@/lib/access/permissions";
import { getTeam, type Team } from "@/lib/access/team";
import { formatRelativeTime } from "@/lib/format";

function describe({ action, targetEmail, fromRole, toRole }: Team["audit"][number]) {
  const label = (role: typeof toRole) => (role ? ROLE_INFO[role].label.toLowerCase() : "");
  if (action === "GRANTED") return `added ${targetEmail} as ${label(toRole)}`;
  if (action === "INVITED") return `made a setup link for ${targetEmail}`;
  if (action === "REVOKED") return `removed ${targetEmail}`;
  return `changed ${targetEmail} from ${label(fromRole)} to ${label(toRole)}`;
}

export default async function TeamPage() {
  const { actor } = await requirePagePermission("team:manage");
  const { members, audit } = await getTeam();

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
