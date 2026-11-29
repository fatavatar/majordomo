/**
 * What our tables have put on the engine's records, so it can be taken off
 * again (2026-11-29).
 *
 * A row of our monster or item table is put on MegaMUD's record as its
 * details dialog would have edited it, and what the row does not say is left
 * as the record has it (`ruleOnto`, `applyItemRule`). Put on again over the
 * same records, a row with a switch turned off, a spell cleared, or the row
 * removed said nothing, so the record kept what the last row had set: the
 * edit was saved, and the character played on the old one until the
 * databases were read afresh at the next start.
 *
 * A layer remembers, for each record it changed, the value each field had
 * before — of `flags`, only the bits it changed, so a bit the engine sets in
 * play is left alone — and `takeOff` puts them back. The tables are then put
 * on afresh: what a row stopped saying goes back to the record's own.
 */

interface Was {
  fields: Record<string, unknown>;
  /** The `flags` bits this layer changed, and what they were. */
  bits: number;
  flags: number;
}

export class RecordLayer<R extends object> {
  private readonly was = new Map<R, Was>();

  /** `apply` on `rec`, what it changes remembered for `takeOff`. */
  put(rec: R, apply: (rec: R) => void): void {
    const record = rec as Record<string, unknown>;
    const before = { ...record };
    apply(rec);
    let was = this.was.get(rec);
    for (const key of Object.keys(record)) {
      const then = before[key];
      const now = record[key];
      if (then === now) continue;
      was ??= { fields: {}, bits: 0, flags: 0 };
      if (key === 'flags' && typeof then === 'number' && typeof now === 'number') {
        // Only bits not already held: the first value is the record's own.
        const changed = (then ^ now) & ~was.bits;
        was.flags |= then & changed;
        was.bits |= changed;
      } else if (!(key in was.fields)) was.fields[key] = then;
    }
    if (was !== undefined) this.was.set(rec, was);
  }

  /** Every record as it was before this layer. */
  takeOff(): void {
    for (const [rec, was] of this.was) {
      const record = rec as Record<string, unknown>;
      Object.assign(record, was.fields);
      if (was.bits !== 0 && typeof record['flags'] === 'number')
        record['flags'] = (record['flags'] & ~was.bits) | was.flags;
    }
    this.was.clear();
  }

  /** The records were replaced by fresh ones, which carry nothing of this layer. */
  forget(): void {
    this.was.clear();
  }
}
