# QuarmChar-Exporter

A standalone TAKP `.asi` that exports your character in the `quarmy`-style
`/outputfile` format, driven by **`#export`**,
and extended to grab everything `/outputfile` misses:

| Data | Plain `/outputfile quarmy` | QuarmChar-Exporter `#export` |
| --- | --- | --- |
| Character header (name/level/class/race/deity/guild/base stats) | ✔ | ✔ |
| Full inventory (equipped, bags, cursor, bank + shared bank, coin totals) | ✔ | ✔ |
| **All currency** | merged copper row per location | **per-denomination Platinum/Gold/Silver/Copper + TotalCopper for General / Held / Bank** |
| **Keys** | buried in the inventory dump | **dedicated Keys section** (item-type key/lockpick matches + name fallback, with location) **plus the client's own `/keys` output capture** (authoritative incl. server-side keyring keys) |
| **Skills** | 12 tradeskills only | **every skill and its level** (all 74, with names) |
| **AAs** | only non-zero ranks | **all 228 rows** (0 = untrained) |
| **Spellbook** | separate `/outputfile spellbook` file | **included in the same export** (index, spell id, class level, name) |
| **Flags** | — | client expansion/AA flag fields **plus Quarm's `#popflags 1`–`5` server replies**, captured tier by tier, live |
| Tamper checksum | CRC32 row | ✔ (same convention) |

Target client is the **legacy TAKP client** (the Quarm client) — all
hard-coded addresses/structs are the TAKP client's own tables. It is **not**
a Titanium build.

## Usage

Drop `QuarmChar-Exporter.asi` next to `eqgame.exe` (alongside other TAKP mods —
the hooks chain, so load order does not matter), then in
game:

```text
#export                 full export + asks the server (#popflags 1-5, then /keys)
#export <account>       same, plus upload to the Vanguard importer for that account
#export local           full client-side export only, written immediately
#export local <name>    same, but write <name>.txt instead of <Char>-Export.txt
#export help            print usage in chat
```

### Uploading to the Vanguard importer

`#export <account_name>` (the argument is the **destination account name**,
not a filename anymore — use `#export local <name>` for a custom filename)
uploads to the Planeswalker importer at
`https://vg.southerncodeworks.com/upload` (the allaclone app's public form;
no credentials needed from the client, host/port are constants in
`src/upload.cpp`). The local rich export
file is still written exactly as before. The upload happens **after** the
`#popflags`/`/keys` captures finish, because it carries them; it sends a
server-shaped payload built from the same snapshot, because the importer
parser is strict:

- `character_export`: quarmy document — Character, inventory in old
  format-0 labels (its slot mapper keys on `Ear`/`Wrist`/`Fingers`),
  **including bank + shared-bank items and the `General-Coin`/`Bank-Coin`
  currency rows**, non-zero AAs, all 74 skills as 2-column rows, checksum.
- `spellbook_export`: standalone spellbook file (Index/SpellId/Level/Name).
- `popflags_export`: captured `#popflags 1`–`5` chat lines.
- `keys_export`: captured `/keys` lines (one key item name per line).

The submission lands in the GM review queue; nothing is imported until a GM
approves it. If the importer rejects it, the reason is relayed into chat —
e.g. *"Character name is already present in Vanguard, including possibly
deleted characters."*, *"A Planeswalker migration record already exists for
this source character."*, account not found/revoked/suspended, or the level
cap. Server import policy (in the srv01 app): bank + shared-bank items are
imported (shared bank replaced wholesale), carried+bank currency is imported,
spells are imported, skills are capped (tradeskills keep source values,
eligible skills raised to 100/cap), **alternate abilities are written as
actual `character_alternate_abilities` rows** (`aa_points_spent` = validated
spend, no unspent-point compensation), `#popflags` state is written as
qglobals (Quarm names plus the mapped Vanguard `pop_*` presence flags), and
`/keys` names are resolved to keyring rows.

`/export` works as an alias. Output lands in the game directory as
`<CharName>-Export<host-tag>.txt`, tab-separated like the quarmy format, in this
order: Character, Inventory, Currency, Keys, Skills (every skill's level),
AAs, Spellbook, client Flags, server `PopFlags1Line`…`PopFlags5Line` sections (the
`#popflags 1`…`5` replies), server `KeysLine`s (the `/keys` reply),
`Checksum`.

### How the server parts work

Quarm has no single flags dump: progression flags come from `#popflags <tier>`
run one tier at a time (`#popflags 1`, then `#popflags 2`, … `#popflags 5`),
and the TAKP client's `/keys` key list is likewise server/client state that
never appears in `GAMECHARINFO`, so no inventory-style dump can produce them.
`#export` therefore:

1. snapshots all client-side sections immediately,
2. sends `#popflags 1` with the local echo hidden (the same trick as
   `/showlootlockouts` uses) and records every chat line until ~2.5 s after
   the last one,
3. then sends `#popflags 2`, and so on through `#popflags 5`, capturing each
   tier into its own section,
4. runs `/keys` through the client's original command handler and records
   its reply the same way,
5. appends all captures and writes the file, announcing it in chat.

Trade-off to know: the six sequential captures take a while (roughly 15–30 s
total depending on reply sizes), and chat lines from other sources arriving
during a capture window are recorded too (each row keeps its channel number).
Set a macro with just `#export` and don't chat until it announces the file
is written.

`#export local` skips steps 2–4; the file notes that in place of the
captures, and the inventory-derived Keys section is still complete.

## Building

Windows (MSVC, `/MT` Win32 build):

```powershell
cmake -S . -B build-win -G "Visual Studio 17 2022" -A Win32
cmake --build build-win --config Release   # -> build-win/Release/QuarmChar-Exporter.asi
```

MinGW-w64 i686 (how the prebuilt `QuarmChar-Exporter.asi` was made):

```sh
cmake -S . -B build -DCMAKE_TOOLCHAIN_FILE=/path/to/mingw32-toolchain.cmake -DCMAKE_BUILD_TYPE=Release
cmake --build build                        # -> build/QuarmChar-Exporter.asi
```

Host unit tests for the pure helpers (CRC32, key-name heuristic, filename
sanitizing): `ctest --test-dir build` (native builds), or run
`build/quarmchar_exporter_util_tests.exe` under Wine for cross builds.

## Provenance

Client structures, hook plumbing, and the quarmy export format are adapted
from existing TAKP client code (MIT-licensed, see `LICENSE`; adaptations
noted in-file): `game_structures.h`, `vectors.h`, `hook_wrapper.*`,
`memory.*`, `instruction_length.h`, plus the `/outputfile quarmy` rendering
logic and address/command/chat-hook patterns.

Design choices:

- **Init path**: plain detours (`InterpretCommand` `0x54572f`, `AddOutputText`
  `0x4139A2`, `DrawWindows` `0x59E000`) installed from a worker thread, so it
  coexists with other TAKP mods in either load order. The module pins itself
  so the Miles loader can't unload it mid-session.
- **MinGW-friendly**: `<windows.h>` case, `<cstdint>` includes,
  `snprintf` instead of `<format>`, pattern-scan helpers stubbed (all
  addresses are hard-coded TAKP addresses), PE-header walk instead of psapi.
- No framework baggage: no settings UI, no named pipe, no options window. Just
  the command, the capture, and the file.

## Status

Built and unit-tested (CRC32 check vectors, key heuristic, sanitizers pass
on host and under Wine). The upload payload format was validated against
srv01's real `QuarmExportParser` and the multipart flow end-to-end against
the live importer (bogus account rejected with the expected reason, nothing
stored); srv01's importer was also patched to import carried+bank currency
(`character_currency` insert, backups `*.bak-currency-20261207`, image
rebuilt), to write actual alternate abilities instead of compensating
points, and to consume the `#popflags`/`/keys` captures as qglobals/keyring
rows (backups `*.bak-popflags-aa-20261207`). Note: after rebuilding the
allaclone php image, rebuild `allaclone-nginx` too — it copies `public/`
from the php image at build time, and a stale nginx image serves 404s for
the newly-hashed CSS assets. **Not yet smoke-tested in the TAKP client** — there
is no TAKP install in the build environment. First in-game test checklist:
type `#export <account>`, confirm the local `<Char>-Export.txt` appears with
all sections, the upload is accepted into the GM queue (or the rejection
reason appears in chat), the `#popflags 1`–`5`/`/keys` captures contain the
server replies, and other TAKP mods'
commands still work alongside it.
