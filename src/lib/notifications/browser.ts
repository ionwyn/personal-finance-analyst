import { ApiError, requestApi } from "@/lib/client-api";

/** Turning notifications on and off in this browser. The server side is in devices.ts. */

const DEVICES_API = "/api/notifications/devices";
/** Whose they are in this browser, for when someone else signs in here. */
const OWNER_KEY = "wyn:notifications:owner";

const send = (url: string, method: string, body: object) =>
  requestApi(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

/** iPhones and iPads allow notifications only from an app on the Home Screen. */
export function notificationSupport(): "ready" | "install-first" | "unsupported" {
  if ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window) {
    return "ready";
  }
  // An iPad says it's a Mac, but a Mac has no touch screen.
  const { userAgent, maxTouchPoints } = navigator;
  const isPhoneOrTablet =
    /iPhone|iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
  const isInstalled = window.matchMedia("(display-mode: standalone)").matches;
  return isPhoneOrTablet && !isInstalled ? "install-first" : "unsupported";
}

export async function getSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker?.getRegistration();
  return (await registration?.pushManager?.getSubscription()) ?? null;
}

/** Call it straight from a click: browsers ask for permission only then. */
export async function turnOnNotifications(publicKey: string, userId: string) {
  if ((await Notification.requestPermission()) !== "granted") {
    throw new ApiError("Your browser didn't allow it. You can change that in its settings.");
  }
  const subscription = await subscribe(publicKey).catch(() => {
    throw new ApiError("Your browser couldn't turn notifications on. Try again, or another one.");
  });
  try {
    await send(DEVICES_API, "POST", {
      endpoint: subscription.endpoint,
      ...subscription.toJSON().keys,
    });
  } catch (error) {
    await subscription.unsubscribe();
    throw error;
  }
  localStorage.setItem(OWNER_KEY, userId);
}

async function subscribe(publicKey: string) {
  // The page did this already, unless it failed. Then this says so, where `ready` would wait forever.
  await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  const { pushManager } = await navigator.serviceWorker.ready;
  // One left from before may belong to another key, and the browser would refuse a second.
  await (await pushManager.getSubscription())?.unsubscribe();
  return pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
}

export async function turnOffNotifications() {
  const subscription = await getSubscription();
  if (!subscription) return;
  try {
    await send(DEVICES_API, "DELETE", { endpoint: subscription.endpoint });
  } finally {
    // Enough by itself: the app deletes an address that stopped working.
    await subscription.unsubscribe();
  }
}

/** Called when someone signs in. Another person's notifications stop arriving here. */
export async function claimNotifications(userId: string) {
  const owner = localStorage.getItem(OWNER_KEY);
  if (!owner || owner === userId) return;
  await (await getSubscription())?.unsubscribe();
  localStorage.removeItem(OWNER_KEY);
}

/** Turns them off in another browser of the same person. */
export const removeNotificationDevice = (id: string) => send(DEVICES_API, "DELETE", { id });

export const sendTestNotification = (endpoint: string) =>
  send("/api/notifications/test", "POST", { endpoint });

export const saveNotificationChoice = (choice: object) =>
  send("/api/notifications/settings", "PATCH", choice);
