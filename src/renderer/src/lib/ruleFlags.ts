/**
 * A switch on a character's own monster or item row, over the realm's
 * (2026-11-29).
 *
 * A row is laid over the realm's field by field (`mergeMonsterRules`), so a
 * switch the row leaves unsaid is the realm's. The editor's chips could only
 * turn a switch on or leave it unsaid, so a switch the realm's table had on
 * could not be turned off for one character: Bowel told the forgotten dragon
 * slayer was an enemy still never fought it, the realm's row calling it not
 * hostile. A chip shows the switch as it will be, and its press saves only a
 * difference from the realm's.
 */

/** Whether the switch is on, the row's word over the realm's. */
export function flagOn(own: boolean | undefined, beneath: boolean | undefined): boolean {
  return own ?? beneath ?? false;
}

/** The row's word after a press: unsaid where it now agrees with the realm's. */
export function flagPressed(
  own: boolean | undefined,
  beneath: boolean | undefined
): boolean | undefined {
  const next = !flagOn(own, beneath);
  return next === (beneath ?? false) ? undefined : next;
}
