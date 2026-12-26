import "dotenv/config";

import { closeOverdueCycles } from "../src/lib/cycles/close";
import { alignPayCycles } from "../src/lib/cycles/generate";
import { reclassifyTenant } from "../src/lib/cycles/reclassify";
import { reconcileSweeps } from "../src/lib/cycles/sweepReconcile";
import { prisma } from "../src/lib/prisma";

/** Redraws every workspace's pay cycles from its settings, and sorts every transaction again. */
async function main() {
  const tenants = await prisma.tenant.findMany({ select: { id: true, slug: true } });
  for (const tenant of tenants) {
    await prisma.userSettings.updateMany({
      where: { tenantId: tenant.id },
      data: { cyclesDrawnFor: null },
    });
    await alignPayCycles(tenant.id);
    const reclassified = await reclassifyTenant(tenant.id);
    const cycles = await prisma.payCycle.findMany({ where: { tenantId: tenant.id } });
    const reconciled = await reconcileSweeps(
      tenant.id,
      cycles.map((cycle) => cycle.id)
    );
    await closeOverdueCycles(tenant.id);
    console.log(
      `[${tenant.slug}] cycles=${cycles.length} reclassified=${reclassified} reconciled=${reconciled}`
    );
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
