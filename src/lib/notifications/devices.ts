import { describeDevice } from "@/lib/auth/device";
import {
  DEFAULT_CHOICES,
  type NotificationChoices,
  type NotificationKind,
} from "@/lib/notifications/kinds";
import {
  getPushKeys,
  sendPush,
  type PushAddress,
  type PushMessage,
} from "@/lib/notifications/push";
import { prisma } from "@/lib/prisma";

/** More than anyone needs, and few enough that nobody can make the app send thousands. */
export const MAX_DEVICES = 20;

/** Turns notifications on in one browser. If someone else had them on there, theirs end. */
export async function addDevice(
  userId: string,
  { endpoint, ...keys }: PushAddress,
  { userAgent, timeZone }: { userAgent: string | null; timeZone: string | undefined }
): Promise<boolean> {
  const others = await prisma.pushDevice.count({ where: { userId, endpoint: { not: endpoint } } });
  if (others >= MAX_DEVICES) return false;

  const device = { userId, ...keys, userAgent: userAgent?.slice(0, 300) };
  await prisma.$transaction([
    prisma.pushDevice.upsert({
      where: { endpoint },
      create: { endpoint, ...device },
      update: { ...device, createdAt: new Date() },
    }),
    prisma.notificationSettings.upsert({
      where: { userId },
      create: { userId, timeZone },
      update: { timeZone },
    }),
  ]);
  return true;
}

/** Only ever someone's own. Without `which`, all of them. */
export const removeDevices = (
  userId: string,
  which: { id: string } | { endpoint: string } | null
) => prisma.pushDevice.deleteMany({ where: { ...which, userId } });

export async function getChoices(userId: string): Promise<NotificationChoices> {
  const saved = await prisma.notificationSettings.findUnique({
    where: { userId },
    omit: { userId: true, timeZone: true },
  });
  return saved ?? DEFAULT_CHOICES;
}

export const saveChoices = (userId: string, choices: Partial<NotificationChoices>) =>
  prisma.notificationSettings.upsert({
    where: { userId },
    create: { userId, ...choices },
    update: choices,
  });

/** Keeps the night where the person is. Called when they open the app; mostly changes nothing. */
export const noteTimeZone = (userId: string, timeZone: string) =>
  prisma.notificationSettings.updateMany({
    where: { userId, OR: [{ timeZone: null }, { timeZone: { not: timeZone } }] },
    data: { timeZone },
  });

/** Sends to every browser where this person turned notifications on. True if any of them took it. */
export async function sendToPerson(
  userId: string,
  message: PushMessage,
  options: { urgent: boolean }
): Promise<boolean> {
  const devices = await prisma.pushDevice.findMany({ where: { userId } });
  const results = await Promise.all(devices.map((device) => sendPush(device, message, options)));

  const gone = devices.filter((_, index) => results[index] === "gone").map(({ id }) => id);
  if (gone.length > 0) await prisma.pushDevice.deleteMany({ where: { id: { in: gone } } });
  return results.includes("sent");
}

/** One to try it out, to a single browser of theirs. */
export async function sendTest(userId: string, endpoint: string) {
  const device = await prisma.pushDevice.findFirst({ where: { userId, endpoint } });
  if (!device) return "gone";
  const result = await sendPush(
    device,
    {
      title: "Notifications work here",
      body: "This is how the app will tell you when something needs you.",
      path: "/app/settings?s=notifications",
      tag: "test",
    },
    { urgent: true }
  );
  if (result === "gone") await prisma.pushDevice.deleteMany({ where: { id: device.id } });
  return result;
}

/** Whether they want to hear about this, on a browser that can take it. */
export async function wantsToHear(userId: string, kind: NotificationKind): Promise<boolean> {
  if (!getPushKeys()) return false;
  const [devices, choices] = await Promise.all([
    prisma.pushDevice.count({ where: { userId } }),
    getChoices(userId),
  ]);
  return devices > 0 && choices[kind];
}

/** Everything in Settings → Notifications, about this person only. */
export async function getNotificationOverview(userId: string) {
  const [choices, devices] = await Promise.all([
    getChoices(userId),
    prisma.pushDevice.findMany({ where: { userId }, orderBy: { createdAt: "desc" } }),
  ]);
  return {
    /** Null when whoever runs the app hasn't set notifications up. */
    publicKey: getPushKeys()?.publicKey ?? null,
    choices,
    devices: devices.map(({ id, endpoint, userAgent, createdAt }) => ({
      id,
      /** How a browser recognises itself in the list. */
      endpoint,
      name: describeDevice(userAgent),
      since: createdAt.toISOString(),
    })),
  };
}

export type NotificationOverview = Awaited<ReturnType<typeof getNotificationOverview>>;
