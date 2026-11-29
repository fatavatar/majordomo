import { describe, expect, it } from 'vitest';

import { flagOn, flagPressed } from '../ruleFlags';

describe('a switch on a row over the realm’s', () => {
  it('turns off for this character what the realm has on, and back', () => {
    expect(flagOn(undefined, true)).toBe(true);
    expect(flagPressed(undefined, true)).toBe(false);
    expect(flagOn(false, true)).toBe(false);
    expect(flagPressed(false, true)).toBeUndefined();
  });

  it('is on or unsaid where the realm says nothing', () => {
    expect(flagPressed(undefined, undefined)).toBe(true);
    expect(flagPressed(true, undefined)).toBeUndefined();
    expect(flagPressed(true, false)).toBeUndefined();
  });
});
