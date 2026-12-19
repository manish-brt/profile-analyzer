import { beforeEach, describe, expect, it } from 'vitest';
import { allowSmart, PER_DAY, PER_IP_PER_HOUR, resetLimits } from './rateLimit';

const HOUR = 60 * 60 * 1000;
beforeEach(resetLimits);

describe('allowSmart', () => {
  it('allows up to the hourly limit per IP, then refuses, then allows again after an hour', () => {
    expect(allowSmart('a', PER_IP_PER_HOUR, 0)).toBe(true);
    expect(allowSmart('a', 1, 1000)).toBe(false);
    expect(allowSmart('b', 1, 1000)).toBe(true); // other people are not affected
    expect(allowSmart('a', 1, HOUR + 1)).toBe(true);
  });

  it('a 3-photo request is all or nothing', () => {
    expect(allowSmart('a', PER_IP_PER_HOUR - 2, 0)).toBe(true);
    expect(allowSmart('a', 3, 1)).toBe(false);
    expect(allowSmart('a', 2, 2)).toBe(true);
  });

  it('caps the whole instance per day, across IPs', () => {
    for (let i = 0; i < PER_DAY / 10; i++) expect(allowSmart(`ip${i}`, 10, i)).toBe(true);
    expect(allowSmart('new', 1, 1000)).toBe(false);
    expect(allowSmart('new', 1, 24 * HOUR + 1000)).toBe(true);
  });
});
