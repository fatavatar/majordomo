import { describe, expect, it } from 'vitest';

import { EMPTY_CHARACTER, type CharacterState, type PartyMember } from '../../../shared/character';
import type { PartyRoster } from '../../../shared/partyRoster';
import {
  disbandActs,
  fanOutActs,
  musterActs,
  PartyKeeper,
  rankActs,
  regroupActs,
  type KeptMember,
  type RegroupAct
} from '../PartyKeeper';

const member = (name: string, invited = false): PartyMember => ({
  name,
  className: null,
  health: 1,
  mana: null,
  rank: null,
  activity: null,
  invited,
  vitals: null
});

function kept(
  name: string,
  over: {
    room?: number;
    party?: PartyMember[];
    following?: string | null;
    sees?: string[];
    inGame?: boolean;
    busy?: boolean;
  } = {}
): KeptMember {
  const character: CharacterState = {
    ...EMPTY_CHARACTER,
    name,
    phase: 'in-game',
    room: {
      ...EMPTY_CHARACTER.room,
      map: 1,
      number: over.room ?? 1,
      occupants: (over.sees ?? []).map((who) => ({ name: who }) as never)
    },
    party: {
      ...EMPTY_CHARACTER.party,
      members: over.party ?? [],
      following: over.following ?? null
    }
  };
  return {
    session: name.toLowerCase(),
    character,
    inGame: over.inGame ?? true,
    busy: over.busy ?? false
  };
}

const roster = (over: Partial<PartyRoster> = {}): PartyRoster => ({
  id: 'p',
  realm: 'Skinny Inc',
  leader: 'Fatty',
  members: ['Fatty', 'Skinny', 'healbot'].map((name) => ({ name, rank: null })),
  regroup: true,
  forgotten: [],
  places: [],
  ...over
});

describe('Regroup, when the leader is ours', () => {
  it('does nothing while everybody is in the party', () => {
    const fatty = kept('Fatty', {
      party: [member('Fatty'), member('Skinny'), member('healbot')]
    });
    expect(regroupActs(roster(), [fatty, kept('Skinny'), kept('healbot')])).toEqual([]);
  });

  it('invites a member standing with the leader, and has one of ours join once invited', () => {
    const fatty = kept('Fatty', {
      party: [member('Fatty'), member('healbot', true)],
      sees: ['Skinny', 'healbot']
    });
    expect(regroupActs(roster(), [fatty, kept('Skinny'), kept('healbot')])).toEqual([
      { session: 'fatty', act: 'invite', name: 'Skinny' },
      { session: 'healbot', act: 'join', leader: 'Fatty' }
    ]);
  });

  it('walks one of ours elsewhere to the leader, unless it is fighting or walking', () => {
    const fatty = kept('Fatty', { room: 9, party: [member('Fatty')] });
    expect(
      regroupActs(roster(), [fatty, kept('Skinny', { room: 3 }), kept('healbot', { busy: true })])
    ).toEqual([{ session: 'skinny', act: 'walk', leader: 'Fatty', to: '1/9' }]);
  });

  it('invites somebody else only once they are standing with the leader', () => {
    const r = roster({
      members: [
        { name: 'Fatty', rank: null },
        { name: 'Zed', rank: null }
      ]
    });
    expect(regroupActs(r, [kept('Fatty')])).toEqual([]);
    expect(regroupActs(r, [kept('Fatty', { sees: ['Zed'] })])).toEqual([
      { session: 'fatty', act: 'invite', name: 'Zed' }
    ]);
  });

  it('leaves out a member who said @forget, one offline, and everybody while it is off', () => {
    const fatty = kept('Fatty', { sees: ['Skinny', 'healbot'] });
    const acts = regroupActs(roster({ forgotten: ['Skinny'] }), [
      fatty,
      kept('Skinny'),
      kept('healbot', { inGame: false })
    ]);
    expect(acts).toEqual([]);
    expect(regroupActs(roster({ regroup: false }), [fatty, kept('Skinny')])).toEqual([]);
  });

  it('does nothing while the leader is out of the game', () => {
    expect(regroupActs(roster(), [kept('Fatty', { inGame: false }), kept('Skinny')])).toEqual([]);
    // Not even taking one of ours out of another party (2026-11-14).
    expect(
      regroupActs(roster(), [
        kept('Fatty', { inGame: false }),
        kept('Skinny', { following: 'healbot' }),
        kept('healbot', { party: [member('Skinny'), member('healbot')] })
      ])
    ).toEqual([]);
  });
});

describe('Regroup, when the leader is not open here', () => {
  // Skinny leads on the card, with no session of Skinny's open (2026-11-14).
  const skinnyLeads = roster({
    leader: 'Skinny',
    members: [
      { name: 'Skinny', rank: null },
      { name: 'Bowel', rank: null },
      { name: 'Archer', rank: null }
    ]
  });

  it('lets one of ours follow another member while the leader is not around', () => {
    const bowel = kept('Bowel', { party: [member('Archer'), member('Bowel')], sees: ['Archer'] });
    const archer = kept('Archer', { following: 'Bowel', sees: ['Bowel'] });
    expect(regroupActs(skinnyLeads, [bowel, archer])).toEqual([]);
  });

  it('takes it out of that party once standing with the leader', () => {
    const archer = kept('Archer', { following: 'Bowel', sees: ['Bowel', 'Skinny'] });
    expect(regroupActs(skinnyLeads, [kept('Bowel'), archer])).toEqual([
      { session: 'archer', act: 'leave', name: 'Archer' }
    ]);
  });
});

describe('Regroup, when the card names a new leader', () => {
  const archerLeads = roster({
    leader: 'Archer',
    members: [
      { name: 'Archer', rank: null },
      { name: 'Bowel', rank: null },
      { name: 'Skinny', rank: null }
    ]
  });

  it('has the new leader leave the old one’s party first, and nothing else until it has', () => {
    const archer = kept('Archer', {
      following: 'Bowel',
      party: [member('Bowel'), member('Archer'), member('Skinny')],
      sees: ['Bowel', 'Skinny']
    });
    const skinny = kept('Skinny', { following: 'Bowel' });
    expect(regroupActs(archerLeads, [archer, kept('Bowel'), skinny])).toEqual([
      { session: 'archer', act: 'leave', name: 'Archer' }
    ]);
  });

  it('then takes the others out of the old party and invites the old leader', () => {
    const archer = kept('Archer', { sees: ['Bowel', 'Skinny'] });
    const skinny = kept('Skinny', { following: 'Bowel' });
    expect(regroupActs(archerLeads, [archer, kept('Bowel'), skinny])).toEqual([
      { session: 'archer', act: 'invite', name: 'Bowel' },
      { session: 'skinny', act: 'leave', name: 'Skinny' }
    ]);
  });
});

describe('Regroup, when the leader is somebody else', () => {
  const zedLeads = roster({
    leader: 'Zed',
    members: [
      { name: 'Zed', rank: null },
      { name: 'Skinny', rank: null }
    ]
  });

  it('asks the leader for an invitation once one of ours is standing with them', () => {
    expect(regroupActs(zedLeads, [kept('Skinny')])).toEqual([]);
    expect(regroupActs(zedLeads, [kept('Skinny', { sees: ['Zed'] })])).toEqual([
      { session: 'skinny', act: 'askInvite', leader: 'Zed' }
    ]);
  });

  it('asks nothing of a member already following the leader', () => {
    expect(regroupActs(zedLeads, [kept('Skinny', { sees: ['Zed'], following: 'Zed' })])).toEqual(
      []
    );
  });
});

describe('the roster’s ranks', () => {
  const at = (name: string, rank: PartyMember['rank']): PartyMember => ({ ...member(name), rank });
  const ranked = roster({
    members: [
      { name: 'Fatty', rank: 'front' },
      { name: 'Skinny', rank: 'back' },
      { name: 'healbot', rank: null }
    ]
  });

  it('puts each of ours where the card says, off the leader’s listing, and leaves As listed alone', () => {
    const fatty = kept('Fatty', {
      party: [at('Fatty', 'mid'), at('Skinny', 'mid'), at('healbot', 'mid')]
    });
    expect(rankActs(ranked, [fatty, kept('Skinny'), kept('healbot')])).toEqual([
      { session: 'fatty', act: 'rank', rank: 'front' },
      { session: 'skinny', act: 'rank', rank: 'back' }
    ]);
  });

  it('asks nothing of a member already there, not yet in the party, or fighting', () => {
    const fatty = kept('Fatty', {
      party: [at('Fatty', 'front'), { ...at('Skinny', 'mid'), invited: true }]
    });
    expect(rankActs(ranked, [fatty, kept('Skinny')])).toEqual([]);
    const listed = kept('Fatty', { party: [at('Fatty', 'front'), at('Skinny', 'mid')] });
    const fighting = kept('Skinny');
    fighting.character = { ...fighting.character, inCombat: true };
    expect(rankActs(ranked, [listed, fighting])).toEqual([]);
  });

  it('reads a member’s own listing when somebody else leads', () => {
    const zedLeads = roster({
      leader: 'Zed',
      members: [
        { name: 'Zed', rank: null },
        { name: 'Skinny', rank: 'back' }
      ]
    });
    const skinny = kept('Skinny', {
      following: 'Zed',
      party: [at('Zed', 'front'), at('Skinny', 'mid')]
    });
    expect(rankActs(zedLeads, [skinny])).toEqual([
      { session: 'skinny', act: 'rank', rank: 'back' }
    ]);
  });

  it('leaves alone a party the roster’s leader is not in', () => {
    const skinnyLeads = roster({
      leader: 'Skinny',
      members: [
        { name: 'Skinny', rank: 'front' },
        { name: 'Bowel', rank: 'mid' },
        { name: 'Archer', rank: null }
      ]
    });
    const bowel = kept('Bowel', { party: [at('Archer', 'mid'), at('Bowel', 'front')] });
    const archer = kept('Archer', { following: 'Bowel' });
    expect(rankActs(skinnyLeads, [bowel, archer])).toEqual([]);
    expect(rankActs(skinnyLeads, [kept('Skinny', { inGame: false }), bowel, archer])).toEqual([]);
  });
});

describe('the keeper', () => {
  it('tries the same act for the same member once per interval', () => {
    let now = 0;
    const ran: RegroupAct[] = [];
    const keeper = new PartyKeeper({
      againMs: () => 20_000,
      run: (act) => {
        ran.push(act);
        return true;
      },
      now: () => now
    });
    const ours = [kept('Fatty', { sees: ['Skinny'] }), kept('Skinny')];
    keeper.check([roster()], () => ours);
    now = 5_000;
    keeper.check([roster()], () => ours);
    now = 21_000;
    keeper.check([roster()], () => ours);
    expect(ran.map((act) => act.act)).toEqual(['invite', 'invite']);
  });

  it('walks nobody by itself, only when Regroup is pressed', () => {
    const ran: RegroupAct[] = [];
    const keeper = new PartyKeeper({
      againMs: () => 20_000,
      run: (act) => {
        ran.push(act);
        return true;
      },
      now: () => 0
    });
    const ours = [
      kept('Fatty', { room: 9, party: [member('Fatty')] }),
      kept('Skinny', { room: 3 })
    ];
    keeper.check([roster()], () => ours);
    expect(ran).toEqual([]);
    expect(keeper.now(roster(), ours)).toBe(1);
    expect(ran).toEqual([{ session: 'skinny', act: 'walk', leader: 'Fatty', to: '1/9' }]);
  });

  it('puts the party back after a sys goto whatever the switch says, walking nobody, for a while', () => {
    let now = 0;
    const ran: RegroupAct[] = [];
    const keeper = new PartyKeeper({
      againMs: () => 20_000,
      run: (act) => {
        ran.push(act);
        return true;
      },
      now: () => now
    });
    const off = roster({ regroup: false });
    const ours = [kept('Fatty', { room: 9, sees: ['Skinny'] }), kept('Skinny', { room: 9 })];
    const elsewhere = [...ours, kept('healbot', { room: 3 })];
    keeper.check([off], () => elsewhere);
    expect(ran).toEqual([]);
    keeper.reform(off, 60_000);
    now = 1_000;
    keeper.check([off], () => elsewhere);
    expect(ran.map((act) => act.act)).toEqual(['invite']);
    now = 61_000;
    keeper.check([off], () => elsewhere);
    expect(ran).toHaveLength(1);
  });
});

describe('Muster', () => {
  const mudops = new Set(['fatty', 'skinny']);
  const mudop = (session: string): boolean => mudops.has(session);

  it('walks ours to the leader’s room, and says why one stays put', () => {
    const fighting = kept('healbot', { room: 4 });
    fighting.character = { ...fighting.character, inCombat: true };
    expect(
      musterActs(
        roster(),
        [kept('Fatty', { room: 9 }), kept('Skinny', { room: 3 }), fighting],
        {
          to: 'leader'
        },
        mudop
      )
    ).toEqual([
      { session: 'fatty', name: 'Fatty', act: 'skip', why: 'isLeader' },
      { session: 'skinny', name: 'Skinny', act: 'walk', to: '1/9' },
      { session: 'healbot', name: 'healbot', act: 'skip', why: 'fighting' }
    ]);
  });

  it('sends each MudOp of ours by sys goto itself, and says why one cannot', () => {
    expect(
      musterActs(
        roster(),
        [kept('Fatty'), kept('Skinny'), kept('healbot')],
        { to: 'place', place: 'kha' },
        mudop
      ).map((act) => [act.name, act.act === 'skip' ? act.why : act.act])
    ).toEqual([
      ['Fatty', 'direct'],
      ['Skinny', 'direct'],
      ['healbot', 'notMudop']
    ]);
  });

  it('sends one of ours that is fighting by sys goto too, the fight broken off first', () => {
    const fighting = kept('Skinny');
    fighting.character = { ...fighting.character, inCombat: true };
    expect(
      musterActs(roster(), [kept('Fatty'), fighting], { to: 'place', place: 'kha' }, mudop).map(
        (act) => [act.name, act.act]
      )
    ).toEqual([
      ['Fatty', 'direct'],
      ['Skinny', 'direct']
    ]);
  });

  it('reaches everybody else travelling with the leader by its @party, ours still directly', () => {
    const fatty = kept('Fatty', { party: [member('Fatty'), member('Skinny'), member('Zed')] });
    const acts = musterActs(
      roster(),
      [fatty, kept('Skinny')],
      { to: 'place', place: 'kha' },
      mudop
    );
    expect(acts.map((act) => [act.name, act.act])).toEqual([
      ['Fatty', 'direct'],
      ['Skinny', 'direct'],
      ['Fatty', 'atParty']
    ]);
    expect(acts.at(-1)).toMatchObject({ session: 'fatty', others: ['Zed'] });
  });

  it('has nowhere to walk while the leader is not one of ours in the game', () => {
    expect(
      musterActs(roster(), [kept('Skinny')], { to: 'leader' }, mudop).map((act) =>
        act.act === 'skip' ? act.why : act.act
      )
    ).toEqual(['leaderUnknown']);
  });
});

describe('a command fanned out (Say to)', () => {
  it('goes to the chosen of ours, and to everybody else by @party only when asked', () => {
    const fatty = kept('Fatty', { party: [member('Fatty'), member('Zed'), member('Skinny')] });
    const ours = [fatty, kept('Skinny'), kept('healbot', { inGame: false })];
    const chosen = new Set(['fatty']);
    expect(
      fanOutActs(roster(), ours, { chosen, others: true }).map((act) => [
        act.name,
        act.act === 'skip' ? act.why : act.act
      ])
    ).toEqual([
      ['Fatty', 'direct'],
      ['Skinny', 'leftOut'],
      ['healbot', 'offline'],
      ['Fatty', 'atParty']
    ]);
    expect(
      fanOutActs(roster(), ours, { chosen, others: false }).some((act) => act.act === 'atParty')
    ).toBe(false);
  });

  it('has no @party to send while the leader is not one of ours', () => {
    const skinny = kept('Skinny', { party: [member('Zed'), member('Skinny')] });
    expect(
      fanOutActs(roster({ leader: 'Zed' }), [skinny], { others: true }).map((act) => act.act)
    ).toEqual(['direct']);
  });
});

describe('Regroup, pressed', () => {
  it('acts at once, even with the switch off and an act tried a moment ago', () => {
    const ran: RegroupAct[] = [];
    const keeper = new PartyKeeper({
      againMs: () => 20_000,
      run: (act) => {
        ran.push(act);
        return true;
      },
      now: () => 0
    });
    const ours = [kept('Fatty', { sees: ['Skinny'] }), kept('Skinny')];
    keeper.check([roster()], () => ours);
    expect(keeper.now(roster({ regroup: false }), ours)).toBe(1);
    expect(ran).toHaveLength(2);
  });
});

/* Fatty disbanded on dev2, and Bowel, played on develop, was back in the party within a fifth of a second (2026-12-06). */
describe('Disband', () => {
  it('tells the members not ours here @forget, then the leader disbands', () => {
    const fatty = kept('Fatty', {
      party: [member('Fatty'), member('Skinny'), member('Bowel'), member('Archer', true)]
    });
    const party = roster({
      members: ['Fatty', 'Skinny', 'Bowel', 'Archer'].map((name) => ({ name, rank: null }))
    });
    expect(disbandActs(party, [fatty, kept('Skinny', { following: 'Fatty' })])).toEqual([
      { session: 'fatty', act: 'forget', name: 'Bowel' },
      { session: 'fatty', act: 'disband' }
    ]);
  });

  it('has each of ours tell a leader not ours here @forget, then leave', () => {
    const party = roster({ leader: 'Bowel' });
    const skinny = kept('Skinny', {
      party: [member('Bowel'), member('Skinny')],
      following: 'Bowel'
    });
    expect(disbandActs(party, [skinny, kept('healbot')])).toEqual([
      { session: 'skinny', act: 'forget', name: 'Bowel' },
      { session: 'skinny', act: 'leave' }
    ]);
  });

  it('has a leader of ours out of the game leave it to the members', () => {
    const fatty = kept('Fatty', { inGame: false });
    const skinny = kept('Skinny', {
      party: [member('Fatty'), member('Skinny')],
      following: 'Fatty'
    });
    expect(disbandActs(roster(), [fatty, skinny])).toEqual([{ session: 'skinny', act: 'leave' }]);
  });
});
