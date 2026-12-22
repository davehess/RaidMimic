---
paths:
  - ".github/workflows/**"
  - "apps/mimic/package.json"
  - "packages/wolfpack-logsync/package.json"
  - "web/vercel.json"
  - "web/lib/roadmapData.ts"
---

# Release rules

## Mimic channels
| Channel | Ships from | Version and feed |
|---|---|---|
| Windows stable | `main` | `X.Y.Z`, `latest.yml` |
| Windows beta | `beta` | `X.Y.Z-beta.N`, `beta.yml` |
| Windows alpha | `alpha`, quiet since the overlay builder moved to beta (DECISIONS §367) | `<park>-alpha.<run>`, `alpha.yml`, one rolling release `mimic-alpha` |
| Windows 7 | follows `beta` | `<beta>-win7.<run>`, `win7.yml`, one rolling release `mimic-win7`, Electron 22 + Node 16 |
| Linux / Steam Deck | follows each Windows cut | `<base>-linux.<run>`, `linux.yml` |

- **Any push to `beta` touching `apps/mimic/**` `packages/wolfpack-logsync/**` or `web/local/**` builds a beta.** `apps/mimic/package.json` stays parked
  at the line's target; the workflow adds `-beta.N`. A feature set takes a minor bump, fixes a patch.
- **After a stable cut, park beta above it at once.** A park at or below stable makes betas sort under it and the updater stops offering
  them.
- **All releases share one GitHub feed capped at 10 entries.** Beta clients read it, so Linux builds are pruned
  (`prune-linux-releases.yml`) and alpha and Windows 7 use one rolling release. Never let another channel fill it.
- Anything that picks "the newest prerelease" as the beta must require a `-beta.N` tag.
- Agent and Mimic work lands on `beta`, never on `alpha`, unless the guild lead reopens alpha.
- Linux code is guarded by `process.platform === 'linux'`. Cherry-pick a feature to `beta`; never merge the Deck branch.
- Leaving the alpha is a version downgrade, which `_applyUpdaterChannel` allows.

## Release text
- Windows builds are signed with an individual certificate that names a person. Write "verified publisher"; never show the name in text or a
  screenshot.
- **Every Mimic or agent commit that ships carries `<!--player-notes-->…<!--/player-notes-->`.** The release text is the newest block in
  the push, or the newest non-`sync:` commit title. #mimic-releases reposts what is above the `---`.
- Write it for a raider on a phone: one `- ` line per item, no code names or library names. EverQuest terms are fine.
- A stable cut repeats the `Fixes FB-n` lines it graduates. A wrong body can only be repaired on GitHub.
- **The guild lead names releases.** Propose; otherwise use the plain version.
- Every user-facing change adds to the top of `web/lib/roadmapData.ts` (with a `web/package.json` bump): version pill, one headline,
  plain bullets, bug fixes last.

## Branch sync
- `sync-beta.yml` merges `main` into `beta` on every push; `sync-alpha.yml` does the same for `alpha`. Beta wins only on the two parked
  `package.json` versions. Any other conflict fails loudly: resolve it by hand.
- **A commit on `main` that touches `.github/workflows/` breaks the sync**, and every later one. Do not count on an alert. Merge `main` into `beta` and
  `beta` into `alpha` by hand in the same sitting, then check the next sync run.
- **Never merge `beta` into `main` as a branch.** Graduate files or commits.
- A workflow runs only if its file exists on the branch being pushed. Declaring the branch is not enough.
- Re-syncing beta by reset is safe only when every beta build is reachable through its tag. Check, then `--force-with-lease`.

## Vercel (Hobby plan)
- 100 deployments a day and 10 GB of stored builds. Only `main` and `beta` build (`git.deploymentEnabled` in `web/vercel.json`). A new
  branch there costs one per push.
- `ignoreCommand` compares only the push's LAST commit. Make the web commit the last one, or push it alone.
- `web/vercel.json` rejects unknown keys. Never add a `comment`.
- https://b.wolfpack.quest is a Preview domain pinned to the `beta` Git branch. Environment variables must be enabled for Preview as well as
  Production. Supabase's redirect list must contain it, or sign-in silently lands on production. It needs no second Discord app.
- `NEXT_PUBLIC_IS_BETA` is set at build time from the branch. The beta site's `noindex` must stay.
