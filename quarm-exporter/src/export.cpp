// QuarmCharExporter exporter. The inventory/character rendering is ripped from
// OutputFile::export_quarmy() (MIT, see ../LICENSE) with the
// "new format" labels always on, plus the extra Keys / all-Skills / all-AAs /
// Flags sections requested for Quarm character snapshots. Server flags come
// from capturing Quarm's `#popflags 1`..`5` chat replies (see export.h).
#include "export.h"

#include <windows.h>

#include <array>
#include <atomic>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <memory>
#include <mutex>
#include <sstream>
#include <utility>
#include <vector>

#include "client.h"
#include "diagnostics.h"
#include "export_util.h"
#include "game_structures.h"
#include "hook_wrapper.h"
#include "string_util.h"
#include "upload.h"

using QuarmCharExporter::GameEnums::EquipSlot::EquipSlot;
using QuarmCharExporter::GameStructures::GAMEITEMINFO;

namespace QuarmCharExporter {
namespace {

struct ChatWnd;  // only ever passed through to the client

// ---------------------------------------------------------------------------
// Hook plumbing (the hook wrapper; chained detours are supported by design)
// ---------------------------------------------------------------------------
std::unique_ptr<hook> g_hook_interpret_cmd;
std::unique_ptr<hook> g_hook_add_output_text;
std::unique_ptr<hook> g_hook_draw_windows;
std::atomic<bool> g_installed{false};

using InterpretCmdFn = void(__fastcall *)(int, int, QuarmCharExporter::GameStructures::Entity *, const char *);
using AddOutputTextFn = void(__fastcall *)(ChatWnd *, int, Client::CXSTR, short);
using DrawWindowsFn = int(__fastcall *)(int, int);

// Forward declarations (detours are defined further down; the capture poll
// needs to call back into the InterpretCommand trampoline for `/keys`).
void __fastcall InterpretCmdDetour(int, int, QuarmCharExporter::GameStructures::Entity *, const char *);

// ---------------------------------------------------------------------------
// Server-reply capture state: Quarm flags come from `#popflags 1` .. `#popflags 5`
// (one tier at a time, in order), then the client's `/keys` key list. Each
// phase captures until chat goes idle, then the next command is sent. There
// is no single `#flags` dump on Quarm -- the tiers must be queried separately.
// ---------------------------------------------------------------------------
constexpr int kNumServerPhases = 6;  // 0..4 = `#popflags 1`..`5`, 5 = `/keys`
constexpr const char *kPhaseSectionHeaders[kNumServerPhases] = {
    "PopFlags1Line", "PopFlags2Line", "PopFlags3Line", "PopFlags4Line", "PopFlags5Line", "KeysLine"};

struct CaptureState {
  bool active = false;
  int phase = 0;  // current phase index into kPhaseSectionHeaders
  ULONGLONG start_tick = 0;
  ULONGLONG idle_deadline = 0;  // advance/finalize this long after the last captured line
  ULONGLONG hard_deadline = 0;  // ...or at this absolute cap, whichever comes first
  std::string filename;
  std::string body;  // client-side sections, built before `#popflags 1` was sent
  std::array<std::vector<std::pair<short, std::string>>, kNumServerPhases> phase_lines;
  // Deferred importer upload (started at finalize, once captures exist).
  std::string account;
  std::string source_char;
  std::string upload_character_text;
  std::string upload_spellbook_text;
};
std::mutex g_capture_mutex;
CaptureState g_capture;

constexpr ULONGLONG kCaptureInitialWaitMs = 8000;  // phase 0: give the server time to answer tier 1
constexpr ULONGLONG kCapturePhaseWaitMs = 4000;    // later phases: initial wait for that tier's reply
constexpr ULONGLONG kCaptureIdleMs = 2500;         // advance/finalize after this much chat silence
constexpr ULONGLONG kCapturePhaseMaxMs = 12000;    // absolute cap per phase

// ---------------------------------------------------------------------------
// Inventory walk (mirrors the quarmy export traversal exactly)
// ---------------------------------------------------------------------------
struct WalkedItem {
  std::string location;
  GAMEITEMINFO *item;
};

std::string IDToEquipSlot(int equipSlot, bool new_format) {
  // IDToEquipSlot verbatim. The local rich file uses new_format=true;
  // the importer upload payload uses false (old collapsed Ear/Wrist/Fingers
  // labels), because srv01's VanguardSlotMapper maps equipment by those
  // labels and assigns pairs by row order.
  switch (equipSlot) {
    case EquipSlot::LeftEar: return new_format ? "Ear1" : "Ear";
    case EquipSlot::RightEar: return new_format ? "Ear2" : "Ear";
    case EquipSlot::Head: return "Head";
    case EquipSlot::Face: return "Face";
    case EquipSlot::Neck: return "Neck";
    case EquipSlot::Shoulder: return "Shoulders";
    case EquipSlot::Arms: return "Arms";
    case EquipSlot::Back: return "Back";
    case EquipSlot::LeftWrist: return new_format ? "Wrist1" : "Wrist";
    case EquipSlot::RightWrist: return new_format ? "Wrist2" : "Wrist";
    case EquipSlot::Range: return "Range";
    case EquipSlot::Hands: return "Hands";
    case EquipSlot::Primary: return "Primary";
    case EquipSlot::Secondary: return "Secondary";
    case EquipSlot::LeftFinger: return new_format ? "Finger1" : "Fingers";
    case EquipSlot::RightFinger: return new_format ? "Finger2" : "Fingers";
    case EquipSlot::Chest: return "Chest";
    case EquipSlot::Legs: return "Legs";
    case EquipSlot::Feet: return "Feet";
    case EquipSlot::Waist: return "Waist";
    case EquipSlot::Ammo: return "Ammo";
    default: return "Unknown";
  }
}

bool ItemIsContainer(GAMEITEMINFO *item) { return (item->Type == 1 && item->Container.Capacity > 0); }

WalkedItem *push_item(std::vector<WalkedItem> *items, const std::string &location, GAMEITEMINFO *item) {
  if (!items) return nullptr;  // upload-payload rendering does not collect items
  items->push_back({location, item});
  return &items->back();
}

// Renders the quarmy inventory block and records every live item pointer
// (equipped, bags + contents, cursor, personal bank, shared bank) so the Keys
// section can be derived from the exact same snapshot.
std::string RenderInventory(QuarmCharExporter::GameStructures::Entity *self, std::vector<WalkedItem> *items,
                            bool new_format = true) {
  const std::string t = "\t";
  const char *count_col_title = new_format ? "Count/Charges" : "Count";
  std::ostringstream oss;
  oss << "Location"
      << t << "Name"
      << t << "ID"
      << t << count_col_title
      << t << "Slots" << std::endl;

  for (size_t i = 0; i < GAME_NUM_INVENTORY_SLOTS; ++i) {
    GAMEITEMINFO *item = self->CharInfo->InventoryItem[i];
    if (item) {
      push_item(items, IDToEquipSlot(static_cast<int>(i), new_format), item);
      oss << IDToEquipSlot(static_cast<int>(i), new_format) << t << item->Name << t << item->ID << t
          << static_cast<int>(item->Common.StackCount) << t << 0 << std::endl;
    } else {
      oss << IDToEquipSlot(static_cast<int>(i), new_format) << t << "Empty"
          << t << 0 << t << 0 << t << 0 << std::endl;
    }
  }

  {  // Inventory pack slots
    for (size_t i = 0; i < GAME_NUM_INVENTORY_PACK_SLOTS; ++i) {
      GAMEITEMINFO *item = self->CharInfo->InventoryPackItem[i];
      std::string loc = "General" + std::to_string(i + 1);
      if (item) {
        push_item(items, loc, item);
        if (ItemIsContainer(item)) {
          int capacity = static_cast<int>(item->Container.Capacity);
          oss << loc << t << item->Name << t << item->ID << t << 1 << t << capacity << std::endl;
          for (int j = 0; j < capacity; ++j) {
            GAMEITEMINFO *bag_item = item->Container.Item[j];
            std::string bloc = loc + "-Slot" + std::to_string(j + 1);
            if (bag_item) {
              push_item(items, bloc, bag_item);
              oss << bloc << t << bag_item->Name << t << bag_item->ID << t
                  << static_cast<int>(bag_item->Common.StackCount) << t << 0 << std::endl;
            } else {
              oss << bloc << t << "Empty"
                  << t << 0 << t << 0 << t << 0 << std::endl;
            }
          }
        } else {
          oss << loc << t << item->Name << t << item->ID << t << static_cast<int>(item->Common.StackCount) << t << 0
              << std::endl;
        }
      } else {
        oss << loc << t << "Empty"
            << t << 0 << t << 0 << t << 0 << std::endl;
      }
    }
    ULONGLONG coin = static_cast<ULONGLONG>(self->CharInfo->Platinum) * 1000 +
                     static_cast<ULONGLONG>(self->CharInfo->Gold) * 100 +
                     static_cast<ULONGLONG>(self->CharInfo->Silver) * 10 + self->CharInfo->Copper;
    oss << "General-Coin"
        << t << "Currency"
        << t << 0 << t << coin << t << 0 << std::endl;
  }

  {  // Cursor item
    GAMEITEMINFO *item = self->CharInfo->CursorItem;
    if (item) {
      push_item(items, "Held", item);
      if (ItemIsContainer(item)) {
        int capacity = static_cast<int>(item->Container.Capacity);
        oss << "Held"
            << t << item->Name << t << item->ID << t << 1 << t << capacity << std::endl;
        for (int i = 0; i < capacity; ++i) {
          GAMEITEMINFO *bag_item = item->Container.Item[i];
          std::string bloc = "Held-Slot" + std::to_string(i + 1);
          if (bag_item) {
            push_item(items, bloc, bag_item);
            oss << bloc << t << bag_item->Name << t << bag_item->ID << t
                << static_cast<int>(bag_item->Common.StackCount) << t << 0 << std::endl;
          } else {
            oss << bloc << t << "Empty"
                << t << 0 << t << 0 << t << 0 << std::endl;
          }
        }
      } else {
        oss << "Held"
            << t << item->Name << t << item->ID << t << static_cast<int>(item->Common.StackCount) << t << 0
            << std::endl;
      }
    } else {
      ULONGLONG coin = static_cast<ULONGLONG>(self->CharInfo->CursorPlatinum) * 1000 +
                       static_cast<ULONGLONG>(self->CharInfo->CursorGold) * 100 +
                       static_cast<ULONGLONG>(self->CharInfo->CursorSilver) * 10 + self->CharInfo->CursorCopper;
      if (coin != 0)
        oss << "Held"
            << t << "Currency"
            << t << 0 << t << coin << t << 0 << std::endl;
      else
        oss << "Held"
            << t << "Empty"
            << t << 0 << t << 0 << t << 0 << std::endl;
    }
  }

  {  // Bank + shared bank
    int num_bank_slots = Client::get_num_personal_bank_slots();
    for (int i = 0; i < Client::get_num_total_bank_slots(); ++i) {
      GAMEITEMINFO *item = self->CharInfo->InventoryBankItem[i];
      const char *label = (i < num_bank_slots) ? "Bank" : "SharedBank";
      int slot = (i < num_bank_slots) ? (i + 1) : (i + 1 - num_bank_slots);
      std::string loc = std::string(label) + std::to_string(slot);
      if (item) {
        push_item(items, loc, item);
        if (ItemIsContainer(item)) {
          int capacity = static_cast<int>(item->Container.Capacity);
          oss << loc << t << item->Name << t << item->ID << t << 1 << t << capacity << std::endl;
          for (int j = 0; j < capacity; ++j) {
            GAMEITEMINFO *bag_item = item->Container.Item[j];
            std::string bloc = loc + "-Slot" + std::to_string(j + 1);
            if (bag_item) {
              push_item(items, bloc, bag_item);
              oss << bloc << t << bag_item->Name << t << bag_item->ID << t
                  << static_cast<int>(bag_item->Common.StackCount) << t << 0 << std::endl;
            } else {
              oss << bloc << t << "Empty"
                  << t << 0 << t << 0 << t << 0 << std::endl;
            }
          }
        } else {
          oss << loc << t << item->Name << t << item->ID << t << static_cast<int>(item->Common.StackCount) << t << 0
              << std::endl;
        }
      } else {
        oss << loc << t << "Empty"
            << t << 0 << t << 0 << t << 0 << std::endl;
      }
    }
    ULONGLONG coin = static_cast<ULONGLONG>(self->CharInfo->BankPlatinum) * 1000 +
                     static_cast<ULONGLONG>(self->CharInfo->BankGold) * 100 +
                     static_cast<ULONGLONG>(self->CharInfo->BankSilver) * 10 + self->CharInfo->BankCopper;
    oss << "Bank-Coin"
        << t << "Currency"
        << t << 0 << t << coin << t << 0 << std::endl;
  }
  return oss.str();
}

// ---------------------------------------------------------------------------
// Skill names, keyed by the SkillType enum (ids resolved by the compiler)
// ---------------------------------------------------------------------------
struct SkillName {
  int id;
  const char *name;
};
constexpr SkillName kSkillNames[] = {
    {QuarmCharExporter::GameEnums::Skill1HBlunt, "1HBlunt"},       {QuarmCharExporter::GameEnums::Skill1HSlashing, "1HSlashing"},
    {QuarmCharExporter::GameEnums::Skill2HBlunt, "2HBlunt"},       {QuarmCharExporter::GameEnums::Skill2HSlashing, "2HSlashing"},
    {QuarmCharExporter::GameEnums::SkillAbjuration, "Abjuration"}, {QuarmCharExporter::GameEnums::SkillAlteration, "Alteration"},
    {QuarmCharExporter::GameEnums::SkillApplyPoison, "ApplyPoison"}, {QuarmCharExporter::GameEnums::SkillArchery, "Archery"},
    {QuarmCharExporter::GameEnums::SkillBackstab, "Backstab"},     {QuarmCharExporter::GameEnums::SkillBindWound, "BindWound"},
    {QuarmCharExporter::GameEnums::SkillBash, "Bash"},             {QuarmCharExporter::GameEnums::SkillBlock, "Block"},
    {QuarmCharExporter::GameEnums::SkillBrassInstruments, "BrassInstruments"},
    {QuarmCharExporter::GameEnums::SkillChanneling, "Channeling"}, {QuarmCharExporter::GameEnums::SkillConjuration, "Conjuration"},
    {QuarmCharExporter::GameEnums::SkillDefense, "Defense"},       {QuarmCharExporter::GameEnums::SkillDisarm, "Disarm"},
    {QuarmCharExporter::GameEnums::SkillDisarmTraps, "DisarmTraps"}, {QuarmCharExporter::GameEnums::SkillDivination, "Divination"},
    {QuarmCharExporter::GameEnums::SkillDodge, "Dodge"},           {QuarmCharExporter::GameEnums::SkillDoubleAttack, "DoubleAttack"},
    {QuarmCharExporter::GameEnums::SkillDragonPunch, "DragonPunch"}, {QuarmCharExporter::GameEnums::SkillDualWield, "DualWield"},
    {QuarmCharExporter::GameEnums::SkillEagleStrike, "EagleStrike"}, {QuarmCharExporter::GameEnums::SkillEvocation, "Evocation"},
    {QuarmCharExporter::GameEnums::SkillFeignDeath, "FeignDeath"}, {QuarmCharExporter::GameEnums::SkillFlyingKick, "FlyingKick"},
    {QuarmCharExporter::GameEnums::SkillForage, "Forage"},         {QuarmCharExporter::GameEnums::SkillHandtoHand, "HandtoHand"},
    {QuarmCharExporter::GameEnums::SkillHide, "Hide"},             {QuarmCharExporter::GameEnums::SkillKick, "Kick"},
    {QuarmCharExporter::GameEnums::SkillMeditate, "Meditate"},     {QuarmCharExporter::GameEnums::SkillMend, "Mend"},
    {QuarmCharExporter::GameEnums::SkillOffense, "Offense"},       {QuarmCharExporter::GameEnums::SkillParry, "Parry"},
    {QuarmCharExporter::GameEnums::SkillPickLock, "PickLock"},     {QuarmCharExporter::GameEnums::Skill1HPiercing, "1HPiercing"},
    {QuarmCharExporter::GameEnums::SkillRiposte, "Riposte"},       {QuarmCharExporter::GameEnums::SkillRoundKick, "RoundKick"},
    {QuarmCharExporter::GameEnums::SkillSafeFall, "SafeFall"},     {QuarmCharExporter::GameEnums::SkillSenseHeading, "SenseHeading"},
    {QuarmCharExporter::GameEnums::SkillSinging, "Singing"},       {QuarmCharExporter::GameEnums::SkillSneak, "Sneak"},
    {QuarmCharExporter::GameEnums::SkillSpecializeAbjure, "SpecializeAbjure"},
    {QuarmCharExporter::GameEnums::SkillSpecializeAlteration, "SpecializeAlteration"},
    {QuarmCharExporter::GameEnums::SkillSpecializeConjuration, "SpecializeConjuration"},
    {QuarmCharExporter::GameEnums::SkillSpecializeDivination, "SpecializeDivination"},
    {QuarmCharExporter::GameEnums::SkillSpecializeEvocation, "SpecializeEvocation"},
    {QuarmCharExporter::GameEnums::SkillPickPockets, "PickPockets"},
    {QuarmCharExporter::GameEnums::SkillStringedInstruments, "StringedInstruments"},
    {QuarmCharExporter::GameEnums::SkillSwimming, "Swimming"},     {QuarmCharExporter::GameEnums::SkillThrowing, "Throwing"},
    {QuarmCharExporter::GameEnums::SkillTigerClaw, "TigerClaw"},   {QuarmCharExporter::GameEnums::SkillTracking, "Tracking"},
    {QuarmCharExporter::GameEnums::SkillWindInstruments, "WindInstruments"},
    {QuarmCharExporter::GameEnums::SkillFishing, "Fishing"},       {QuarmCharExporter::GameEnums::SkillMakePoison, "MakePoison"},
    {QuarmCharExporter::GameEnums::SkillTinkering, "Tinkering"},   {QuarmCharExporter::GameEnums::SkillResearch, "Research"},
    {QuarmCharExporter::GameEnums::SkillAlchemy, "Alchemy"},       {QuarmCharExporter::GameEnums::SkillBaking, "Baking"},
    {QuarmCharExporter::GameEnums::SkillTailoring, "Tailoring"},   {QuarmCharExporter::GameEnums::SkillSenseTraps, "SenseTraps"},
    {QuarmCharExporter::GameEnums::SkillBlacksmithing, "Blacksmithing"}, {QuarmCharExporter::GameEnums::SkillFletching, "Fletching"},
    {QuarmCharExporter::GameEnums::SkillBrewing, "Brewing"},       {QuarmCharExporter::GameEnums::SkillAlcoholTolerance, "AlcoholTolerance"},
    {QuarmCharExporter::GameEnums::SkillBegging, "Begging"},       {QuarmCharExporter::GameEnums::SkillJewelryMaking, "JewelryMaking"},
    {QuarmCharExporter::GameEnums::SkillPottery, "Pottery"},       {QuarmCharExporter::GameEnums::SkillPercussionInstruments, "PercussionInstruments"},
    {QuarmCharExporter::GameEnums::SkillIntimidation, "Intimidation"}, {QuarmCharExporter::GameEnums::SkillBerserking, "Berserking"},
    {QuarmCharExporter::GameEnums::SkillTaunt, "Taunt"},
};
static_assert(sizeof(kSkillNames) / sizeof(kSkillNames[0]) == 74,
              "kSkillNames must cover SkillType ids 0..73 (GAME_NUM_SKILLS); fix table or count");

const char *SkillNameFor(int id) {
  for (const auto &s : kSkillNames)
    if (s.id == id) return s.name;
  return "Unknown";
}

// True when [ptr, ptr+size) lies entirely in committed, readable memory.
// Used to validate ActorInfo before touching AAAbilities: a crash report
// showed a non-null but invalid ActorInfo pointer reaching the AA loop on
// the payload re-read (0x338(%eax,%ebx,1) fault), even though the first read
// for the rich file had succeeded moments earlier.
bool IsReadableRange(const void *ptr, size_t size) {
  if (!ptr || size == 0) return false;
  const uintptr_t begin = reinterpret_cast<uintptr_t>(ptr);
  uintptr_t addr = begin;
  const uintptr_t end = begin + size;
  while (addr < end) {
    MEMORY_BASIC_INFORMATION mbi{};
    if (VirtualQuery(reinterpret_cast<LPCVOID>(addr), &mbi, sizeof(mbi)) == 0) return false;
    if (mbi.State != MEM_COMMIT) return false;
    if ((mbi.Protect & PAGE_NOACCESS) || (mbi.Protect & PAGE_GUARD)) return false;
    const uintptr_t region_end = reinterpret_cast<uintptr_t>(mbi.BaseAddress) + mbi.RegionSize;
    addr = region_end > addr ? region_end : addr + 1;
  }
  return true;
}

// Reads all 228 AA ranks exactly once into a snapshot both the rich file and
// the upload payload are rendered from. If ActorInfo is missing/unreadable
// the snapshot is all-zero (and the player is told once, with the pointer).
std::array<BYTE, 228> SnapshotAARanks(QuarmCharExporter::GameStructures::Entity *self) {
  std::array<BYTE, 228> ranks{};
  ranks.fill(0);
  auto *actor_info = self ? self->ActorInfo : nullptr;
  constexpr size_t kAABytes = 0x338 + 228;  // offsetof(ActorInfo, AAAbilities) + 228
  if (actor_info && IsReadableRange(actor_info, kAABytes)) {
    std::memcpy(ranks.data(), actor_info->AAAbilities, ranks.size());
  } else if (actor_info) {
    static bool warned = false;
    if (!warned) {
      warned = true;
      Client::print_chat("QuarmChar-Exporter: ActorInfo unreadable (0x%p); AA ranks will export as 0. Please report this.",
                         reinterpret_cast<void *>(actor_info));
    }
  }
  return ranks;
}

// ---------------------------------------------------------------------------
// Client-side snapshot body (everything except the server #popflags lines)
// ---------------------------------------------------------------------------
// Section 1: Character (identical layout to the quarmy export section 1).
// Shared between the rich local file and the importer upload payload.
std::string BuildCharacterSection(QuarmCharExporter::GameStructures::Entity *self) {
  const std::string t = "\t";
  std::ostringstream oss;
  oss << "Character"
      << t << "Name"
      << t << "LastName"
      << t << "Level"
      << t << "Class"
      << t << "Race"
      << t << "Gender"
      << t << "Deity"
      << t << "Guild"
      << t << "GuildRank"
      << t << "BaseSTR"
      << t << "BaseSTA"
      << t << "BaseCHA"
      << t << "BaseDEX"
      << t << "BaseINT"
      << t << "BaseAGI"
      << t << "BaseWIS" << std::endl;
  std::string guild_name = Client::get_player_guild_name(self->GuildId);
  if (guild_name.empty()) guild_name = "None";
  oss << "Character" << t << self->CharInfo->Name << t << self->CharInfo->LastName << t << self->CharInfo->Level
      << t << static_cast<int>(self->CharInfo->Class) << t << self->CharInfo->Race << t << self->CharInfo->Gender
      << t << self->CharInfo->Deity << t << guild_name << t << static_cast<int>(self->CharInfo->GuildStatus) << t
      << self->CharInfo->BaseSTR << t << self->CharInfo->BaseSTA << t << self->CharInfo->BaseCHA << t
      << self->CharInfo->BaseDEX << t << self->CharInfo->BaseINT << t << self->CharInfo->BaseAGI << t
      << self->CharInfo->BaseWIS << std::endl;
  return oss.str();
}

// Spellbook section (export_spellbook layout verbatim): Index, SpellId,
// Level (spell's level for your class), Name. The upload payload sends this
// as the importer's separate `spellbook_export` file, which additionally
// drops rows whose level lookup failed (-1) because the importer parser
// requires digit-only numeric columns.
std::string BuildSpellbookSection(QuarmCharExporter::GameStructures::Entity *self, bool for_upload) {
  const std::string t = "\t";
  std::ostringstream oss;
  oss << "Index"
      << t << "SpellId"
      << t << "Level"
      << t << "Name" << std::endl;
  for (size_t i = 0; i < GAME_NUM_SPELL_BOOK_SPELLS; ++i) {
    WORD spell_id = self->CharInfo->SpellBook[i];
    if (!spell_id || spell_id == USHRT_MAX) continue;
    const int level = Client::get_spell_level(spell_id);
    if (for_upload && level < 0) continue;
    const char *name = Client::get_spell_name(spell_id);
    oss << i << t << spell_id << t << level << t << Util::sanitize_tsv_cell(name ? name : "Unknown") << std::endl;
  }
  return oss.str();
}

std::string BuildBody(QuarmCharExporter::GameStructures::Entity *self, const std::string &inventory_text,
                      const std::vector<WalkedItem> &items, const std::array<BYTE, 228> &aa_ranks) {
  const std::string t = "\t";
  std::ostringstream oss;
  oss << BuildCharacterSection(self);

  // Section 2: Inventory (quarmy layout, new-format labels)
  oss << inventory_text;

  // Section 2b: Currency, broken out per denomination and location so the
  // exact amounts can be transferred to another character. (the inventory
  // block only carries the merged copper totals as Currency rows; the raw
  // Platinum/Gold/Silver/Copper fields are in GAMECHARINFO at 0xB68/0xB78/0xB88.)
  oss << "Location"
      << t << "Platinum"
      << t << "Gold"
      << t << "Silver"
      << t << "Copper"
      << t << "TotalCopper" << std::endl;
  auto coin_row = [&](const char *loc, DWORD plat, DWORD gold, DWORD silver, DWORD copper) {
    ULONGLONG total = static_cast<ULONGLONG>(plat) * 1000 + static_cast<ULONGLONG>(gold) * 100 +
                      static_cast<ULONGLONG>(silver) * 10 + copper;
    oss << loc << t << plat << t << gold << t << silver << t << copper << t << total << std::endl;
  };
  coin_row("General", self->CharInfo->Platinum, self->CharInfo->Gold, self->CharInfo->Silver,
           self->CharInfo->Copper);
  coin_row("Held", self->CharInfo->CursorPlatinum, self->CharInfo->CursorGold, self->CharInfo->CursorSilver,
           self->CharInfo->CursorCopper);
  coin_row("Bank", self->CharInfo->BankPlatinum, self->CharInfo->BankGold, self->CharInfo->BankSilver,
           self->CharInfo->BankCopper);

  // Section 3: Keys -- every walked item whose TAKP item-use type is a key /
  // lock pick, plus a name-based fallback for keys typed as Misc.
  // ItemTypes (game_structures.h, from server common/item_data.h):
  //   ItemTypeLockPick=12, ItemTypeMisc=11, ItemTypeKey=33, ItemTypeKey2=39.
  // Common.Skill is only valid when Type==0 (Type 1 = container union).
  oss << "Location"
      << t << "Name"
      << t << "ID"
      << t << "Count/Charges"
      << t << "UseType"
      << t << "Match" << std::endl;
  for (const auto &w : items) {
    GAMEITEMINFO *item = w.item;
    const char *match = nullptr;
    int use_type = -1;
    if (item->Type == 0) {
      use_type = item->Common.Skill;
      if (item->Common.Skill == QuarmCharExporter::GameEnums::ItemTypeKey)
        match = "ItemTypeKey";
      else if (item->Common.Skill == QuarmCharExporter::GameEnums::ItemTypeKey2)
        match = "ItemTypeKey2";
      else if (item->Common.Skill == QuarmCharExporter::GameEnums::ItemTypeLockPick)
        match = "LockPick";
    }
    if (!match && Util::name_looks_like_key(item->Name)) match = "NameContainsKey";
    if (!match) continue;
    int count = (item->Type == 0) ? static_cast<int>(item->Common.StackCount) : 1;
    oss << w.location << t << item->Name << t << item->ID << t << count << t << use_type << t << match << std::endl;
  }

  // Section 4: EVERY skill and its level (the quarmy export only exported the
  // 12 tradeskills). Level is the raw WORD from CharInfo->Skills[i];
  // 255 = untrained (existing convention).
  oss << "SkillID"
      << t << "SkillName"
      << t << "Level" << std::endl;
  for (int i = 0; i < GAME_NUM_SKILLS; ++i)
    oss << i << t << SkillNameFor(i) << t << self->CharInfo->Skills[i] << std::endl;

  // Section 5: ALL AAs. Same 0..227 sweep as in the quarmy export (AAAbilities is BYTE[0xe3]
  // at ActorInfo+0x338; index 227 reads the first padding byte, exactly as
  // the quarmy export does), but every rank is emitted, including 0.
  oss << "AAIndex"
      << t << "Rank" << std::endl;
  for (int i = 0; i <= 227; ++i) oss << i << t << static_cast<int>(aa_ranks[i]) << std::endl;

  // Section 5b: Spellbook (export_spellbook layout; see BuildSpellbookSection)
  oss << BuildSpellbookSection(self, /*for_upload=*/false);

  // Section 6: client-visible flag fields. Server quest/global flags are NOT
  // in the TAKP client; those arrive via the captured `#popflags` output below.
  oss << "Flag"
      << t << "Value" << std::endl;
  const DWORD char_exp = self->CharInfo->Expansions;
  char hexbuf[32];
  std::snprintf(hexbuf, sizeof(hexbuf), "0x%02x", static_cast<unsigned>(char_exp & 0xFF));
  oss << "ExpansionsCharInfoHex" << t << hexbuf << std::endl;
  oss << "ExpansionsCharInfoDec" << t << char_exp << std::endl;
  oss << "ExpansionKunark" << t << ((char_exp & 0x01) ? 1 : 0) << std::endl;
  oss << "ExpansionVelious" << t << ((char_exp & 0x02) ? 1 : 0) << std::endl;
  oss << "ExpansionLuclin" << t << ((char_exp & 0x04) ? 1 : 0) << std::endl;
  oss << "ExpansionPlanesOfPower" << t << ((char_exp & 0x08) ? 1 : 0) << std::endl;
  // OP_ExpansionInfo globals (the TAKP client's era debug reads the same four).
  const int kun = (*reinterpret_cast<DWORD *>(0x007cf1e8) != 0) ? 1 : 0;
  const int vel = (*reinterpret_cast<DWORD *>(0x007cf1ec) != 0) ? 1 : 0;
  const int luc = (*reinterpret_cast<DWORD *>(0x007cf1f0) != 0) ? 1 : 0;
  const int pop = (*reinterpret_cast<DWORD *>(0x007cf1f4) != 0) ? 1 : 0;
  oss << "OPExpansionInfoKunark" << t << kun << std::endl;
  oss << "OPExpansionInfoVelious" << t << vel << std::endl;
  oss << "OPExpansionInfoLuclin" << t << luc << std::endl;
  oss << "OPExpansionInfoPlanesOfPower" << t << pop << std::endl;
  oss << "AlternateAdvancementExperience" << t << self->CharInfo->AlternateAdvancementExperience << std::endl;
  oss << "AlternateAdvancementUnspent" << t << self->CharInfo->AlternateAdvancementUnspent << std::endl;
  oss << "AlternateAdvancementShareOfExpPercent" << t
      << static_cast<int>(self->CharInfo->AlternateAdvancementShareOfExpPercent) << std::endl;
  oss << "AnonymousState" << t << static_cast<int>(self->CharInfo->AnonymousState) << std::endl;
  if (self->ActorInfo && IsReadableRange(self->ActorInfo, 0x338 + 228) && self->ActorInfo->ViewActor_ &&
      IsReadableRange(self->ActorInfo->ViewActor_, 0x10)) {
    std::snprintf(hexbuf, sizeof(hexbuf), "0x%08x", self->ActorInfo->ViewActor_->Flags);
    oss << "SelfViewActorFlags" << t << hexbuf << std::endl;
  } else {
    oss << "SelfViewActorFlags"
        << t << "unavailable" << std::endl;
  }
  return oss.str();
}

// ---------------------------------------------------------------------------
// Importer upload payloads (srv01 Planeswalker importer, POST /upload).
// The server parser (QuarmExportParser) is strict and stateful:
//   Character header+row, then Location inventory rows (OLD format-0
//   labels Ear/Wrist/Fingers -- its slot mapper keys on those), then
//   AAIndex rows (exactly 2 digit columns), then SkillID rows (exactly
//   2 digit columns: id, value), then a digit Checksum row, nothing after.
// Extra sections (Currency/Keys/all-Skills/Flags/#popflags captures) from
// the rich local file would break it, so the upload payload rebuilds a
// quarmy-shaped document from the same snapshot:
//   character + inventory (incl. bank + shared bank + General-Coin/Bank-Coin
//   rows, which the parser turns into carried/bank currency) + non-zero AAs
//   + all 74 skills. The spellbook goes as the separate spellbook_export
//   file the importer expects. Everything captured locally is still in the
//   rich local file; nothing the importer can consume is left out -- bank and
//   shared-bank items ride along in the inventory block exactly as the original export does.
// ---------------------------------------------------------------------------
struct UploadPayloads {
  std::string character_text;
  std::string spellbook_text;
};

UploadPayloads BuildUploadPayloads(QuarmCharExporter::GameStructures::Entity *self, const std::array<BYTE, 228> &aa_ranks) {
  Diag::SetStage("UploadPayloads.Character");
  const std::string t = "\t";
  std::ostringstream oss;
  oss << BuildCharacterSection(self);
  Diag::SetStage("UploadPayloads.Inventory");
  oss << RenderInventory(self, nullptr, /*new_format=*/false);

  Diag::SetStage("UploadPayloads.AA");
  oss << "AAIndex" << t << "Rank" << std::endl;
  for (int i = 0; i <= 227; ++i) {
    if (aa_ranks[i] > 0) oss << i << t << static_cast<int>(aa_ranks[i]) << std::endl;
  }

  // ALL skills with levels (2-column rows the parser requires). The server
  // preview excludes 255-sentinels/uncapped skills and caps the rest;
  // tradeskill values are preserved by the importer, eligible non-tradeskill
  // skills are raised to 100/cap by its policy.
  Diag::SetStage("UploadPayloads.Skills");
  oss << "SkillID" << t << "Value" << std::endl;
  for (int i = 0; i < GAME_NUM_SKILLS; ++i)
    oss << i << t << self->CharInfo->Skills[i] << std::endl;

  std::string content = oss.str();
  const uint32_t crc = Util::crc32(reinterpret_cast<const unsigned char *>(content.c_str()), content.size());
  content += "Checksum\t" + std::to_string(crc) + "\n";

  UploadPayloads payloads;
  payloads.character_text = std::move(content);
  Diag::SetStage("UploadPayloads.Spellbook");
  payloads.spellbook_text = BuildSpellbookSection(self, /*for_upload=*/true);
  Diag::SetStage("UploadPayloads.Done");
  return payloads;
}

// ---------------------------------------------------------------------------
// File output
// ---------------------------------------------------------------------------
bool WriteFile(const std::string &filename, const std::string &content) {
  std::ofstream file;
  file.open(filename, std::ios::out | std::ios::trunc);
  if (!file) return false;
  file << content;
  file.close();
  return !file.fail();
}

using ChatLines = std::vector<std::pair<short, std::string>>;

void AppendCapturedSection(std::ostringstream &oss, const char *line_header, const ChatLines *lines,
                           bool queried_server, const char *not_queried_note, const char *no_reply_note) {
  const std::string t = "\t";
  oss << line_header
      << t << "Channel"
      << t << "Text" << std::endl;
  if (!queried_server) {
    oss << 0 << t << -1 << t << not_queried_note << std::endl;
  } else if (!lines || lines->empty()) {
    oss << 0 << t << -1 << t << no_reply_note << std::endl;
  } else {
    int n = 1;
    for (const auto &line : *lines)
      oss << n++ << t << line.first << t << Util::sanitize_tsv_cell(line.second) << std::endl;
  }
}

// Appends the captured server reply sections -- #popflags tiers 1..5, then
// /keys (or the local-mode placeholders) -- then the CRC32 checksum row
// (quarmy convention) over everything before it.
std::string AppendServerRepliesAndChecksum(
    std::string content, const std::array<ChatLines, kNumServerPhases> *phase_lines, bool queried_server) {
  std::ostringstream oss;
  for (int i = 0; i < kNumServerPhases; ++i) {
    const ChatLines *lines = phase_lines ? &(*phase_lines)[i] : nullptr;
    if (i < 5) {  // `#popflags <tier>`
      const std::string not_queried = "(server #popflags " + std::to_string(i + 1) +
                                      " not queried; local export. Run #export without 'local' to capture them.)";
      const std::string no_reply = "(no #popflags " + std::to_string(i + 1) +
                                   " reply captured within the capture window)";
      AppendCapturedSection(oss, kPhaseSectionHeaders[i], lines, queried_server, not_queried.c_str(),
                            no_reply.c_str());
    } else {  // `/keys`
      AppendCapturedSection(oss, kPhaseSectionHeaders[i], lines, queried_server,
                            "(/keys not run; local export. The Keys section above lists keys found in inventory.)",
                            "(no /keys reply captured; /keys may have opened a window instead of printing to chat. "
                            "The Keys section above lists keys found in inventory.)");
    }
  }
  content += oss.str();
  const uint32_t crc = Util::crc32(reinterpret_cast<const unsigned char *>(content.c_str()), content.size());
  content += "Checksum\t" + std::to_string(crc) + "\n";
  return content;
}

// ---------------------------------------------------------------------------
// Capture lifecycle (always finalized on a game thread: chat/draw hooks)
// ---------------------------------------------------------------------------
void FinalizeCapture() {
  Diag::SetStage("FinalizeCapture");
  CaptureState cap;
  {
    std::lock_guard<std::mutex> lock(g_capture_mutex);
    if (!g_capture.active) return;
    cap = g_capture;
    g_capture.active = false;
    g_capture.phase_lines = {};
  }
  std::string content = AppendServerRepliesAndChecksum(cap.body, &cap.phase_lines, /*queried_server=*/true);
  size_t total_lines = 0;
  for (const auto &phase : cap.phase_lines) total_lines += phase.size();
  if (WriteFile(cap.filename, content)) {
    Client::print_chat("Export written to %s (%zu server line(s) captured: #popflags 1-5 + /keys)",
                       cap.filename.c_str(), total_lines);
  } else {
    Client::print_chat("Export FAILED to write %s", cap.filename.c_str());
  }

  // Deferred importer upload: only now do the #popflags / /keys captures
  // exist, and the importer consumes them (progression qglobals + keyring).
  if (!cap.account.empty()) {
    Diag::SetStage("FinalizeCapture.Upload");
    std::string popflags_text;
    for (int tier = 0; tier < 5; ++tier) {
      popflags_text += "#popflags " + std::to_string(tier + 1) + "\n";
      for (const auto &line : cap.phase_lines[tier]) popflags_text += Util::sanitize_tsv_cell(line.second) + "\n";
      popflags_text += "\n";
    }
    std::string keys_text;
    for (const auto &line : cap.phase_lines[5]) keys_text += Util::sanitize_tsv_cell(line.second) + "\n";

    std::string char_file = Util::sanitize_filename(cap.source_char);
    if (char_file.empty()) char_file = "character";
    if (StartUpload(cap.account, std::move(cap.upload_character_text), std::move(cap.upload_spellbook_text),
                    std::move(popflags_text), std::move(keys_text), char_file + "-Quarmy.txt",
                    char_file + "-Spellbook.txt", char_file + "-PopFlags.txt", char_file + "-Keys.txt")) {
      Client::print_chat("Uploading export to Vanguard importer for account '%s'...", cap.account.c_str());
    } else {
      Client::print_chat("QuarmChar-Exporter: an upload is already in progress; skipping upload for '%s'.",
                         cap.account.c_str());
    }
  }
}

// Runs the client's own `/keys` command through the original InterpretCommand
// (the ForwardCommand pattern), so its tell-the-player-keys output lands in
// chat where the AddOutputText capture hook can record it. On TAKP `/keys`
// is the authoritative key list -- keys held in the server-side keyring may
// not exist as inventory items at all, which is why /outputfile-style
// inventory scans miss them.
void ForwardKeysCommand() {
  auto *self = Client::get_self();
  auto *game = Client::get_game();
  if (!self || !game || !g_hook_interpret_cmd) return;
  g_hook_interpret_cmd->original(InterpretCmdDetour)(reinterpret_cast<int>(game), 0, self, "/keys");
}

// Sends one phase's query: `#popflags <tier>` as a hidden-echo say for
// tiers 1..5, or the client's `/keys` command for the final phase.
void SendPhaseCommand(int phase) {
  static const char *phase_stages[] = {"SendPhase.PopFlags1", "SendPhase.PopFlags2", "SendPhase.PopFlags3",
                                       "SendPhase.PopFlags4", "SendPhase.PopFlags5", "SendPhase.Keys"};
  Diag::SetStage((phase >= 0 && phase < 6) ? phase_stages[phase] : "SendPhase.Unknown");
  if (phase < 5) {
    char buf[32];
    std::snprintf(buf, sizeof(buf), "#popflags %d", phase + 1);
    Client::do_say_hidden(buf);
  } else {
    ForwardKeysCommand();
  }
}

// State machine: each phase captures until chat goes idle, then (only from
// the DrawWindows poll, i.e. a safe top-level frame context) the next query
// is sent -- #popflags 1, then 2, ... 5, then /keys -- and after the last
// phase goes idle the export is finalized and written.
void PollCapture(bool may_send_next = false) {
  int send_phase = -1;
  bool finalize = false;
  {
    std::lock_guard<std::mutex> lock(g_capture_mutex);
    if (!g_capture.active) return;
    const ULONGLONG now = GetTickCount64();
    const bool expired = (now >= g_capture.idle_deadline) || (now >= g_capture.hard_deadline);
    if (!expired) return;
    if (g_capture.phase >= kNumServerPhases - 1) {
      finalize = true;
    } else if (may_send_next) {
      g_capture.phase++;
      send_phase = g_capture.phase;
      g_capture.idle_deadline = now + kCapturePhaseWaitMs;
      g_capture.hard_deadline = now + kCapturePhaseMaxMs;
    } else {
      return;  // DrawWindows poll will advance us within a frame or two
    }
  }
  if (send_phase >= 0)
    SendPhaseCommand(send_phase);
  else if (finalize)
    FinalizeCapture();
}

void PrintUsage() {
  Client::print_chat("#export ................ full export + capture server #popflags 1-5 and /keys replies");
  Client::print_chat("#export <account> ...... same + upload to the Vanguard importer for that account");
  Client::print_chat("#export local .......... full export, no server query (instant)");
  Client::print_chat("#export local <name> ... same, but write to <name>.txt");
  Client::print_chat("Output: <CharName>-Export.txt in the game directory (keys, all skills, all AAs, spellbook, flags)");
}

void HandleExport(std::vector<std::string> &args) {
  Diag::SetStage("HandleExport");
  bool local = false;
  std::string name_token;
  for (size_t i = 1; i < args.size(); ++i) {
    if (QuarmCharExporter::String::compare_insensitive(args[i], "local")) {
      local = true;
    } else if (name_token.empty()) {
      name_token = args[i];
    } else {
      PrintUsage();
      return;
    }
  }
  if (QuarmCharExporter::String::compare_insensitive(name_token, "help")) {
    PrintUsage();
    return;
  }

  auto *self = Client::get_self();
  if (!Client::is_in_game() || !self || !self->CharInfo) {
    Client::print_chat("QuarmChar-Exporter: not in game yet (no character loaded).");
    return;
  }
  {
    std::lock_guard<std::mutex> lock(g_capture_mutex);
    if (g_capture.active) {
      Client::print_chat("QuarmChar-Exporter: an export is already capturing server replies; wait a few seconds.");
      return;
    }
  }

  std::vector<WalkedItem> items;
  std::string inventory_text = RenderInventory(self, &items);
  Diag::SetStage("SnapshotAA");
  const std::array<BYTE, 228> aa_ranks = SnapshotAARanks(self);
  Diag::SetStage("BuildBody");
  std::string body = BuildBody(self, inventory_text, items, aa_ranks);
  Diag::SetStage("SnapshotBuilt");

  // Grammar: a bare token without `local` is now the importer account name
  // (upload); filename override stays available as `#export local <name>`.
  const std::string account = local ? std::string() : name_token;
  const std::string file_token = local ? name_token : std::string();

  std::string base = Util::sanitize_filename(file_token);
  if (base.empty()) {
    base = std::string(self->CharInfo->Name) + "-Export" + Client::get_host_tag();
  }
  std::string filename = base + ".txt";

  if (local) {
    std::string content = AppendServerRepliesAndChecksum(body, nullptr, /*queried_server=*/false);
    if (WriteFile(filename, content))
      Client::print_chat("Export written to %s", filename.c_str());
    else
      Client::print_chat("Export FAILED to write %s", filename.c_str());
    return;
  }

  // Build the importer payloads now (snapshot data), but upload only at
  // finalize time, once the #popflags / /keys captures exist for the importer.
  std::string upload_account;
  std::string upload_char_text;
  std::string upload_spell_text;
  if (!account.empty()) {
    UploadPayloads payloads = BuildUploadPayloads(self, aa_ranks);
    upload_account = account;
    upload_char_text = std::move(payloads.character_text);
    upload_spell_text = std::move(payloads.spellbook_text);
  }

  // Print BEFORE arming capture so our own status line is not captured.
  Client::print_chat("Exporting... querying server #popflags 1-5, then /keys (replies are captured into the file)");
  {
    std::lock_guard<std::mutex> lock(g_capture_mutex);
    if (g_capture.active) {  // second #export raced the snapshot build above
      Client::print_chat("QuarmChar-Exporter: an export is already capturing server replies; wait a few seconds.");
      return;
    }
    const ULONGLONG now = GetTickCount64();
    g_capture.active = true;
    g_capture.phase = 0;
    g_capture.start_tick = now;
    g_capture.idle_deadline = now + kCaptureInitialWaitMs;
    g_capture.hard_deadline = now + kCapturePhaseMaxMs;
    g_capture.filename = filename;
    g_capture.body = std::move(body);
    g_capture.phase_lines = {};
    g_capture.account = std::move(upload_account);
    g_capture.source_char = self->CharInfo->Name;
    g_capture.upload_character_text = std::move(upload_char_text);
    g_capture.upload_spellbook_text = std::move(upload_spell_text);
  }
  SendPhaseCommand(0);  // `#popflags 1`; PollCapture sends 2..5, then `/keys`, as each tier goes idle
}

// ---------------------------------------------------------------------------
// Detours
// ---------------------------------------------------------------------------
void __fastcall InterpretCmdDetour(int c, int unused, QuarmCharExporter::GameStructures::Entity *player, const char *cmd) {
  PollCapture();
  std::string str = cmd ? QuarmCharExporter::String::trim_and_reduce_spaces(cmd) : "";
  if (!str.empty()) {
    std::vector<std::string> args = QuarmCharExporter::String::split(str, " ");
    if (!args.empty() &&
        (QuarmCharExporter::String::compare_insensitive(args[0], "#export") ||
         QuarmCharExporter::String::compare_insensitive(args[0], "/export"))) {
      args[0] = "#export";
      HandleExport(args);
      return;  // consumed: never reaches the server as chat
    }
  }
  g_hook_interpret_cmd->original(InterpretCmdDetour)(c, unused, player, cmd);
}

void __fastcall AddOutputTextDetour(ChatWnd *wnd, int u, Client::CXSTR msg, short channel) {
  {
    std::lock_guard<std::mutex> lock(g_capture_mutex);
    if (g_capture.active && msg.Data) {
      if (const char *text = msg.CastToCharPtr()) {
        if (*text) {
          const int phase_idx = (g_capture.phase >= kNumServerPhases) ? (kNumServerPhases - 1) : g_capture.phase;
          auto &target = g_capture.phase_lines[phase_idx];
          target.emplace_back(channel, std::string(text));
          g_capture.idle_deadline = GetTickCount64() + kCaptureIdleMs;
        }
      }
    }
  }
  g_hook_add_output_text->original(AddOutputTextDetour)(wnd, u, msg, channel);
  PollCapture();
}

int __fastcall DrawWindowsDetour(int t, int u) {
  PollCapture(/*may_send_next=*/true);
  PollUpload();
  return g_hook_draw_windows->original(DrawWindowsDetour)(t, u);
}

bool JumpIntoOurModule(int addr) {
  if (*reinterpret_cast<BYTE *>(addr) != 0xE9) return false;
  const int target = addr + 5 + *reinterpret_cast<int *>(addr + 1);
  HMODULE ours = nullptr;
  if (!GetModuleHandleExA(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
                          reinterpret_cast<LPCSTR>(&JumpIntoOurModule), &ours))
    return false;
  // PE header walk instead of psapi GetModuleInformation (avoids the dependency).
  const auto *dos = reinterpret_cast<const IMAGE_DOS_HEADER *>(ours);
  if (dos->e_magic != IMAGE_DOS_SIGNATURE) return false;
  const auto *nt = reinterpret_cast<const IMAGE_NT_HEADERS *>(reinterpret_cast<const BYTE *>(ours) + dos->e_lfanew);
  if (nt->Signature != IMAGE_NT_SIGNATURE) return false;
  const int begin = reinterpret_cast<int>(ours);
  return target >= begin && target < begin + static_cast<int>(nt->OptionalHeader.SizeOfImage);
}

}  // namespace

bool InstallHooks() {
  Diag::InstallCrashHandler();
  if (g_installed.exchange(true)) return false;  // already installed (pinned module / reload)
  if (JumpIntoOurModule(Client::kFnInterpretCmd)) return false;  // an earlier copy of us is live

  g_hook_draw_windows = std::make_unique<hook>(Client::kFnDrawWindows, DrawWindowsDetour, hook_type_detour);
  g_hook_add_output_text = std::make_unique<hook>(Client::kFnAddOutputText, AddOutputTextDetour, hook_type_detour);
  // Chat command entry last, so capture hooks are live before #export can fire.
  g_hook_interpret_cmd = std::make_unique<hook>(Client::kFnInterpretCmd, InterpretCmdDetour, hook_type_detour);
  OutputDebugStringA("[QuarmChar-Exporter] hooks installed (#export ready)\n");
  return true;
}

}  // namespace QuarmCharExporter
