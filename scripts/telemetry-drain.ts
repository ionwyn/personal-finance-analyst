import "dotenv/config";

import { config } from "dotenv";

import { prisma } from "../src/lib/prisma";
import { drainToPlatform, PlatformUnavailable } from "../src/lib/telemetry/platform";
import { refreshToolModel } from "../src/lib/telemetry/tips";

// Moves waiting usage events from the database in DATABASE_URL into the event
// platform. Useful while the platform runs on your own computer, where the deployed
// app can't reach it.

// Falls back to the address and key that `npm run telemetry:up` made.
config({ path: "services/telemetry/.env", quiet: true });

try {
  const { events, erasures } = await drainToPlatform();
  console.log(`Sent ${events} events and ${erasures} requests to delete.`);
  const method = await refreshToolModel();
  console.log(
    method === null
      ? "Too few people yet to learn which tip suits whom."
      : `Tips now go by ${method === "MODEL" ? "what each person uses" : "what most people use"}.`
  );
} catch (error) {
  if (!(error instanceof PlatformUnavailable)) throw error;
  console.error(`The event platform: ${error.message}. Start it with npm run telemetry:up.`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
