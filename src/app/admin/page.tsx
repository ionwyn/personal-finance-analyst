import type { Metadata } from "next";
import Link from "next/link";

import styles from "@/components/features/admin/admin.module.scss";
import { PageHeader, Panel } from "@/components/ui";
import { requirePagePermission } from "@/lib/access/page";
import { can, ROLE_INFO } from "@/lib/access/permissions";

export const metadata: Metadata = { title: "Admin" };

export default async function AdminPage() {
  const { actor } = await requirePagePermission("admin:open");

  return (
    <>
      <PageHeader title="Admin" subtitle={`Signed in as ${ROLE_INFO[actor.role].label}`} />
      <Panel title="What you can open">
        {can(actor.role, "analytics:read") ? (
          <Link className={styles.link} href="/admin/behaviour">
            <span className={styles.name}>Behaviour</span>
            <span className={styles.detail}>
              What people use, where they get stuck, and whether they come back
            </span>
          </Link>
        ) : null}
        {can(actor.role, "team:manage") ? (
          <Link className={styles.link} href="/admin/team">
            <span className={styles.name}>Team</span>
            <span className={styles.detail}>Who can sign in, and what they can open</span>
          </Link>
        ) : null}
      </Panel>
    </>
  );
}
