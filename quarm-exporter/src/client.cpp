// Minimal TAKP client glue ripped from (MIT, see ../LICENSE).
// See client.h for provenance of each address/behaviour.
#include "client.h"

#include <cstdarg>
#include <cstdio>
#include <regex>

#include "memory.h"

namespace QuarmCharExporter {
namespace Client {

QuarmCharExporter::GameStructures::Entity *get_self() {
  return *reinterpret_cast<QuarmCharExporter::GameStructures::Entity **>(0x7F94CC);
}

QuarmCharExporter::GameStructures::GAMECHARINFO *get_char_info() {
  return reinterpret_cast<QuarmCharExporter::GameStructures::GAMECHARINFO *>(*reinterpret_cast<int *>(0x7F94E8));
}

QuarmCharExporter::GameStructures::GameClass *get_game() {
  return *reinterpret_cast<QuarmCharExporter::GameStructures::GameClass **>(0x00809478);
}

bool is_in_game() {
  auto *game = get_game();
  return game && game->game_state == GAMESTATE_INGAME;
}

void print_chat(const char *format, ...) {
  if (!is_in_game()) return;
  char buffer[512];
  va_list argptr;
  va_start(argptr, format);
  vsnprintf(buffer, sizeof(buffer) - 1, format, argptr);
  va_end(argptr);
  buffer[sizeof(buffer) - 1] = '\0';
  get_game()->dsp_chat(buffer, 0, true);
}

// QuarmCharExporter::Game::do_say(true, data): NOPs out the local echo for one send, then restores.
void do_say_hidden(const char *text) {
  auto *self = get_self();
  if (!self || !text) return;
  BYTE orig[kHideSayEchoPatchSize] = {0};
  mem::set(kHideSayEchoPatch, 0x90, kHideSayEchoPatchSize, orig);
  reinterpret_cast<int(__cdecl *)(QuarmCharExporter::GameStructures::Entity *, const char *)>(kFnDoSay)(self, text);
  mem::copy(kHideSayEchoPatch, orig, kHideSayEchoPatchSize);  // unconditional restore, as in the original
}

std::string get_host_tag() {
  // Client GetUIIniFilename() -> "..._<host>.ini"; take the tag after the last '_'.
  const char *ui_ini_file = reinterpret_cast<const char *(__cdecl *)(void)>(0x00437481)();
  if (ui_ini_file && ui_ini_file[0]) {
    std::string ini_file = std::string(ui_ini_file);
    std::regex pattern(".*_([^_]+)\\.ini$");
    std::smatch matches;
    if (std::regex_search(ini_file, matches, pattern) && matches.size() > 1) return "_" + matches[1].str();
  }
  return "";
}

QuarmCharExporter::GameStructures::SPELLMGR *get_spell_mgr() {
  return *reinterpret_cast<QuarmCharExporter::GameStructures::SPELLMGR **>(0x805CB0);
}

int get_spell_level(int spell_id) {
  auto *char_info = get_char_info();
  const auto *spell_mgr = get_spell_mgr();
  if (spell_id < 1 || spell_id >= GAME_NUM_SPELLS || !spell_mgr || !char_info) return -1;
  const auto *spell = spell_mgr->Spells[spell_id];
  if (!spell) return -1;
  return spell->ClassLevel[char_info->Class];
}

const char *get_spell_name(int spell_id) {
  const auto *spell_mgr = get_spell_mgr();
  if (spell_id < 1 || spell_id >= GAME_NUM_SPELLS || !spell_mgr) return nullptr;
  const auto *spell = spell_mgr->Spells[spell_id];
  if (!spell) return nullptr;
  return spell->Name;
}

std::string get_player_guild_name(short guild_id) {
  if (guild_id < 0) return "";  // unguilded: do not hand -1 to the client lookup
  const char *desc = reinterpret_cast<const char *(*)(short)>(0x0054c7e1)(guild_id);
  return desc ? std::string(desc) : std::string();
}

int get_num_total_bank_slots() {
  // game.dll expanded-bank sanity check.
  if (sizeof(QuarmCharExporter::GameStructures::GAMECHARINFO) != 0x21a4) return GAME_NUM_INVENTORY_BANK_SLOTS;
  int total_number = *reinterpret_cast<int *>(0x4ce985);
  int char_info_size = *reinterpret_cast<int *>(0x40b037);
  if (total_number == 60 && char_info_size == static_cast<int>(sizeof(QuarmCharExporter::GameStructures::GAMECHARINFO)))
    return 60;
  return GAME_NUM_INVENTORY_BANK_SLOTS;
}

int get_num_personal_bank_slots() {
  if (get_num_total_bank_slots() == 60) return 30;
  return GAME_NUM_INVENTORY_BANK_SLOTS;
}

}  // namespace Client
}  // namespace QuarmCharExporter
