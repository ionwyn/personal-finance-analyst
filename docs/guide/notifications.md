---
title: Notifications
category: Your data
order: 6
summary: The few things the app can tell you about when it's closed, and what others can see.
routes:
covers: src/lib/notifications/, src/app/api/notifications/, src/app/api/jobs/notifications/, src/components/features/settings/notifications-section.tsx, src/lib/auth/known-browser.ts, public/sw.js
---

The app can send a message to your phone or computer when something needs you, even when it's closed. It's off until you turn it on.

## Turning them on

Go to **Settings → Notifications**, press **Turn on** and allow it when your browser asks. Press **Send a test** to see one arrive. Do this on each device where you want them.

- **On an iPhone or iPad**, add the app to your Home Screen first: in Safari, choose **Share**, then **Add to Home Screen**. Open it from there. It needs iOS 16.4 or later.
- **If the button is greyed out**, the page says why. If you once blocked notifications, you can only allow them again in your browser's own settings.
- **If it says "Not set up yet"**, whoever runs the app hasn't added the key it needs.

## What you're told about

Each has its own switch. These choices are yours alone, even if you share a workspace, and count on all your devices.

| Switch               | When                                                                                                                          |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Sign-in and passkeys | Your recovery code is used, a passkey is added or removed, or you sign in with a browser the app hasn't seen you use          |
| A bank needs you     | You have to sign in to a bank again, a bank says it will stop updating unless you do, or it hasn't updated for three days     |
| Low balance          | Your [forecast](planning) says your chequing could fall below zero in the next 30 days                                        |
| Double charges       | A shop may have charged you twice: the same amount on the same account, on the same day or the day after, once both are final |

You're told once about each. You hear about a bank again if it works for a while and then stops, and about a low balance if the forecast was fine for a week and then isn't. A note you dismissed on the [dashboard](dashboard#for-you) isn't sent, unless it's about a bank that has already stopped.

**Banks sometimes announce that they'll stop**, about a week ahead. You're told then, so you can sign in again before anything is missed. If you don't, you're told once more when it stops.

**A double charge is a guess.** The app can't tell a mistake from two coffees at the same price. It leaves out amounts under $5 and shops where the same amount came up twice in a row more than once in six months. Check your receipts before you ask for your money back.

**A new browser** can also be one you know, for example after you cleared its cookies or used a private window.

## When they arrive

Sign-in and passkey messages come at once, day or night. The rest only come between 8 am and 9 pm where you last opened the app. The app looks when a bank reports something new, and a few times a day. It keeps nothing back for the morning: it looks again then, so you only hear what's still true.

## What others can see

Anyone who can see your locked screen can read a notification. So it says "A bank needs you to sign in again", but not which bank. Messages about sign-in do say which kind of browser and device was used. Turn on **Show names and amounts** if you'd rather have the details there.

Messages travel through the company that makes your browser, such as Apple, Google, Mozilla or Microsoft. They're encrypted for your device, so that company can't read them. It can see that this app sent your device something, and when.

## Turning them off

- **On this device:** press **Turn off**, or sign out. The app locking itself doesn't turn them off, but someone else signing in here does.
- **On another device:** press **Stop** beside it in the list.
- **Everywhere:** **Settings → Data & Account → Sign out all**.

They also stop when your access to the app ends.

After signing in again, turn them on again if you want them there.
