import { test } from "node:test";
import assert from "node:assert/strict";
import { estimateSharpness } from "../src/core/image-sharpness";

function makeSolidOrSmooth(width: number, height: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const v = Math.round(120 + (x / width) * 15);
      buf[i] = v;
      buf[i + 1] = v;
      buf[i + 2] = v;
      buf[i + 3] = 255;
    }
  }
  return buf;
}

function makeSharpTextGrid(width: number, height: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const isInk = x % 4 < 2 && y % 6 < 3;
      const v = isInk ? 20 : 245;
      buf[i] = v;
      buf[i + 1] = v;
      buf[i + 2] = v;
      buf[i + 3] = 255;
    }
  }
  return buf;
}

test("estimateSharpness flags blurry smooth frames and accepts sharp high-contrast label text", () => {
  const blurry = estimateSharpness(makeSolidOrSmooth(120, 120), 120, 120);
  assert.equal(blurry.blurry, true);
  assert.ok(blurry.variance < 35);

  const sharp = estimateSharpness(makeSharpTextGrid(120, 120), 120, 120);
  assert.equal(sharp.blurry, false);
  assert.ok(sharp.variance > 1000);
});
