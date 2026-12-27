import type { Prisma } from "@prisma/client";

import { getAccessRole } from "@/lib/access/access";
import { appTimeZone } from "@/lib/app-day";
import { logger, safeError } from "@/lib/logger";
import { findAlerts } from "@/lib/notifications/alerts";
import { getChoices, sendToPerson } from "@/lib/notifications/devices";
import { getPushKeys } from "@/lib/notifications/push";
import { prisma } from "@/lib/prisma";
import { getUserTenant } from "@/lib/tenant";
import { inZone } from "@/lib/visitor-zone";

/**
 * Looks at the money now and tells people what's new. Nothing is kept for later: at night this
 * does nothing, and the next check in the daytime looks again, so nobody wakes up to old news.
 */

const DAY_STARTS = 8;
const NIGHT_STARTS = 21;
const DAY_MS = 24 * 60 * 60 * 1000;
/** A forecast can hover around zero. Only after a week without the problem is it news again. */
const NEWS_AGAIN_AFTER_MS = 7 * DAY_MS;
const FORGET_AFTER_MS = 30 * DAY_MS;

/** Whether it's between 8 am and 9 pm there. */
export function isDaytime(now: Date, timeZone: string | undefined): boolean {
  const hour = Number(
    new Intl.DateTimeFormat("en-CA", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(now)
  );
  return hour >= DAY_STARTS && hour < NIGHT_STARTS;
}

/**
 * True once for each piece of news, even when two checks run at the same time: the database
 * lets only one of them make the row, or claim an old one.
 */
export async function isNews(userId: string, key: string, now: Date): Promise<boolean> {
  const row = { userId, key };
  const made = await prisma.sentNotification.createMany({
    data: { ...row, lastTrueAt: now },
    skipDuplicates: true,
  });
  if (made.count > 0) return true;

  const cutoff = new Date(now.getTime() - NEWS_AGAIN_AFTER_MS);
  const update = { data: { lastTrueAt: now } };
  const back = await prisma.sentNotification.updateMany({
    where: { ...row, lastTrueAt: { lt: cutoff } },
    ...update,
  });
  if (back.count > 0) return true;
  await prisma.sentNotification.updateMany({ where: row, ...update });
  return false;
}

async function checkPerson(
  user: {
    id: string;
    email: string | null;
    notificationSettings: { timeZone: string | null } | null;
  },
  now: Date,
  onlyIn?: string
) {
  const zone = user.notificationSettings?.timeZone ?? appTimeZone();
  if (!isDaytime(now, zone)) return;
  // Both can have changed since they turned notifications on.
  if (!(await getAccessRole(user.email))) return;
  const tenant = await getUserTenant(user.id);
  if (!tenant || (onlyIn && tenant.id !== onlyIn)) return;

  const choices = await getChoices(user.id);
  const alerts = await inZone(zone, () => findAlerts(tenant.id, choices, now));
  for (const { key, plain, detailed } of alerts) {
    if (!(await isNews(user.id, key, now))) continue;
    const message = choices.showDetails ? detailed : plain;
    if (await sendToPerson(user.id, message, { urgent: false })) continue;
    // It reached nobody, so the next check tries again.
    await prisma.sentNotification.deleteMany({ where: { userId: user.id, key } });
  }
}

async function check(where: Prisma.UserWhereInput, now: Date, onlyIn?: string) {
  if (!getPushKeys()) return;
  const people = await prisma.user.findMany({
    where: { ...where, pushDevices: { some: {} } },
    select: { id: true, email: true, notificationSettings: { select: { timeZone: true } } },
  });
  for (const person of people) {
    await checkPerson(person, now, onlyIn).catch((error: unknown) =>
      logger.error({ error: safeError(error) }, "notifications not checked for someone")
    );
  }
}

/** For the people of one workspace, after one of its banks changed. */
export const notifyWorkspace = (tenantId: string, now = new Date()) =>
  check({ tenantId }, now, tenantId);

/** For everyone. Runs a few times a day, so that each part of the world has a daytime check. */
export const notifyEveryone = (now = new Date()) => check({}, now);

/** Forgets what was sent long ago and is no longer so. Called by the daily job. */
export const pruneSentNotifications = (now = new Date()) =>
  prisma.sentNotification.deleteMany({
    where: { lastTrueAt: { lt: new Date(now.getTime() - FORGET_AFTER_MS) } },
  });
