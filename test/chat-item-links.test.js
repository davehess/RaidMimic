// test/chat-item-links.test.js: item links in the Chat overlay (the guild lead, 2026-12-11: "clickable links in chat overlays
// to copy as pastable purple text in game, or link to pqdi"). The agent keeps the ids (items: [[id, name], ...]) beside the
// names-only text; chat.html wraps each name in a link that copies the in-game paste, with a small arrow to PQDI.
//
// Run: npx vitest run test/chat-item-links.test.js

import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { sliceBlock, evalBlock, ROOT, AGENT_INDEX } from './_source-slice.js';

const require_ = createRequire(import.meta.url);
const agent = require_(AGENT_INDEX);
const CHAT_HTML = fs.readFileSync(path.join(ROOT, 'apps', 'mimic', 'chat.html'), 'utf8');
const SCRIPT = CHAT_HTML.slice(CHAT_HTML.lastIndexOf('<script'));

const TS = '[Wed Oct 14 21:10:01 2026]';
const L = (s) => `${TS} ${s}`;
const ME = 'Aldenmar';

describe('agent: item links keep their ids', () => {
  it('a line with two links gives both, and the text stays names-only', () => {
    const e = agent.classifyChatLine(L("Corvale tells the guild, '\x120022194A Lucid Shard\x12 and \x120012345Cloak of Flames\x12 for sale'"), ME);
    expect(e.text).toBe('A Lucid Shard and Cloak of Flames for sale');
    expect(e.items).toEqual([[22194, 'A Lucid Shard'], [12345, 'Cloak of Flames']]);
  });
  it('a line without links has no items field, and repeats are de-duplicated', () => {
    expect(agent.classifyChatLine(L("Corvale tells the guild, 'hi'"), ME).items).toBeUndefined();
    const e = agent.classifyChatLine(L("Corvale tells the guild, '\x120022194A Lucid Shard\x12 \x120022194A Lucid Shard\x12'"), ME);
    expect(e.items).toEqual([[22194, 'A Lucid Shard']]);
  });
  it('the live feed serves items', () => {
    agent.setChatPolicy({ guild: true }, Date.now());
    const line = L("Corvale tells the guild, '\x120022194A Lucid Shard\x12'");
    expect(agent.noteLocalChatLine(line, ME, Date.now())).toBe(true);
    const out = agent.serializeLocalChat({ guild: true }, Date.now());
    const hit = out.lines.filter(x => x.items && x.items[0][0] === 22194);
    expect(hit.length).toBeGreaterThan(0);
  });
});

describe('chat.html: item links', () => {
  function api() {
    return evalBlock(`
      function esc(s){ return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){ return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]; }); }
      ${sliceBlock(SCRIPT, 'var ITEM_LINK_ID_DIGITS = 7;', 'return out + esc(text.slice(pos));\n  }')}
    `, ['itemPaste', 'textWithItems']);
  }
  it('builds the in-game paste: 7-digit zero-padded id, no space', () => {
    expect(api().itemPaste(22194, 'A Lucid Shard')).toBe('\x120022194A Lucid Shard\x12');
  });
  it('wraps the name in a link with a PQDI arrow, escaping everything else', () => {
    const html = api().textWithItems('sell A Lucid Shard <now>', [[22194, 'A Lucid Shard']]);
    expect(html).toContain('sell <a class="itm lnk" href="#" data-id="22194" data-name="A Lucid Shard"');
    expect(html).toContain('data-url="https://www.pqdi.cc/item/22194"');
    expect(html).toContain(' &lt;now&gt;');
  });
  it('a hostile name renders escaped', () => {
    const html = api().textWithItems('<script>x</script>', [[5, '<script>x</script>']]);
    expect(html).not.toContain('<script>');
    expect(html).toContain('data-name="&lt;script&gt;x&lt;/script&gt;"');
  });
});
