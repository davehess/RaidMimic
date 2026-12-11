#pragma once
// Uploads a `#export <accountname>` snapshot to the Vanguard Planeswalker
// importer (the allaclone app's public /upload form at
// https://vg.southerncodeworks.com/upload). The form needs no credentials
// -- `account_name` names the target EQEmu account server-side -- so no
// login/password is embedded in this plugin.
//
// Flow (worker thread, so the game never stalls on the network):
//   GET  /upload          -> scrape the Laravel CSRF `_token` (session cookie
//                            is kept by WinINet's session handling)
//   POST /upload          -> multipart: _token, account_name,
//                            character_export (.txt), spellbook_export (.txt),
//                            popflags_export (.txt, captured #popflags 1-5
//                            lines), keys_export (.txt, captured /keys lines)
//   success is the redirect landing page containing "awaiting GM review";
//   rejections (character name already exists in Vanguard, migration record
//   already exists, account not found/revoked/suspended, ...) are scraped
//   from the form's error list and relayed to the player verbatim.
// PollUpload() (game thread, from the DrawWindows detour) prints the result.
#include <string>

namespace QuarmCharExporter {

bool StartUpload(std::string account_name, std::string character_text, std::string spellbook_text,
                 std::string popflags_text, std::string keys_text, std::string character_filename,
                 std::string spellbook_filename, std::string popflags_filename, std::string keys_filename);
void PollUpload();

}  // namespace QuarmCharExporter
