#pragma once
// Minimal TAKP client glue ripped from (MIT, see ../LICENSE).
// Everything here is a hard-coded TAKP eqgame.exe address taken from the TAKP client layout:
//   game_addresses.h (Self pointer), game_functions.cpp (get_self,
//   get_char_info, is_in_game, print_chat, get_host_tag,
//   get_player_guild_name, get_num_*_bank_slots, do_say hide-local patch),
//   game_ui.h (pCXSTR / CXSTR layout used by the AddOutputText chat hook).
// This plugin targets the legacy TAKP client used by Project Quarm --
// the same client targets. It is NOT a Titanium build.
#include <windows.h>

#include <string>

#include "game_structures.h"

namespace QuarmCharExporter {
namespace Client {

// --- CXSTR (copied from the TAKP UI headers; layout must match the TAKP client) ---
struct pCXSTR {
  DWORD ReferenceCount;
  DWORD MaxLength;
  DWORD Length;
  BOOL Encoding;  // 0: ASCII, 1: Unicode
  PCRITICAL_SECTION pLock;
  CHAR Text[1];
};

struct CXSTR {
  CXSTR() { Data = nullptr; }
  explicit CXSTR(const char *data) {
    reinterpret_cast<void(__thiscall *)(const CXSTR *, const char *)>(0x575F30)(this, data);
  }
  explicit CXSTR(std::string data) {
    reinterpret_cast<void(__thiscall *)(const CXSTR *, const char *)>(0x575F30)(this, data.c_str());
  }
  void FreeRep() {
    if (Data) reinterpret_cast<void(__thiscall *)(const CXSTR *, pCXSTR *)>(0x575DC0)(this, Data);
    Data = nullptr;
  }
  char *CastToCharPtr() const {
    return reinterpret_cast<char *(__thiscall *)(const CXSTR *)>(0x577E80)(this);
  }
  operator std::string() const {
    const char *result = CastToCharPtr();
    return result ? std::string(result) : "";
  }
  pCXSTR *Data;
};

// --- Function addresses (TAKP eqgame.exe) ---
constexpr int kFnInterpretCmd = 0x54572f;   // Game::InterpretCommand (QuarmCharExporter::Game::GameInternal::fn_interpretcmd)
constexpr int kFnAddOutputText = 0x4139A2;  // CChatWnd::AddOutputText detour point (TAKP client callbacks)
constexpr int kFnDrawWindows = 0x59E000;    // per-frame UI draw (TAKP client callbacks)
constexpr int kFnDoSay = 0x4f8172;          // Game::DoSay (QuarmCharExporter::Game::GameInternal::do_say)
constexpr int kFnDspChat = 0x537f99;        // Game::dsp_chat (via GameClass::dsp_chat in game_structures.h)
constexpr int kHideSayEchoPatch = 0x538672; // 13 bytes NOPed by the hide-local say path
constexpr int kHideSayEchoPatchSize = 13;

// --- Accessors ---
QuarmCharExporter::GameStructures::GameClass *get_game();     // *(GameClass**)0x00809478
QuarmCharExporter::GameStructures::Entity *get_self();        // *(Entity**)0x7F94CC
QuarmCharExporter::GameStructures::GAMECHARINFO *get_char_info();  // *(GAMECHARINFO**)0x7F94E8
bool is_in_game();                               // gamestate == GAMESTATE_INGAME (5)
void print_chat(const char *format, ...);        // no-op outside game (queued outside game; we are only called in-game)
void do_say_hidden(const char *text);            // send a /say line without the local echo (hidden-echo say)
std::string get_host_tag();                      // "_<host>" suffix from the UI ini filename, or ""
std::string get_player_guild_name(short guild_id);
QuarmCharExporter::GameStructures::SPELLMGR *get_spell_mgr();       // *(SPELLMGR**)0x805CB0
int get_spell_level(int spell_id);                    // ClassLevel[self class], -1 if invalid
const char *get_spell_name(int spell_id);             // nullptr if invalid
int get_num_personal_bank_slots();
int get_num_total_bank_slots();

}  // namespace Client
}  // namespace QuarmCharExporter
