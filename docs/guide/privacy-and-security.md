---
title: Privacy and security
category: Your data
order: 5
summary: What is stored, what leaves the app and what it can never do.
routes:
covers: src/lib/security/, src/lib/experiments/, src/lib/telemetry/, src/components/telemetry/, src/app/api/telemetry/, src/proxy.ts, src/lib/auth/, src/lib/tenant.ts, src/lib/workspace/, src/lib/access/, src/lib/behaviour/, src/components/features/behaviour/, src/app/admin/, src/app/(legal)/
---

## What the app can't do

It can't move money, trade, change your accounts or see your bank password. Access through Plaid and SnapTrade is for reading.

## Where your data is kept

In the app's own database. Bank access keys are encrypted before they're stored. The demo is a separate workspace with sample data.

To stop abuse, the app also counts how many requests come from one network address, and how many questions you ask the cloud assistant in a day. It keeps only the count, under a scrambled key, and clears it once a day.

## What gets deleted

- **Unlinking a bank** deletes its accounts, balances and transactions from the app.
- **Unlinking a brokerage** deletes its accounts, holdings, activity and history, and the [performance](portfolio) figures worked out from them. If another brokerage is still linked, performance is worked out again from that one. History of an account that a brokerage had already stopped listing stays until no brokerage is linked.
- **Closing your workspace** deletes all of it. See below.
- **Deleting your account**, if you share the owner's workspace, deletes your part and leaves the shared data. See [Leaving](#leaving).
- **Being removed from the team** disconnects your banks at once and deletes the rest [30 days later](#leaving).

Backups made earlier still hold what was in them.

### Closing your workspace

Go to **Settings → Data & Account**, type `close`, press **Close workspace** and [confirm it's you](signing-in#confirming-its-you). [Export your data](#taking-your-data-with-you) first if you want a copy, because this can't be undone. The app then:

1. Disconnects every bank and brokerage. If one doesn't confirm, your data is still deleted and the app tells you which one, so you can remove access in its own settings. The app also tries banks again every day until they confirm.
2. Deletes everything in the workspace: accounts, transactions, holdings, budgets, goals and settings.
3. Deletes your passkeys, recovery code, sign-in records, usage records and [habits](habits), and ends your access.

You'd need a new [setup link](signing-in#the-first-time) to come back, and would start with an empty workspace.

If people share the owner's workspace, only the owner can close it. It then goes for everyone, along with everyone's usage records, but the others keep their own sign-in and habits. They can [delete their own account](#leaving) instead.

What stays: your email address in the list of who was given access, and anything outside services already received. That includes a portfolio you registered with Vala-Fi for [monitoring](supply-chain), which the app can't delete there.

## Who can see it

Signing in takes a [passkey](signing-in) and an email address that the owner has given access. The app stores the public half of your passkey, which can check a sign-in but not make one. Your recovery code is stored in a form that can't be read back.

People listed in the app's `ADMIN_EMAILS` setting share the owner's workspace, which suits a partner. Anyone added on the **Team** page gets their own empty workspace. They can't see the owner's finances, and the owner can't see theirs in the app.

Linking a bank, downloading your data and other sensitive actions [ask for your passkey again](signing-in#confirming-its-you). Copies kept on your device to read offline are encrypted, and [only your passkey opens them](signing-in#offline-copies).

The Team page is under **Admin**, which only appears for people with a role that opens it:

| Role    | Can do                                                                                  |
| ------- | --------------------------------------------------------------------------------------- |
| Member  | Use the app in their own workspace                                                      |
| Analyst | Also open Admin and see how the app is used, with groups of under 5 people hidden       |
| Admin   | Also see small groups, run experiments, and add, change and remove members and analysts |
| Owner   | Also add, change and remove admins and other owners                                     |

Adding someone doesn't send them anything. The Team page shows you a [setup link](signing-in#the-first-time) to pass on yourself, which works once, within 24 hours. Whoever opens it gets into the account, so send it privately. If it runs out, press **Get setup link** for a new one. Nobody can make a link for an account that already has a passkey or linked accounts, and only the owner can make one for someone who shares the owner's workspace. Removing someone signs them out and disconnects their banks straight away. [Their data follows 30 days later](#leaving). Every change is listed on the Team page. Whoever runs the app can still reach its database directly.

## Leaving

- **You have your own workspace, or you're the owner.** [Close it](#closing-your-workspace).
- **You share the owner's workspace.** Under **Settings → Data & Account**, type `delete` and press **Delete my account**. Your passkeys, recovery code, sign-in records, usage records and [habits](habits) are deleted at once. The accounts and transactions stay, because they're the owner's too.
- **You're removed from the Team page.** You're signed out and your banks are disconnected at once. Everything else is deleted 30 days later. If you're added back before then, you find your history as it was. Link your banks again, and they carry on from there without counting anything twice.

The list of changes on the Team page keeps your email address and when you were added and left.
If the bank service can't be reached when a bank is unlinked or disconnected, the app tries again every day until it confirms. Nothing is collected in the meantime.

You can also take away the app's permission at your bank or at Plaid. The bank is then disconnected here, and what was already collected stays until you unlink it.

## What leaves it

The services listed in [Where data comes from](data-sources) receive what they need to answer. If you turn on [notifications](notifications), the company that makes your browser passes them on, encrypted so that it can't read them. The assistant sends nothing out unless you choose the [cloud model](assistant#where-your-data-goes).

## Usage tracking

The app can record how you use it, to help improve it. **It's off until you turn it on.** Each person decides for themselves, even when two people share a workspace.

You're asked once, at the top of the page. To change your mind, go to **Settings → Data & Account → Usage tracking**. There you can also:

- See exactly what's recorded, and who receives it
- Download your records, along with each choice you made
- Delete them

**What it records:**

- **Pages:** the kind of page you open, how long you actively use it, roughly how far you scroll, and how fast it loads.
- **Features:** which buttons and panels you use or see, such as "Add a category cap", and whether you finish a form or leave it.
- **Problems:** errors, and clicks where nothing happens.
- **Device:** whether you're on a phone, a tablet or a computer.
- **Versions:** which version you saw, while the app is trying two versions of something.

It never records amounts, merchants, holdings, account names or anything you type, and it never records your screen. Your records carry a random ID, not your name or email. Nothing is saved on your device: closing the tab forgets anything that hasn't been sent.

**What it's for:** improving the app. That can include showing some people a new version of something, such as ideas in the savings goal form, to see whether it works better. It can also include suggesting a feature you haven't used, which you'd see on the [dashboard](dashboard#new-to-you). If tracking is off, you get no such tips, and you keep the usual version of everything else until a new one is ready for everyone.

**Where it goes:** the app's own database, for 180 days. If the person running the app has set up its analytics system, a copy goes there too, for the same time and under the same random ID. On Vercel, which hosts the app, Vercel's page view and speed tools receive page types too. The person running the app can also send a copy to PostHog.

**Who looks at it:** people with a role that opens Admin, on the **Behaviour** pages. These show totals: how many people use something or are here right now, where they stop, whether they come back, and how many may stop coming. They never show one person's records, a name or an email address. They also have a mode with made-up people, for testing.

**Turning it off** stops it at once in every tab of the browser you're using. A tab open on another device stops the next time it tries to send something.

**Deleting** removes your records and gives you a new random ID. Records in the app's analytics system are deleted the next time the app reaches it, usually within a minute and at most a day later if it's running. What it knows about who is here now is forgotten after 30 quiet minutes, messages still in its queue expire within 7 days, and daily totals with no IDs in them are kept. Copies already sent to Vercel or PostHog stay there, but nothing links them to you any more. Records from before December 2026 were kept for the whole workspace, so deleting removes those for everyone who shares it.

If the app starts to record something new, tracking stops until you agree again. Pages you can open without signing in, and the demo, don't record anything.

## Habits

The [Habits](habits) page can note how you invest and keep a journal of your decisions. It's separate from usage tracking, off until you turn it on, and shown to nobody but you. It isn't sent to the analytics system, Vercel's page view tools or PostHog.

Like everything else here, it's kept in the app's database, which whoever runs the app can reach directly.

## Sign-in records

The app notes when you sign in or out, confirm it's you or download your data, wrong recovery codes, and changes to your passkeys and recovery code. Each record has the time, your network (IP) address and which browser you used. They help to spot someone else using your account, are kept for 180 days, and have nothing to do with usage tracking, so they can't be switched off. Your latest ones are under **Settings → Security**.

When you sign in, the app leaves a small mark (a cookie) in that browser, so it can tell a new one from one you've used before. It can't be used to sign in.

## Taking your data with you

**Settings → Data & Account** exports transactions as CSV and other data as JSON, after you [confirm it's you](signing-in#confirming-its-you). [Habits](habits) has its own download, because others may share your workspace.

See also the [privacy policy](/privacy) and [security overview](/security).
