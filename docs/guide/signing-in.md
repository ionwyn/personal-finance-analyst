---
title: Signing in
category: Start here
order: 2
summary: Passkeys, your recovery code, and when the app locks itself.
routes:
covers: src/app/signin/, src/app/setup/, src/app/recover/, src/app/api/auth/, src/lib/auth/, src/lib/session.ts, src/components/features/auth/, src/components/layout/session-guard.tsx, scripts/auth-setup-link.ts
---

You sign in with a **passkey**: Face ID, Touch ID, a fingerprint, Windows Hello or your device's passcode. There's no password to remember, and nothing you could type into a fake website. The app never sees your face, fingerprint or passcode. It only learns that your device checked it.

The public demo needs no sign-in.

## The first time

1. Whoever runs the app gives you access and sends you a **setup link**. It works once, within 15 minutes.
2. Open it on the device you want to use, and press **Create a passkey**.
3. Save your **recovery code**. It's shown once.
4. Add a second passkey if you can, kept somewhere other than the first, such as on a security key. Passkeys that sync through the same account count as one.

## Your recovery code

It lets you back in if you lose your passkeys. Keep it somewhere other than where your passkeys are, such as on paper.

To use it, press **Can't use your passkey?** on the sign-in page and type the code. You then create a new passkey. After that the code stops working, you're signed out everywhere else, and you get a new code. Remove the passkey of any device you lost: it's on the same page.

After five wrong codes you have to wait 15 minutes. If you've lost the code as well, ask whoever runs the app for a new setup link.

If you ever sign in without having a recovery code, the app asks you to make one first.

## When it locks

| What                 | When                                                           |
| -------------------- | -------------------------------------------------------------- |
| The app locks        | After an hour without a tap, click, scroll wheel or key press  |
| You sign in again    | 24 hours after signing in, however much you use it             |
| You confirm it's you | Before you add or remove a passkey or make a new recovery code |

You confirm with your passkey, unless you used it in the last five minutes.

When the app locks, it hides your figures and asks for your passkey. Using one tab keeps the others open. Without a connection, a locked app stays locked until you're back online.

## Signing out

The button beside your name signs you out on that device. On a phone, or with the menu folded, use **Settings → Data & Account → Sign out**. **Sign out all** beside it does it everywhere. Each of them deletes the offline copies saved on the device you're using. Copies are also deleted when someone else signs in there.

## On a phone, and as an installed app

- **On an iPhone**, the installed app and Safari are signed in separately, but use the same passkey. A setup link opens in Safari, so finish there, then open the installed app and sign in.
- **On a Mac**, an app installed from Chrome can't use passkeys saved in Apple Passwords. Use a normal Chrome tab, or open the app in Safari and choose **Add to Dock**. A passkey saved in Google Password Manager is another way.
- **On another device**, choose the option to use a phone or tablet when your browser offers it, and scan the code with the phone that has your passkey.

## What's recorded

The app notes when you sign in or out, wrong recovery codes, and changes to your passkeys and recovery code, with the time, the network address and the browser. These records are kept for 180 days. See [Privacy and security](privacy-and-security).
