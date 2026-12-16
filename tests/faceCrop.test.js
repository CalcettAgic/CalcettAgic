import { describe, expect, it } from 'vitest';
import { faceFrame, findFace } from '../src/lib/faceCrop.js';

const W = 216;
const H = 288;

// Figura trasparente con pelle (224,172,140): un disco per il volto e rettangoli per altre macchie color pelle.
function figure({ face, blobs = [] }) {
  const data = new Uint8ClampedArray(W * H * 4);
  const paint = (x, y) => data.set([224, 172, 140, 255], (y * W + x) * 4);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      if ((x - face.x) ** 2 + (y - face.y) ** 2 <= face.r ** 2) paint(x, y);
      if (blobs.some((b) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h)) paint(x, y);
    }
  }
  return data;
}

describe('findFace', () => {
  it('finds the centre and size of the face, wherever the character is posed', () => {
    for (const face of [{ x: 108, y: 70, r: 40 }, { x: 70, y: 150, r: 36 }]) {
      const found = findFace(figure({ face }), W, H);
      expect(found.cx * W).toBeCloseTo(face.x, -1);
      expect(found.cy * H).toBeGreaterThan(face.y - 40);
      expect(found.cy * H).toBeLessThan(face.y + 40);
      expect(found.size * W).toBeGreaterThan(face.r);
      expect(found.size * W).toBeLessThan(face.r * 2.2);
    }
  });

  it('prefers the face over a bigger skin-coloured object lower down', () => {
    const found = findFace(figure({ face: { x: 120, y: 60, r: 38 }, blobs: [{ x: 20, y: 130, w: 50, h: 150 }] }), W, H);
    expect(found.cx * W).toBeGreaterThan(90);
  });

  it('returns null when there is no skin at all', () => {
    expect(findFace(new Uint8ClampedArray(W * H * 4), W, H)).toBeNull();
  });
});

describe('faceFrame', () => {
  it('puts the face in the middle of the circle, whatever its position in the picture', () => {
    const { width, left, top } = faceFrame({ cx: 0.4, cy: 0.2, size: 0.35, aspect: 4 / 3 });
    expect(left + 0.4 * width).toBeCloseTo(50);
    expect(top + 0.2 * (4 / 3) * width).toBeCloseTo(50);
    expect(width).toBeGreaterThan(100);
  });
});
