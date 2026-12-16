import { describe, expect, it } from 'vitest';
import { backupAgeDays, backupFileName } from '../src/lib/backup.js';

describe('backup helpers', () => {
  it('names the file with the date', () => {
    expect(backupFileName(new Date('2026-12-16T10:00:00Z'))).toBe('calcettagic-copia-2026-12-16.json');
  });

  it('counts the days since the last copy, and says nothing when there is none or the date is broken', () => {
    const now = new Date('2026-12-16T12:00:00Z');
    expect(backupAgeDays('2026-12-16T08:00:00Z', now)).toBe(0);
    expect(backupAgeDays('2026-12-14T08:00:00Z', now)).toBe(2);
    expect(backupAgeDays('2027-01-01T00:00:00Z', now)).toBe(0);
    expect(backupAgeDays(null, now)).toBeNull();
    expect(backupAgeDays('boh', now)).toBeNull();
  });
});
