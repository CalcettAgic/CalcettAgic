import { describe, expect, it } from 'vitest';
import { matchScore, suggestEntry } from '../src/lib/rosterMatch.js';

const entry = (id, full_name) => ({ id, full_name });
const roster = [entry('1', 'Anna Bianchi'), entry('2', 'Marco Verdi'), entry('3', 'Luca Neri'), entry('4', 'Marco Rossi'), entry('5', 'Piergiulio')];

describe('suggestEntry', () => {
  it('recognises the colleague from the Google name, even with other word order or accents', () => {
    expect(suggestEntry({ full_name: 'Anna Bianchi', email: 'x@gmail.com' }, roster)).toMatchObject({ entry: { id: '1' }, score: 100 });
    expect(suggestEntry({ full_name: 'Bianchi Anna', email: 'x@gmail.com' }, roster).entry.id).toBe('1');
    expect(suggestEntry({ full_name: 'LÚCA NÉRI', email: 'x@gmail.com' }, roster).entry.id).toBe('3');
  });

  it('recognises the colleague from the email when the Google name is useless', () => {
    expect(suggestEntry({ full_name: 'Boh', email: 'anna.bianchi92@gmail.com' }, roster)).toMatchObject({ entry: { id: '1' }, reason: 'dalla sua email' });
    expect(suggestEntry({ full_name: '', email: 'verdimarco@gmail.com' }, roster).entry.id).toBe('2');
    expect(suggestEntry({ full_name: '', email: 'mverdi@gmail.com' }, roster)).toMatchObject({ entry: { id: '2' }, score: 65 });
  });

  it('works for colleagues listed with a single name, only when it is long enough to be meaningful', () => {
    expect(suggestEntry({ full_name: 'Piergiulio S.', email: 'x@gmail.com' }, roster).entry.id).toBe('5');
    expect(suggestEntry({ full_name: 'Gigi', email: 'x@gmail.com' }, [entry('9', 'Gigi')])).toBeNull();
  });

  it('proposes nothing when it is not sure: only the first name, a surname alone, or two equally good candidates', () => {
    expect(suggestEntry({ full_name: 'Marco', email: 'marco@gmail.com' }, roster)).toBeNull();
    expect(suggestEntry({ full_name: 'Rossi', email: 'x@gmail.com' }, roster)).toBeNull();
    expect(suggestEntry({ full_name: 'Giulia Verdi', email: 'x@gmail.com' }, roster)).toBeNull();
    const twins = [entry('a', 'Mario Rossi'), entry('b', 'Mario Rossi')];
    expect(suggestEntry({ full_name: 'Mario Rossi', email: 'x@gmail.com' }, twins)).toBeNull();
    expect(suggestEntry({ full_name: 'Anna Bianchi', email: 'x@gmail.com' }, [])).toBeNull();
  });

  it('gives no score to empty names and to people with nothing in common', () => {
    expect(matchScore({ full_name: 'Anna', email: 'a@x.it' }, entry('z', ''))).toEqual({ score: 0, reason: null });
    expect(matchScore({ full_name: 'Zeta', email: 'z@x.it' }, entry('1', 'Anna Bianchi')).score).toBe(0);
  });
});
