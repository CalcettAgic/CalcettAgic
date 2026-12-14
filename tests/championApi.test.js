import { describe, expect, it } from 'vitest';
import { removeChampion, replaceChampion } from '../src/lib/api.js';
import { isChampionPath } from '../src/lib/champion.js';

const PLAYER = '0a1b2c3d-1111-4222-8333-444455556666';
const OLD = `${PLAYER}/0a1b2c3d-1111-4222-8333-444455556667.png`;

// Archivio e database finti: tengono il percorso del profilo e i file nel bucket.
function fakeBackend({ profilePath = OLD, rpcFails = false, rpcLosesResponse = false, removeError = null } = {}) {
  const state = { path: profilePath, files: new Set(profilePath ? [profilePath] : []), uploads: [], removed: [] };
  const sb = {
    from: () => {
      const q = { select: () => q, eq: () => q, maybeSingle: () => Promise.resolve({ data: { champion_path: state.path }, error: null }) };
      return q;
    },
    rpc: (name, args) => {
      if (name !== 'admin_set_champion') return Promise.resolve({ data: null, error: null });
      if (rpcFails) return Promise.resolve({ data: null, error: { message: 'File non trovato: caricalo prima' } });
      state.path = args.p_path;
      return rpcLosesResponse ? Promise.reject(new Error('Failed to fetch')) : Promise.resolve({ data: null, error: null });
    },
    storage: {
      from: () => ({
        upload: (path) => { state.files.add(path); state.uploads.push(path); return Promise.resolve({ error: null }); },
        remove: (paths) => {
          state.removed.push(...paths);
          if (removeError) return Promise.resolve({ error: { message: removeError } });
          paths.forEach((p) => state.files.delete(p));
          return Promise.resolve({ error: null });
        },
      }),
    },
  };
  return { sb, state };
}

describe('replaceChampion', () => {
  it('uploads to the player folder, links it and deletes the file the database pointed to', async () => {
    const { sb, state } = fakeBackend();
    const { path, warning } = await replaceChampion(sb, PLAYER, new Blob(['x']));
    expect(isChampionPath(path)).toBe(true);
    expect(path.startsWith(`${PLAYER}/`)).toBe(true);
    expect(state.path).toBe(path);
    expect([...state.files]).toEqual([path]);
    expect(warning).toBeNull();
  });

  it('deletes the old file read from the database, not one remembered by a stale page', async () => {
    const other = `${PLAYER}/0a1b2c3d-1111-4222-8333-444455556999.png`;
    const { sb, state } = fakeBackend({ profilePath: other });
    await replaceChampion(sb, PLAYER, new Blob(['x']));
    expect(state.removed).toEqual([other]);
  });

  it('removes the new upload when the database refuses it, keeping the current one', async () => {
    const { sb, state } = fakeBackend({ rpcFails: true });
    await expect(replaceChampion(sb, PLAYER, new Blob(['x']))).rejects.toThrow(/non trovato/);
    expect(state.path).toBe(OLD);
    expect([...state.files]).toEqual([OLD]);
  });

  it('keeps the new file when the database saved it but the answer was lost', async () => {
    const { sb, state } = fakeBackend({ rpcLosesResponse: true });
    await expect(replaceChampion(sb, PLAYER, new Blob(['x']))).rejects.toThrow(/Failed to fetch/);
    expect(state.files.has(state.path)).toBe(true);
    expect(state.removed).toEqual([]);
  });

  it('reports a warning when the old file could not be deleted', async () => {
    const { sb } = fakeBackend({ removeError: 'forbidden' });
    const { warning } = await replaceChampion(sb, PLAYER, new Blob(['x']));
    expect(warning).toMatch(/non è stato eliminato.*forbidden/);
  });
});

describe('removeChampion', () => {
  it('clears the link and deletes the file, or warns when deletion fails', async () => {
    const ok = fakeBackend();
    expect((await removeChampion(ok.sb, PLAYER)).warning).toBeNull();
    expect(ok.state.path).toBeNull();
    expect(ok.state.files.size).toBe(0);

    const failing = fakeBackend({ removeError: 'boom' });
    expect((await removeChampion(failing.sb, PLAYER)).warning).toMatch(/boom/);
    expect(failing.state.path).toBeNull();
  });
});
