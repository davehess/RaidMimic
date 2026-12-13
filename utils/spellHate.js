'use strict';
// The hate a spell adds to the mob it lands on, from the server's own rule (EQMacEmu `zone/aggro.cpp`
// Mob::CheckAggroAmount and `zone/spell_effects.cpp` CalcSpellEffectValue_formula, read at 44afcbf).
//
// Two halves, because the catalog is global and the mob is not:
//   spellHateDescriptor(row, level) -> the parts that depend only on the spell and the caster's level. The bot serves it on
//     every detrimental spell in the agent's spell catalog (`hx`), computed for a level-65 caster.
//   spellHateAmount(hx, ctx) -> the hate for one cast on one mob: adds the "standard" part, which scales with the mob's
//     max HP, and applies the bard, pet and proc caps. The agent carries a copy of this function (HateModel.spellHateAmount);
//     test/spell-hate.test.js holds both to the same answers.
//
// Measured on a local server on 2026-12-11 (42 casts, 17 spells, hate-list deltas): every value matched this rule,
// including resisted casts, which add the same hate as landed ones. Not modelled: the AA and item hate modifiers
// (Spell Casting Subtlety and the like), and the 'belly caster' immunity (no hate from range on those NPCs).

const SE = {
  CurrentHP: 0, ArmorClass: 1, ATK: 2, MovementSpeed: 3, STR: 4, DEX: 5, AGI: 6, STA: 7, INT: 8, WIS: 9, CHA: 10,
  AttackSpeed: 11, CurrentMana: 15, Blind: 20, Stun: 21, Charm: 22, Fear: 23, CancelMagic: 27, Mez: 31,
  DiseaseCounter: 35, PoisonCounter: 36, Destroy: 41, ResistFire: 46, ResistCold: 47, ResistPoison: 48,
  ResistDisease: 49, ResistMagic: 50, DamageShield: 59, SpinTarget: 64, CurrentHPOnce: 79, Harmony: 86,
  InstantHate: 92, Silence: 96, ManaPool: 97, AttackSpeed2: 98, Root: 99, IncreaseArchery: 110, ResistAll: 111,
  CastingLevel: 112, AttackSpeed3: 119, ReverseDS: 121, DispelDetrimental: 154, SpellDamageShield: 157,
  AllStats: 159, MeleeMitigation: 168, CriticalHitChance: 169, AvoidMeleeChance: 172, RiposteChance: 173,
  DodgeChance: 174, ParryChance: 175, DualWieldChance: 176, DoubleAttackChance: 177, MeleeSkillCheck: 183,
  HitChance: 184, DamageModifier: 185, MinDamageModifier: 186, IncreaseBlockChance: 188, CurrentEndurance: 189,
  Amnesia: 191, Accuracy: 216,
};
const STAT_DEBUFFS = new Set([SE.ResistMagic, SE.ResistFire, SE.ResistCold, SE.ResistPoison, SE.ResistDisease,
  SE.STR, SE.STA, SE.DEX, SE.AGI, SE.INT, SE.WIS, SE.CHA, SE.ATK]);
const LEVEL_X2 = new Set([SE.Harmony, SE.CastingLevel, SE.MeleeMitigation, SE.CriticalHitChance, SE.AvoidMeleeChance,
  SE.RiposteChance, SE.DodgeChance, SE.ParryChance, SE.DualWieldChance, SE.DoubleAttackChance, SE.MeleeSkillCheck,
  SE.HitChance, SE.IncreaseArchery, SE.DamageModifier, SE.MinDamageModifier, SE.IncreaseBlockChance, SE.Accuracy,
  SE.DamageShield, SE.SpellDamageShield, SE.ReverseDS]);
const SPELL_MANABURN = 2751;
const SPELL_HARM_TOUCH = 88, SPELL_HARM_TOUCH2 = 2821, SPELL_IMP_HARM_TOUCH = 2774;   // common/spdat.h

// spells.cpp CalcBuffDuration_formula
function buffDuration(level, formula, duration) {
  formula = Number(formula) || 0; duration = Number(duration) || 0;
  if (formula >= 200) return formula;
  const cap = (i) => (i < duration ? (i < 1 ? 1 : i) : duration);
  const capd = (i) => (duration ? (i < duration ? i : duration) : i);
  switch (formula) {
    case 0: return 0;
    case 1: return cap(Math.trunc(level / 2));
    case 2: return cap(level <= 1 ? 6 : Math.trunc(level / 2) + 5);
    case 3: return cap(level * 30);
    case 4: return capd(50);
    case 5: return capd(2);
    case 6: return capd(Math.trunc(level / 2) + 2);
    case 7: return capd(level);
    case 8: return cap(level + 10);
    case 9: return cap(level * 2 + 10);
    case 10: return cap(level * 3 + 10);
    case 11: return cap(level * 30 + 90);
    case 12: { const i = Math.trunc(level / 4) || 1; return capd(i); }
    case 50: return 0xFFFF;
    default: return 0;
  }
}

// spell_effects.cpp CalcSpellEffectValue_formula, with ticsremaining = 0 (the cast-time call). Formula 123 is a random
// value between |base| and max; `rand` picks it: 'mid' (the default, the expected value), 'min' or 'max'.
function effectValue(formula, base, max, level, spell, rand = 'mid') {
  formula = Number(formula) || 0; base = Number(base) || 0; max = Number(max) || 0;
  const t = Math.trunc;
  const ubase = Math.abs(base);
  const sign = (max < base && max !== 0) ? -1 : 1;
  const dur = () => buffDuration(level, spell && spell.buffdurationformula, spell && spell.buffduration);
  let r;
  switch (formula) {
    case 0: case 100: r = ubase; break;
    case 101: r = sign * (ubase + t(level / 2)); break;
    case 102: r = sign * (ubase + level); break;
    case 103: r = sign * (ubase + level * 2); break;
    case 104: r = sign * (ubase + level * 3); break;
    case 105: r = sign * (ubase + level * 4); break;
    case 107: r = sign * (ubase - dur()); break;
    case 108: r = sign * (ubase - 2 * dur()); break;
    case 109: r = sign * (ubase + t(level / 4)); break;
    case 110: r = sign * (ubase + t(level / 6)); break;
    case 111: r = level > 16 ? sign * (ubase + 6 * (level - 16)) : ubase; break;
    case 112: r = level > 24 ? sign * (ubase + 8 * (level - 24)) : ubase; break;
    case 113: r = level > 34 ? sign * (ubase + 10 * (level - 34)) : ubase; break;
    case 114: r = level > 44 ? sign * (ubase + 15 * (level - 44)) : ubase; break;
    case 115: r = ubase + (level > 15 ? 7 * (level - 15) : 0); break;
    case 116: r = ubase + (level > 24 ? 10 * (level - 24) : 0); break;
    case 117: r = ubase + (level > 34 ? 13 * (level - 34) : 0); break;
    case 118: r = ubase + (level > 44 ? 20 * (level - 44) : 0); break;
    case 119: r = ubase + t(level / 8); break;
    case 120: r = sign * (ubase - 5 * dur()); break;
    case 121: r = ubase + t(level / 3); break;
    case 122: r = sign * (ubase - 12 * dur()); break;
    case 123: {
      const span = Math.max(1, max - ubase);
      r = ubase + (rand === 'min' ? 1 : rand === 'max' ? span : (1 + span) / 2);
      break;
    }
    case 124: case 125: case 126: case 127: case 128: case 129: case 130: case 131: {
      const k = { 124: 1, 125: 2, 126: 3, 127: 4, 128: 5, 129: 10, 130: 15, 131: 20 }[formula];
      r = ubase + (level > 50 ? sign * k * (level - 50) : 0);
      break;
    }
    case 150: r = level > 50 ? 10 : level > 45 ? 5 + level - 45 : level > 40 ? 5 : level > 34 ? 4 : 3; break;
    default: {
      // 1-99: base + level x formula. Harm Touch is special-cased the same way the server does it: the Unholy Aura HT uses
      // formula 10, and with Velious content on (Quarm is past it) every HT gains 20 per level over 40, at most 400. Hate
      // reads this same value, so a level 65 Harm Touch carries the bonus (the Stoning trial on 3.3.0, 2026-12-13).
      const id = Number(spell && spell.id);
      const f = id === SPELL_HARM_TOUCH2 ? 10 : formula;
      r = ubase + level * f;
      if ((id === SPELL_HARM_TOUCH || id === SPELL_HARM_TOUCH2 || id === SPELL_IMP_HARM_TOUCH) && level > 40) {
        r += Math.min(20 * (level - 40), 400);
      }
      break;
    }
  }
  if (max !== 0) {
    if (sign === 1) { if (r > max) r = max; }
    else if (r < max) r = max;
  }
  if (base < 0 && r > 0) r = -r;
  return r;
}

// The spell-and-level parts of CheckAggroAmount. `row` is an eqemu_spells row (`raw.eff/base/max/formula`, plus
// `id`, `buffduration`, `buffdurationformula`). Returns null for a spell that adds no hate at all, else
// { s: 1 when the mob-HP "standard" hate applies, n: the other non-damage hate, d: spell damage, i: instant hate,
//   r: 1 when the damage is random (d is then the expected value, dlo/dhi its range) }.
function spellHateDescriptor(row, level = 65) {
  const raw = row && row.raw;
  const eff = raw && Array.isArray(raw.eff) ? raw.eff : null;
  if (!eff) return null;
  const base = raw.base || [], max = raw.max || [], form = raw.formula || [];
  let n = 0, s = 0, inst = 0, d = 0, dlo = 0, dhi = 0, rnd = 0;
  const v = (o, rand) => effectValue(form[o], base[o], max[o], level, row, rand);
  for (let o = 0; o < eff.length; o++) {
    const e = Number(eff[o]);
    switch (e) {
      case SE.CurrentHPOnce: case SE.CurrentHP: {
        const mid = v(o, 'mid');
        if (mid < 0) {
          if (Number(form[o]) === 123) { rnd = 1; dlo += -v(o, 'min'); dhi += -v(o, 'max'); }
          else { dlo += -mid; dhi += -mid; }
          d += -mid;
          if (Number(row.id) === SPELL_MANABURN) { d = -1; dlo = -1; dhi = -1; }
        }
        break;
      }
      case SE.MovementSpeed: if (v(o) < 0) s = 1; break;
      case SE.AttackSpeed: case SE.AttackSpeed2: case SE.AttackSpeed3: if (v(o) < 100) s = 1; break;
      case SE.Stun: case SE.Blind: case SE.Mez: case SE.Charm: case SE.Fear: s = 1; break;
      case SE.ArmorClass: if (v(o) < 0) s = 1; break;
      case SE.DiseaseCounter: break;   // no hate once Luclin is enabled (the server's content flag; Quarm is past it)
      case SE.PoisonCounter: s = 1; break;
      case SE.Root: n += 10; break;
      case SE.ResistAll: if (v(o) < 0) n += 50; break;
      case SE.AllStats: if (v(o) < 0) n += 70; break;
      case SE.SpinTarget: case SE.Amnesia: case SE.Silence: case SE.Destroy: s = 1; break;
      case SE.CurrentMana: case SE.ManaPool: case SE.CurrentEndurance: if (v(o) < 0) n += 10; break;
      case SE.CancelMagic: case SE.DispelDetrimental: n += 1; break;
      case SE.InstantHate: inst += v(o); break;
      default:
        if (STAT_DEBUFFS.has(e)) { if (v(o) < 0) n += 10; }
        else if (LEVEL_X2.has(e)) n += level * 2;
    }
  }
  if (!s && !n && !inst && !d) return null;
  const out = { s, n, d: Math.round(d), i: inst };
  if (rnd) { out.r = 1; out.dlo = Math.round(dlo); out.dhi = Math.round(dhi); }
  return out;
}

// The hate one cast adds to one mob. ctx: { mobMaxHp (null: unknown), mobLevel, bard, pet, proc, damage: 'mid'|'lo'|'hi' }.
// Returns { hate, est } — est when the mob's HP was unknown and the standard part had to be guessed.
function spellHateAmount(hx, ctx = {}) {
  if (!hx) return { hate: 0, est: false };
  let est = false;
  let std = 0;
  if (hx.s) {
    const hp = Number(ctx.mobMaxHp);
    if (hp > 0) std = Math.min(1200, Math.trunc(Math.max(hp, 375) / 15));
    else { std = 1200; est = true; }   // raid mobs: every one past 18,000 HP hits the cap
  }
  let non = hx.n + std;
  const dmg = ctx.damage === 'lo' && hx.r ? hx.dlo : ctx.damage === 'hi' && hx.r ? hx.dhi : hx.d;
  if (ctx.pet && non > 100) non = 100;
  if (ctx.proc && non > 400) non = 400;
  if (ctx.bard) {
    if (dmg > 0) non = 0;
    else if (non > 40 && !(Number(ctx.mobLevel) > 0 && Number(ctx.mobLevel) < 20)) non = 40;
  }
  non += hx.i;
  return { hate: non + dmg, est };
}

module.exports = { spellHateDescriptor, spellHateAmount, effectValue, buffDuration, SE };
