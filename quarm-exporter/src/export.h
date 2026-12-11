#pragma once
// QuarmChar-Exporter -- standalone exporter using the /outputfile (quarmy) format as its own
// TAKP .asi, driven by the chat command `#export` instead of `/outputfile`.
//   * Client-side sections (character, full inventory, all currency, keys
//     found in inventory, ALL skills with levels, ALL AAs, the spellbook,
//     client flag fields) are
//     snapshotted straight from the TAKP GAMECHARINFO / ActorInfo structs,
//     exactly like the quarmy export -- but complete, where the original only
//     exported the 12 tradeskills and non-zero AAs.
//   * Server-side state is not present in the TAKP client, so a plain
//     `#export` also sends Quarm's `#popflags 1`, then 2, ... 5 (hidden local
//     echo, like the /showlootlockouts trick), capturing each tier's chat reply
//     in sequence, and then runs the client's `/keys` command capturing its
//     tell-the-player-keys output -- the authoritative key list, including
//     server-side keyring keys that never exist as inventory items.
//     `#export local` skips all of it.
namespace QuarmCharExporter {

// Installs the InterpretCommand / AddOutputText / DrawWindows detours.
// Safe to load alongside other TAKP mods: hooks chain through the copied original bytes
// (the same trick the hook wrapper uses for already-hooked functions), so
// whichever .asi loaded last sees the other's hook as its "original".
// Returns true if the hooks were installed by this call.
bool InstallHooks();

}  // namespace QuarmCharExporter
