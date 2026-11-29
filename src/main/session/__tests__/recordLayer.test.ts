import { describe, expect, it } from 'vitest';

import { RecordLayer } from '../recordLayer';

describe('a layer put on records', () => {
  it('takes off what it changed, and only that', () => {
    const layer = new RecordLayer<{ name: string; flags: number; max: number }>();
    const rec = { name: 'orc', flags: 0b0001, max: 0 };
    layer.put(rec, (r) => {
      r.flags |= 0b0100;
      r.max = 5;
    });
    layer.put(rec, (r) => (r.max = 7));
    rec.flags |= 0b1000;
    layer.takeOff();
    expect(rec).toEqual({ name: 'orc', flags: 0b1001, max: 0 });
  });

  it('keeps a bit it set to what it already was', () => {
    const layer = new RecordLayer<{ flags: number }>();
    const rec = { flags: 0b0100 };
    layer.put(rec, (r) => (r.flags |= 0b0100));
    layer.takeOff();
    expect(rec.flags).toBe(0b0100);
  });
});
