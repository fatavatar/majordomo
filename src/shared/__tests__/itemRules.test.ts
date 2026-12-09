import { describe, expect, it } from 'vitest';

import {
  asItemRules,
  asItemTable,
  itemRuleForFile,
  itemSaysAnything,
  itemSpeller,
  mergeItemRules,
  spelledItemRules
} from '../itemRules';

describe('item rows', () => {
  it('are keyed by name, one per item, forgiving per field', () => {
    expect(
      asItemRules([
        { item: '  Healing  Potion ', collect: true, keep: 5, most: 'ten', shop: '' },
        { item: 'Healing Potion', discard: true },
        { item: '' },
        'rock'
      ])
    ).toEqual([{ item: 'Healing Potion', collect: true, keep: 5 }]);
  });

  // MudRev's `leather pants` (#22) and `Leather Pants` (#3262), 2026-12-09.
  it('are two items for two cases', () => {
    expect(
      asItemRules([
        { item: 'leather pants', sell: true },
        { item: 'Leather Pants', keep: 1 }
      ])
    ).toEqual([
      { item: 'leather pants', sell: true },
      { item: 'Leather Pants', keep: 1 }
    ]);
  });

  it('a row in lower case is spelled as the realm spells it, unless two items share it', () => {
    const spell = itemSpeller(['Staff of the Undead', 'leather pants', 'Leather Pants']);
    expect(spell('staff of the undead')).toBe('Staff of the Undead');
    expect(spell('leather pants')).toBe('leather pants');
    expect(spell('Leather Pants')).toBe('Leather Pants');
    expect(spell('LEATHER PANTS')).toBe('LEATHER PANTS');
    expect(spell('rope')).toBe('rope');
    expect(spelledItemRules([{ item: 'staff of the undead', sell: true }], spell)).toEqual([
      { item: 'Staff of the Undead', sell: true }
    ]);
  });

  it('read a table with its source', () => {
    expect(
      asItemTable({
        source: { file: 'Items.md', importedAt: '2026-10-13T00:00:00.000Z' },
        items: [{ item: 'rope', buy: true }]
      })
    ).toEqual({
      source: { file: 'Items.md', importedAt: '2026-10-13T00:00:00.000Z' },
      items: [{ item: 'rope', buy: true }]
    });
  });

  it('say something only beyond the name', () => {
    expect(itemSaysAnything({ item: 'rock' })).toBe(false);
    expect(itemSaysAnything({ item: 'rock', cannotTake: true })).toBe(true);
  });

  it('go to the file in a fixed order', () => {
    expect(
      Object.keys(itemRuleForFile({ shop: 'Store', item: 'rope', keep: 1, buy: true }))
    ).toEqual(['item', 'buy', 'keep', 'shop']);
  });

  it('a narrower row changes only what it states', () => {
    expect(
      mergeItemRules(
        [{ item: 'rope', buy: true, shop: 'Store', keep: 1 }],
        [
          { item: 'rope', keep: 3 },
          { item: 'torch', collect: true }
        ]
      )
    ).toEqual([
      { item: 'rope', buy: true, shop: 'Store', keep: 3 },
      { item: 'torch', collect: true }
    ]);
  });
});
