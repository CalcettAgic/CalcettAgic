import { describe, expect, it } from 'vitest';
import { driveEmbedUrl, driveFileUrl, driveFolderUrl, isDriveId, taggedPlayers } from '../src/lib/drive.js';
import { parseRoute, resolveView } from '../src/lib/access.js';

describe('drive', () => {
  it('builds Google Drive urls only from a plausible id', () => {
    expect(driveEmbedUrl('1AbCdEfGhIjKlMn')).toBe('https://drive.google.com/file/d/1AbCdEfGhIjKlMn/preview');
    expect(driveFileUrl('1AbCdEfGhIjKlMn')).toBe('https://drive.google.com/file/d/1AbCdEfGhIjKlMn/view');
    expect(driveFolderUrl('1AbCdEfGhIjKlMn')).toBe('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMn');
    for (const bad of [null, undefined, '', 'short', 'a/b/../c1234567', '1AbCdEfGhIjKlMn" onload="x', 'https://evil.example.com/x']) {
      expect(isDriveId(bad)).toBe(false);
      expect(driveEmbedUrl(bad)).toBeNull();
      expect(driveFileUrl(bad)).toBeNull();
      expect(driveFolderUrl(bad)).toBeNull();
    }
  });

  it('flattens tagged players and ignores ex members', () => {
    const p = { id: 'p1', full_name: 'Mario' };
    expect(taggedPlayers({ players: [{ player: p }, { player: null }] })).toEqual([p]);
    expect(taggedPlayers({})).toEqual([]);
  });
});

describe('highlights route', () => {
  it('is available to every active member', () => {
    expect(parseRoute('#/highlights')).toEqual({ name: 'highlights', id: null });
    expect(resolveView({ session: {}, profile: { status: 'active', app_role: 'user' }, route: { name: 'highlights' } })).toBe('highlights');
  });
});
