"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition, type ReactNode } from "react";

import { LocalTime } from "@/components/shared/local-time";
import { Button, Panel, Switch } from "@/components/ui";
import {
  getSubscription,
  notificationSupport,
  removeNotificationDevice,
  saveNotificationChoice,
  sendTestNotification,
  turnOffNotifications,
  turnOnNotifications,
} from "@/lib/notifications/browser";
import type { NotificationOverview } from "@/lib/notifications/devices";
import { NOTIFICATION_KINDS, type NotificationChoices } from "@/lib/notifications/kinds";

import { ErrorLine } from "./settings-form";
import styles from "./settings.module.scss";

function Row({ title, desc, children }: { title: string; desc: ReactNode; children?: ReactNode }) {
  return (
    <div className={styles.row}>
      <div className={styles.rowLabel}>
        <div className={styles.rowTitle}>{title}</div>
        <div className={styles.rowDesc}>{desc}</div>
      </div>
      {children ? <div className={styles.rowControl}>{children}</div> : null}
    </div>
  );
}

/** What this browser says about itself. Null until it has answered. */
type Here = {
  support: ReturnType<typeof notificationSupport>;
  blocked: boolean;
  endpoint: string | null;
};

async function lookHere(): Promise<Here> {
  const support = notificationSupport();
  if (support !== "ready") return { support, blocked: false, endpoint: null };
  const subscription = await getSubscription().catch(() => null);
  return {
    support,
    blocked: Notification.permission === "denied",
    endpoint: subscription?.endpoint ?? null,
  };
}

function explain(here: Here | null, isOn: boolean) {
  if (here?.support === "install-first") {
    return "Add the app to your Home Screen first: in Safari, choose Share, then Add to Home Screen. Open it from there and come back to this page.";
  }
  if (here?.support === "unsupported") {
    return "This browser can’t show notifications. Update it, or try another one.";
  }
  if (here?.blocked) {
    return "Your browser is blocking notifications from this app. Allow them in its settings, then reload this page.";
  }
  return isOn
    ? "They arrive on this device even when the app is closed. Signing out turns them off here."
    : "Get a message on this device when something needs you, even when the app is closed.";
}

/** Settings → Notifications: whether they're on here, what they're about, and where else they go. */
export function NotificationsSection({
  userId,
  publicKey,
  choices,
  devices,
}: NotificationOverview & { userId: string }) {
  const router = useRouter();
  const [here, setHere] = useState<Here | null>(null);
  const [chosen, setChosen] = useState(choices);
  const [working, setWorking] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [tested, setTested] = useState(false);

  useEffect(() => {
    void lookHere().then(setHere);
  }, []);

  const thisOne = devices.find((device) => device.endpoint === here?.endpoint);
  const isOn = thisOne !== undefined;
  const busy = working || refreshing;
  const canTurnOn = here?.support === "ready" && !here.blocked;

  async function change(work: () => Promise<unknown>) {
    setWorking(true);
    setError(null);
    setTested(false);
    let worked = true;
    try {
      await work();
    } catch (cause) {
      setError((cause as Error).message);
      worked = false;
    }
    const now = await lookHere();
    // Together, or this browser would be listed as another one until the new list arrives.
    startRefresh(() => {
      setHere(now);
      router.refresh();
    });
    setWorking(false);
    return worked;
  }

  async function choose(id: keyof NotificationChoices, on: boolean) {
    setChosen((now) => ({ ...now, [id]: on }));
    setError(null);
    try {
      await saveNotificationChoice({ [id]: on });
    } catch (cause) {
      setChosen((now) => ({ ...now, [id]: !on }));
      setError((cause as Error).message);
    }
  }

  const switchFor = (id: keyof NotificationChoices, title: string) => (
    <Switch aria-label={title} isSelected={chosen[id]} onChange={(on) => void choose(id, on)}>
      {chosen[id] ? "On" : "Off"}
    </Switch>
  );

  if (!publicKey) {
    return (
      <Panel title="Notifications">
        <Row
          title="Not set up yet"
          desc="Whoever runs the app has to add a key for notifications before anyone can turn them on."
        />
      </Panel>
    );
  }

  return (
    <div className={styles.stack}>
      <Panel title="On this device" meta={here ? (isOn ? "ON" : "Off") : undefined}>
        <Row title="Notifications" desc={explain(here, isOn)}>
          {isOn ? (
            <>
              <Button
                size="sm"
                disabled={busy}
                onClick={async () => {
                  if (await change(() => sendTestNotification(thisOne.endpoint))) setTested(true);
                }}
              >
                Send a test
              </Button>
              <Button size="sm" disabled={busy} onClick={() => void change(turnOffNotifications)}>
                Turn off
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="primary"
              data-track="notifications.on"
              disabled={busy || !canTurnOn}
              onClick={() => void change(() => turnOnNotifications(publicKey, userId))}
            >
              Turn on
            </Button>
          )}
        </Row>
        <ErrorLine error={error} />
        <div role="status" className={styles.rowDesc}>
          {tested ? "Sent. It should appear in a moment." : null}
        </div>
      </Panel>

      <Panel title="What to tell you about">
        {NOTIFICATION_KINDS.map(({ id, title, detail }) => (
          <Row key={id} title={title} desc={detail}>
            {switchFor(id, title)}
          </Row>
        ))}
        <Row
          title="Show names and amounts"
          desc="When this is off, a notification says that a bank needs you, but not which one. When it’s on, anyone who can see your locked screen can read the details."
        >
          {switchFor("showDetails", "Show names and amounts")}
        </Row>
        <Row
          title="Quiet at night"
          desc="Apart from sign-in and passkeys, nothing arrives between 9 pm and 8 am. These choices are yours alone, and count on all your devices."
        />
      </Panel>

      {devices.length > 0 ? (
        <Panel title="Where they’re on">
          {devices.map((device) => (
            <Row
              key={device.id}
              title={device.name}
              desc={
                <>
                  Turned on <LocalTime at={device.since} />
                </>
              }
            >
              {device === thisOne ? (
                <span className={styles.rowDesc}>This device</span>
              ) : (
                <Button
                  size="sm"
                  variant="danger"
                  disabled={busy}
                  aria-label={`Stop notifications on ${device.name}`}
                  onClick={() => void change(() => removeNotificationDevice(device.id))}
                >
                  Stop
                </Button>
              )}
            </Row>
          ))}
        </Panel>
      ) : null}
    </div>
  );
}
