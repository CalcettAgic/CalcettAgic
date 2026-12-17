import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CHAMPION_THEME, checkSourceFile, championUrl, isChampionPath, newChampionPath, themeOf,
} from '../src/lib/champion.js';

const PLAYER = '0a1b2c3d-1111-4222-8333-444455556666';
const FILE = '0a1b2c3d-1111-4222-8333-444455556667';
const BASE = 'https://abc.supabase.co';

describe('champion urls', () => {
  it('builds the public url only for a well-formed path', () => {
    expect(championUrl(`${PLAYER}/${FILE}.png`, BASE)).toBe(`${BASE}/storage/v1/object/public/champions/${PLAYER}/${FILE}.png`);
    expect(championUrl(`${PLAYER}/${FILE}.png`, `${BASE}/`)).toBe(`${BASE}/storage/v1/object/public/champions/${PLAYER}/${FILE}.png`);
    for (const bad of [null, undefined, '', 'x.png', `${PLAYER}/${FILE}.jpg`, `${PLAYER}/../${FILE}.png`, `https://evil.example.com/${FILE}.png`,
      `${PLAYER}/${FILE}.png?x=1`, `${PLAYER}/${FILE}.png\n`, `/${PLAYER}/${FILE}.png`]) {
      expect(isChampionPath(bad)).toBe(false);
      expect(championUrl(bad, BASE)).toBeNull();
    }
    expect(championUrl(`${PLAYER}/${FILE}.png`, '')).toBeNull();
  });

  it('generates upload paths accepted by the same rule, one folder per player', () => {
    const path = newChampionPath(PLAYER);
    expect(path.startsWith(`${PLAYER}/`)).toBe(true);
    expect(isChampionPath(path)).toBe(true);
    expect(newChampionPath(PLAYER)).not.toBe(path);
  });

  it('uses a single pitch background for every champion card, whatever theme the database still holds', () => {
    expect(themeOf({ champion_theme: 'rossonero' })).toBe('campo');
    expect(themeOf(undefined)).toBe('campo');
    expect(CHAMPION_THEME).toBe('campo');
  });

  it('has the pitch background style, and none of the old team colours', () => {
    const css = readFileSync(join(import.meta.dirname, '..', 'src', 'styles', 'main.css'), 'utf8');
    expect(css).toContain('.champion--campo');
    for (const old of ['nerazzurro', 'rossonero', 'bianconero', 'giallorosso', 'biancoceleste', 'granata', 'rossoblu', 'gialloblu', 'neroverde', 'theme-chip']) {
      expect(css, old).not.toContain(old);
    }
  });
});

describe('checkSourceFile', () => {
  it('accepts only a PNG within the size limit', () => {
    expect(checkSourceFile(null)).toMatch(/Scegli/);
    expect(checkSourceFile({ type: 'image/jpeg', size: 1000 })).toMatch(/PNG/);
    expect(checkSourceFile({ type: 'image/png', size: 25 * 1024 * 1024 })).toMatch(/troppo grande/);
    expect(checkSourceFile({ type: 'image/png', size: 1800 * 1024 })).toBeNull();
  });
});
