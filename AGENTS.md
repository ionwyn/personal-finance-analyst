<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## User guides must stay current

The pages at `/docs` are built from `docs/guide/*.md`. Updating them is part of every change, without being asked.

- When you change what a user sees or can do, how a figure is worked out, or where data comes from, edit the matching guide in the same change. Each guide lists its code under `covers`.
- A new page under `src/app/app` needs a guide: add its URL to the guide's `routes`, or write a new one with `title`, `category`, `order`, `summary`, `routes` and `covers`.
- Write for someone using the app, in plain words: what it does, what you can do, how it works, where the data comes from, and its limits. State only what the code does.
- Pictures go in `public/docs` and use demo data only. This repository is public.
- `npm test` checks coverage and links, and the Docs check on pull requests flags code that changed without its guide. Neither can tell whether the words are right, so read the guide you touched.
