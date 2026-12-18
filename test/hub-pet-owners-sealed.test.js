// test/hub-pet-owners-sealed.test.js — another guild's pet claims never reach this guild's pet-owner map (2026-12-18).
//
// The bench (scripts/bench) replayed one log as six test players of a free guild on Raid Mimic: each claimed the same
// charm pet, and the bot's shared pet-owner map split the pet's damage six ways. That map belongs to the bot's own
// guild, so a hub-guild upload (identity.hub_guild) must neither write its claims into it, nor read ours, nor save them
// to our raid history; otherwise two guilds charming the same mob type within the hour mix their parses.
//
// Run: npx vitest run test/hub-pet-owners-sealed.test.js

import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { readSource, sliceBlock, stripJs, ROOT } from './_source-slice.js';

const bot = readSource(path.join(ROOT, 'index.js'));
const block = stripJs(sliceBlock(bot, '  const uploadedPetLeaders = encounter.pet_leaders || {};', '  const PET_CLAIM_FRESH_MS'));

describe('the pet-owner map is sealed from hub-guild uploads', () => {
  it('the gate is the session being another guild', () => {
    expect(block).toMatch(/const _petMapShared = !identity\.hub_guild;/);
  });
  it('a hub upload does not write its claims into the shared map', () => {
    expect(block).toMatch(/if \(_petMapShared\) \{ try \{ addPetOwners\(uploadedPetLeaders\); \} catch \{\} \}/);
    expect(block.match(/addPetOwners\(/g)).toHaveLength(1);
  });
  it('a hub upload does not pool spawn ids or save the claims to raid history', () => {
    expect(block).toMatch(/if \(_petMapShared\) try \{\s*const petIds = \{\};/);
  });
  it('a hub upload does not read the shared map', () => {
    expect(block).toMatch(/Object\.entries\(_petMapShared \? getPetOwners\(\) : \{\}\)/);
    expect(block.match(/getPetOwners\(\)/g)).toHaveLength(1);
  });
});
