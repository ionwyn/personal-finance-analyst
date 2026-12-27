---
title: Signing in
category: Start here
order: 2
summary: Passkeys, your recovery code, and when the app locks itself.
routes:
covers: src/app/signin/, src/app/setup/, src/app/recover/, src/app/api/auth/, src/lib/auth/, src/lib/session.ts, src/lib/pwa/, src/components/pwa/, src/app/offline/, public/sw.js, src/components/features/auth/, src/components/actions/confirm-identity.tsx, src/components/actions/confirm-dialog.tsx, src/components/features/settings/security-section.tsx, src/components/features/settings/app-offline-section.tsx, src/components/layout/session-guard.tsx, scripts/auth-setup-link.ts
---

You sign in with a **passkey**: Face ID, Touch ID, a fingerprint, Windows Hello or your device's passcode. There's no password to remember, and nothing you could type into a fake website. The app never sees your face, fingerprint or passcode. It only learns that your device checked it.

The public demo needs no sign-in.

## The first time

1. Whoever runs the app gives you access and sends you a **setup link**. It works once, within 24 hours. If they made it on the server, it lasts 15 minutes.
2. Open it on the device you want to use, and press **Create a passkey**.
3. Save your **recovery code**. It's shown once.
4. Add a second passkey if you can, kept somewhere other than the first, such as on a security key. Passkeys that sync through the same account count as one.

## Your recovery code

It lets you back in if you lose your passkeys. Keep it somewhere other than where your passkeys are, such as on paper.

To use it, press **Can't use your passkey?** on the sign-in page and type the code. You then create a new passkey. After that the code stops working, you're signed out everywhere else, and you get a new code. Remove the passkey of any device you lost: it's on the same page.

After five wrong codes you have to wait 15 minutes. If you've lost the code as well, ask whoever runs the app for a new setup link. They have to make this one on the server, because the Team page only makes links for people who have never had a passkey.

If you ever sign in without having a recovery code, the app asks you to make one first.

## When it locks

| What                 | When                                                          |
| -------------------- | ------------------------------------------------------------- |
| The app locks        | After an hour without a tap, click, scroll wheel or key press |
| You sign in again    | 24 hours after you last used your passkey here                |
| You confirm it's you | Before a sensitive action, listed below                       |

When the app locks, it hides your figures and asks for your passkey. Using one tab keeps the others open. Without a connection, a locked app stays locked until you're back online.

## Confirming it's you

Some actions ask for your passkey again, unless you used it in the last five minutes. That way, someone who picks up your unlocked phone or computer can't:

- Link or unlink a bank or brokerage
- Delete your account
- Download transactions, a backup or your habits
- Add or remove a passkey, or make a new recovery code
- Change who has access, on the Team page
- [Close your workspace](privacy-and-security#closing-your-workspace)

Syncing, reconnecting a bank and signing out don't ask.

## Settings → Security

- **Passkeys:** add one, rename it so you know which is which, or remove it. Removing one signs you out everywhere else. You can't remove your only passkey.
- **Recovery code:** see when yours was made, or make a new one. The old one then stops working.
- **Where you're signed in:** the browser and device, when you last used your passkey there, and when you were last active. The names are what each browser says about itself, so an iPad can show up as a Mac.
- **Recent activity:** the last 20 things that happened to your account.

To hear about a new sign-in or a changed passkey when it happens, turn on [notifications](notifications).

If you see something you don't recognise, remove any passkey that isn't yours, then use **Settings → Data & Account → Sign out all**.

## Offline copies

You can keep copies of some pages to read without a connection. They're off until you turn them on under **Settings → App & Offline**, which asks for your passkey.

- **What's kept:** a summary of the last dashboard, holdings and calendar you opened on that device.
- **Reading them:** without a connection, opening the app shows an offline page. Press **Open with your passkey** there. They close again after an hour.
- **Who can read them:** only someone with the passkey you turned them on with. The copies are encrypted on the device, and only the kind of page and the time it was saved can be seen without it.
- **If that passkey is gone:** the copies can't be opened. Turn the setting off and on again to start over with another one.
- **If the switch is greyed out:** that browser can't lock copies with a passkey, so the app doesn't keep any. An iPhone needs iOS 18.4 or later, and Safari on a Mac needs macOS 15.4 or later. Some passkeys can't do it either, such as those on older security keys.

Signing out deletes the copies on that device. **Sign out all** can't reach copies on your other devices, but they still need your passkey.

## Signing out

The button beside your name signs you out on that device. On a phone it's under **More**. You can also use **Settings → Data & Account → Sign out**, and **Sign out all** beside it does it everywhere. Each of them deletes the offline copies saved on the device you're using and turns [notifications](notifications) off there. **Sign out all** also turns them off everywhere else. Copies are also deleted when someone else signs in there.

## On a phone, and as an installed app

- **On an iPhone**, the installed app uses the same passkey as Safari. A setup link opens in Safari, so finish there first. If you add the app to your Home Screen while you're signed in, it can open already signed in. Later on, the two may ask you to sign in separately.
- **On a Mac**, an app installed from Chrome can't use passkeys saved in Apple Passwords. Use a normal Chrome tab, or open the app in Safari and choose **Add to Dock**. A passkey saved in Google Password Manager is another way.
- **On another device**, choose the option to use a phone or tablet when your browser offers it, and scan the code with the phone that has your passkey.

## What's recorded

The app notes when you sign in or out, confirm it's you or download your data, wrong recovery codes, and changes to your passkeys and recovery code, with the time, the network address and the browser. These records are kept for 180 days, and you can see your latest ones under **Settings → Security**. See [Privacy and security](privacy-and-security).
