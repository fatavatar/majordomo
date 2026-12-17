import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { PartyBook } from '../PartyBook';
import { readRoster, rosterOf, type PartyRoster } from '../../../shared/partyRoster';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function book(changed?: (rosters: PartyRoster[]) => void): { book: PartyBook; file: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mudengine-party-'));
  dirs.push(dir);
  const file = path.join(dir, 'parties.json');
  return { book: new PartyBook({ file, changed }), file };
}

const roster = (id: string, names: string[], over: Partial<PartyRoster> = {}): PartyRoster => ({
  id,
  realm: 'Skinny Inc',
  leader: names[0] ?? null,
  members: names.map((name) => ({ name, rank: null })),
  regroup: true,
  forgotten: [],
  places: [],
  ...over
});

describe('a party roster, read', () => {
  it('keeps a name once, drops a leader who is not a member, and defaults regroup on', () => {
    const read = readRoster({
      id: 'a',
      realm: 'Skinny Inc',
      leader: 'Nobody',
      members: [{ name: 'Fatty', rank: 'front' }, { name: 'fatty' }, { name: 'not a name!' }],
      forgotten: ['Skinny']
    });
    expect(read).toEqual({
      id: 'a',
      realm: 'Skinny Inc',
      leader: null,
      members: [{ name: 'Fatty', rank: 'front' }],
      regroup: true,
      forgotten: [],
      places: []
    });
  });

  it('is found from any member, in any case, on its own realm only', () => {
    const rosters = [roster('a', ['Fatty', 'Skinny'])];
    expect(rosterOf(rosters, 'Skinny Inc', 'skinny')?.id).toBe('a');
    expect(rosterOf(rosters, 'Paradigm', 'Skinny')).toBeNull();
    expect(rosterOf(rosters, 'Skinny Inc', null)).toBeNull();
  });
});

describe('the rosters kept (PartyBook)', () => {
  it('keeps a roster across a restart, and tells every window', () => {
    const seen: PartyRoster[][] = [];
    const { book: first, file } = book((rosters) => seen.push(rosters));
    first.save(roster('a', ['Fatty', 'Skinny', 'healbot']));
    expect(seen).toHaveLength(1);
    const again = new PartyBook({ file });
    expect(again.all.map((r) => r.members.map((m) => m.name))).toEqual([
      ['Fatty', 'Skinny', 'healbot']
    ]);
  });

  it('moves a member out of another roster on the same realm, and drops a roster left empty', () => {
    const { book: kept } = book();
    kept.save(roster('a', ['Fatty', 'Skinny']));
    kept.save(roster('b', ['Archer']));
    kept.save(roster('c', ['Skinny', 'Archer']));
    expect(kept.all.map((r) => [r.id, r.members.map((m) => m.name), r.leader])).toEqual([
      ['a', ['Fatty'], 'Fatty'],
      ['c', ['Skinny', 'Archer'], 'Skinny']
    ]);
  });

  it('leaves another realm’s roster alone', () => {
    const { book: kept } = book();
    kept.save(roster('a', ['Fatty'], { realm: 'Paradigm' }));
    kept.save(roster('b', ['Fatty']));
    expect(kept.all).toHaveLength(2);
  });

  it('marks a member who said @forget, once, and only on their realm', () => {
    const seen: PartyRoster[][] = [];
    const { book: kept } = book((rosters) => seen.push(rosters));
    kept.save(roster('a', ['Fatty', 'Skinny']));
    kept.forget('Skinny Inc', 'skinny');
    kept.forget('Skinny Inc', 'Skinny');
    kept.forget('Paradigm', 'Fatty');
    expect(kept.all[0]!.forgotten).toEqual(['Skinny']);
    expect(seen).toHaveLength(2);
  });

  /* Skinny back in Fatty's party after MegaMUD's teleport said @forget (2026-12-11). */
  it('takes back a member who joins again, only on their realm', () => {
    const { book: kept } = book();
    kept.save(roster('a', ['Fatty', 'Skinny']));
    kept.save(roster('b', ['Skinny'], { realm: 'Paradigm', forgotten: ['Skinny'] }));
    kept.forget('Skinny Inc', 'Skinny');
    kept.remember('Skinny Inc', 'skinny');
    expect(kept.all.map((entry) => entry.forgotten)).toEqual([[], ['Skinny']]);
  });

  it('removes a roster, and one saved with nobody in it', () => {
    const { book: kept } = book();
    kept.save(roster('a', ['Fatty']));
    kept.save(roster('b', ['Archer']));
    kept.remove('a');
    kept.save(roster('b', []));
    expect(kept.all).toEqual([]);
  });

  it('writes nothing over a file it could not read', () => {
    const { file } = book();
    fs.writeFileSync(file, '{ not json');
    const notices: string[] = [];
    const kept = new PartyBook({ file, notify: (message) => notices.push(message) });
    kept.save(roster('a', ['Fatty']));
    expect(notices).toHaveLength(1);
    expect(fs.readFileSync(file, 'utf8')).toBe('{ not json');
  });
});

describe('the realm’s sys goto places', () => {
  const LISTED = ['newhaven', 'silvermere', 'support', 'rhudaur', 'khazarad', 'lostcity'];

  it('adds each to the realm’s rosters, a MegaMUD short word giving way to the realm’s own', () => {
    const { book: parties, file } = book();
    parties.save(roster('a', ['Bowel', 'Archer'], { places: ['kha', 'sil', 'arena'] }));
    parties.save(roster('b', ['Zed'], { realm: 'Elsewhere', places: ['sil'] }));
    parties.gotoStated('Skinny Inc', LISTED);
    expect(parties.all.find((r) => r.id === 'a')?.places).toEqual([
      'khazarad',
      'silvermere',
      'arena',
      'newhaven',
      'support',
      'rhudaur',
      'lostcity'
    ]);
    expect(parties.all.find((r) => r.id === 'b')?.places).toEqual(['sil']);
    expect(new PartyBook({ file }).gotoOn('Skinny Inc')).toEqual(LISTED);
  });

  it('leaves a place the player took off alone until the realm lists something new', () => {
    const { book: parties } = book();
    parties.save(roster('a', ['Bowel']));
    parties.gotoStated('Skinny Inc', LISTED);
    const kept = parties.all[0]!;
    parties.save({ ...kept, places: kept.places.filter((place) => place !== 'support') });
    parties.gotoStated('Skinny Inc', LISTED);
    expect(parties.all[0]!.places).not.toContain('support');
  });
});
