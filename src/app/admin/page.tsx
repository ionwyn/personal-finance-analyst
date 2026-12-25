import Link from "next/link";

import styles from "@/components/features/admin/admin.module.scss";
import { PageHeader, Panel } from "@/components/ui";
import { requirePagePermission } from "@/lib/access/page";
import { can, ROLE_INFO } from "@/lib/access/permissions";

export default async function AdminPage() {
  const { actor } = await requirePagePermission("admin:open");

  return (
    <>
      <PageHeader title="Admin" subtitle={`SIGNED IN AS ${ROLE_INFO[actor.role].label}`} />
      <Panel title="What you can open">
        {can(actor.role, "team:manage") ? (
          <Link className={styles.link} href="/admin/team">
            <span className={styles.name}>Team</span>
            <span className={styles.detail}>Who can sign in, and what they can open</span>
          </Link>
        ) : (
          <p className={styles.detail}>
            Nothing yet. The behaviour dashboards will appear here once they&rsquo;re ready.
          </p>
        )}
      </Panel>
    </>
  );
}
