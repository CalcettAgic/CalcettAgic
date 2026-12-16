import { describe, expect, it } from 'vitest';
import { checkPhotoFile, photoPaths } from '../src/lib/photos.js';

describe('photos', () => {
  it('builds the two archive paths of a photo from the match and the photo id', () => {
    expect(photoPaths('m1', 'p1')).toEqual({ full: 'm1/p1.jpg', thumb: 'm1/p1_t.jpg' });
  });

  it('accepts only images up to 30 MB, and says which file is the problem', () => {
    expect(checkPhotoFile(null)).toMatch(/Scegli/);
    expect(checkPhotoFile({ name: 'a.pdf', type: 'application/pdf', size: 10 })).toBe('"a.pdf" non è un\'immagine.');
    expect(checkPhotoFile({ name: 'big.jpg', type: 'image/jpeg', size: 31 * 1024 * 1024 })).toMatch(/troppo grande/);
    expect(checkPhotoFile({ name: 'ok.heic', type: 'image/heic', size: 4 * 1024 * 1024 })).toBeNull();
  });
});
