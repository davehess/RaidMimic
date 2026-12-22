---
paths:
  - "web/**"
---

# Web rules

Next.js 14 App Router with Supabase Auth (Discord). Two sign-in gates: guild membership, then role (`wolfpack_roles`, synced by the
bot). Sessions use the `@supabase/ssr` cookies, refreshed in `middleware.ts`. Also read `react-next-rules` for performance work, and
`.claude/rules/database.md` before changing a query.

## Look
- Standard: `docs/DESIGN-theming.md` §8. Every colour, size and space comes from `web/app/tokens.css` and `web/components/ui` (beta only until the design
  preview graduates). No new
  hex, no new `text-[Npx]`. Sans text with `tabular-nums` numbers; list + detail panes; stacked cards on a phone.
- Colour carries meaning: accent = primary action and current nav; green / red / gold / orange = status. Grey text at least 4.5:1.
  Nothing under 11 px.
- One of each thing: check that no page already does the job before adding one. If a control needs explaining, change the control.
- The Mimic logo heads Raid Mimic surfaces; the whole wolf heads wolfpack.quest.
- **`frontend-design` wins over `impeccable`** where they disagree. Use impeccable's detectors freely. Never run `/impeccable init`: it
  writes competing root docs.

## Every page names itself
- Export `metadata` or `generateMetadata` (title and one-sentence description) **and** add the route to `web/lib/pageMeta.ts`. Discord
  never reads the page; the middleware serves crawlers `/api/embed-meta`. A route that needs a database read to name itself goes in
  `lookupFor` and `web/lib/pageMetaData.ts`.
- The root layout pins no `openGraph` title, description or url.
- **Metadata is public.** Only what a signed-out visitor may see: page name, game-catalog name, a number in the URL, a fixed status.
  Never member text, character names from the database, notes, logs or parse details. `test/page-metadata.test.js` enforces all this.

## Patterns
- Officer lists with row actions: a client component with optimistic `useState` + `useTransition`, server actions in `actions.ts`, no
  `router.refresh()` after a toggle.
- `web/lib/aiMethodology.ts` quotes `CLAUDE.md` word for word for https://wolfpack.quest/ai. Change a quoted phrase and
  `test/ai-methodology.test.js` fails until both match.
