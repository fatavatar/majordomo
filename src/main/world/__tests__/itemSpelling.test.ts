import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

import { WorldGraph } from '../WorldGraph';
import { megaDataFrom } from '../../megamud/fromWorld';

/** A realm of items only, as its header line carries them. */
function realmOf(items: Array<{ id: number; n: string }>): WorldGraph {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mudengine-spelling-'));
  const file = path.join(dir, 'rooms.jsonl.gz');
  const header = JSON.stringify({ v: 53, source: 'test', rooms: 0, generatedAt: 'x', items });
  fs.writeFileSync(file, zlib.gzipSync(header + '\n'));
  const graph = WorldGraph.load(file);
  fs.rmSync(dir, { recursive: true, force: true });
  return graph;
}

/*
 * MudRev's `leather pants` (#22) and `Leather Pants` (#3262), and seven more
 * pairs like them (2026-12-09): two items, as MegaMUD finds them.
 */
describe('an item name, case and all', () => {
  const graph = realmOf([
    { id: 22, n: 'leather pants' },
    { id: 3262, n: 'Leather Pants' },
    { id: 9, n: 'Staff of the Undead' }
  ]);

  it('is the row spelled so', () => {
    expect(graph.itemIdNamed('leather pants')).toBe(22);
    expect(graph.itemIdNamed('Leather Pants')).toBe(3262);
    expect(graph.itemsNamed(['Leather Pants'])['Leather Pants']?.id).toBe(3262);
    // Spelled as neither, the name says no more than it did.
    expect(graph.itemIdNamed('LEATHER PANTS')).toBeNull();
    // And a name only one row holds, in any case, is that row.
    expect(graph.itemIdNamed('staff of the undead')).toBe(9);
  });

  it('gives each of a pair its own engine record, and a row the one it names', () => {
    const data = megaDataFrom(graph, {
      items: [
        { item: 'Leather Pants', keep: 1 },
        // As every row was kept before: lower case.
        { item: 'staff of the undead', sell: true }
      ],
      messages: []
    });
    const named = (name: string) => data.items.filter((item) => item.name === name);
    expect(named('leather pants')).toHaveLength(1);
    expect(named('Leather Pants')).toHaveLength(1);
    expect(named('leather pants')[0]!.min).toBe(0);
    expect(named('Leather Pants')[0]!.min).toBe(1);
    expect(named('Staff of the Undead')).toHaveLength(1);
    expect(named('staff of the undead')).toHaveLength(0);
    expect(graph.spellItem('staff of the undead')).toBe('Staff of the Undead');
  });
});
