import { describe, expect, it } from 'vitest';

import { rankLine } from '../party/ranks';
import { session } from './fixture';

/*
 * Ours (2026-12-11): a join told to the host, so the Party card's roster takes
 * back a member that said `@forget` — MegaMUD's teleport out at critical HP
 * says it, and Skinny, back in Fatty's party, was left out of the next Muster.
 */
describe('a join told to the host (0x47dfb0)', () => {
  function joined() {
    const r = session();
    r.s.inGame = 1;
    r.s.Player_Name = 'Fatty';
    const names: string[] = [];
    r.s.host.partyJoined = (name) => names.push(name);
    return { ...r, names };
  }

  it('names the member who started to follow this character', () => {
    const { s, names } = joined();
    rankLine(s, 'Skinny started to follow you.');
    expect(names).toEqual(['Skinny']);
  });

  it('names this character when it follows somebody', () => {
    const { s, names } = joined();
    rankLine(s, 'You are now following Bowel.');
    expect(names).toEqual(['Fatty']);
  });
});
