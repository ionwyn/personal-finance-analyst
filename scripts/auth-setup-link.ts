import "dotenv/config";

import { parseArgs } from "node:util";

import { getOwnerEmail } from "../src/lib/access/access";
import { createSetupLink, TICKET_MINUTES } from "../src/lib/auth/enrollment";
import { recordAuthEvent } from "../src/lib/auth/events";
import { requireEnv } from "../src/lib/env";
import { prisma } from "../src/lib/prisma";

/** Prints a one-time link for creating a passkey: for the owner, or for --email. */
async function main() {
  const { values } = parseArgs({ options: { email: { type: "string" } } });
  const email = values.email ?? getOwnerEmail();
  if (!email) throw new Error("Set OWNER_EMAIL, or pass --email.");

  const link = await createSetupLink(email);
  if (!link) throw new Error(`${email} doesn't have access. Add them in Admin → Team first.`);
  await recordAuthEvent("SETUP_LINK_CREATED", { userId: link.userId });

  console.log(`Database: ${new URL(requireEnv("DATABASE_URL")).host}`);
  console.log(`For ${link.email}. Works once, within ${TICKET_MINUTES} minutes:\n\n${link.url}`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
