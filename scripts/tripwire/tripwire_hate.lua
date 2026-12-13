-- Mimic Tripwire, server side: once a second, write every engaged NPC's hate list in this zone to a file, one JSON line
-- per NPC, for grading Raid Mimic's per-mob hate model against the server's own numbers (docs/RUNBOOK-mimic-tripwire.md).
--
-- FOR A PRIVATE TEST SERVER ONLY. It reads hate lists and writes one file; it changes nothing in the game.
-- Written against EQMacEmu (zone/lua_mob.cpp, lua_hate_list.cpp, lua_entity_list.cpp at 44afcbf).
--
-- Install: copy this file into the server's lua_modules folder, and add the two hooks to quests/global/global_player.lua
-- (see the runbook; merge them into any functions of the same name that file already has).
--
-- One line looks like:
--   {"t":1765600000,"zone":"poearthb","npc_id":312,"npc_type":222005,"npc":"Warlord Gintolaken","hp":87.5,
--    "entries":[{"name":"Aldenmar","id":45,"client":true,"pet_owner":"","feigned":false,"hate":6480,"damage":9000,"bonus":2250}]}
-- `bonus` is the melee-range bonus the server adds when it picks whom to attack (GetHateAmount with the bonus, minus hate).

local M = {}

-- Where the file goes. A relative path is relative to the zone process's working folder (the server folder).
-- The runbook sets this to an absolute path before installing.
M.OUT_DIR = "logs"
M.TIMER = "tripwire_hate"
M.EVERY_MS = 1000

local function esc(s)
  s = tostring(s or "")
  s = s:gsub("\\", "\\\\"):gsub("\"", "\\\""):gsub("[%c]", " ")
  return s
end

local function out_path()
  return M.OUT_DIR .. "/tripwire-hate-" .. os.date("%Y-%m-%d") .. ".jsonl"
end

-- Only one client per zone runs the dump: the one with the lowest entity id, so several clients do not write the same
-- lists several times.
local function is_dumper(client)
  local mine = client:GetID()
  for c in eq.get_entity_list():GetClientList().entries do
    if c.valid and c:GetID() < mine then return false end
  end
  return true
end

local function entry_json(npc, e)
  local ent = e.ent
  if not ent or not ent.valid then return nil end
  local is_client = ent:IsClient()
  local owner = ""
  if ent:IsPet() then
    local o = ent:GetOwner()
    if o and o.valid then owner = o:GetCleanName() end
  end
  local feigned = false
  if is_client then feigned = ent:CastToClient():IsFeigned() end
  local hate = e.hate
  local with_bonus = npc:GetHateAmount(ent, true)
  local bonus = with_bonus - hate
  if bonus < 0 then bonus = 0 end
  return string.format(
    '{"name":"%s","id":%d,"client":%s,"pet_owner":"%s","feigned":%s,"hate":%d,"damage":%d,"bonus":%d}',
    esc(ent:GetCleanName()), ent:GetID(), tostring(is_client), esc(owner), tostring(feigned), hate, e.damage, bonus)
end

function M.dump()
  local lines = {}
  local zone = eq.get_zone_short_name()
  local now = os.time()
  for npc in eq.get_entity_list():GetNPCList().entries do
    if npc.valid and npc:IsEngaged() then
      local parts = {}
      for e in npc:GetHateList().entries do
        local j = entry_json(npc, e)
        if j then parts[#parts + 1] = j end
      end
      if #parts > 0 then
        lines[#lines + 1] = string.format(
          '{"t":%d,"zone":"%s","npc_id":%d,"npc_type":%d,"npc":"%s","hp":%.1f,"entries":[%s]}',
          now, esc(zone), npc:GetID(), npc:GetNPCTypeID(), esc(npc:GetCleanName()), npc:GetHPRatio(), table.concat(parts, ","))
      end
    end
  end
  if #lines == 0 then return end
  local f = io.open(out_path(), "a")
  if not f then return end
  f:write(table.concat(lines, "\n"), "\n")
  f:close()
end

-- Hook: global_player.lua event_enter_zone(e)
function M.start(e)
  eq.set_timer(M.TIMER, M.EVERY_MS)
end

-- Hook: global_player.lua event_timer(e). Returns true when the timer was this module's.
function M.timer(e)
  if e.timer ~= M.TIMER then return false end
  if is_dumper(e.self) then
    local ok = pcall(M.dump)   -- never let the dump break the player's scripts
    if not ok then return true end
  end
  return true
end

return M
