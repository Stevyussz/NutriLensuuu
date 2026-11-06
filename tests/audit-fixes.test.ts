import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { prepareLabelImage } from "../src/core/ai/photo-extraction";
import { enforceClientLimit } from "../src/core/security/shared-rate-limiter";
import { HttpError } from "../src/core/security/errors";

const request = (ip?: string) =>
  new Request("http://localhost/api/auth/login", {
    method: "POST",
    headers: ip ? { "x-forwarded-for": ip } : {},
  });

test("foto label dikirim ke vision sebagai JPEG dan maksimal 2400px", async () => {
  const big = await sharp({
    create: { width: 4000, height: 3000, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  const prepared = await prepareLabelImage(big);
  // JPEG selalu diawali byte FF D8 FF
  assert.deepEqual([...prepared.bytes.subarray(0, 3)], [0xff, 0xd8, 0xff]);
  assert.equal(Math.max(prepared.width, prepared.height), 2400);
});

test("tanpa proxy, ember rate limit bersama dilonggarin 10x biar pengunjung ga saling ngeblok", async () => {
  delete process.env.TRUST_PROXY;
  delete process.env.VERCEL;
  const scope = `test-direct-${Date.now()}`;
  // limit 2 -> karena IP ga diketahui ("direct"), jadi 20 request
  for (let i = 0; i < 20; i++) await enforceClientLimit(request(), scope, 2);
  await assert.rejects(
    () => enforceClientLimit(request(), scope, 2),
    (error) => error instanceof HttpError && error.status === 429,
  );
});

test("di belakang proxy, limit per IP tetap pake angka aslinya", async () => {
  process.env.TRUST_PROXY = "true";
  try {
    const scope = `test-proxy-${Date.now()}`;
    await enforceClientLimit(request("10.0.0.1"), scope, 2);
    await enforceClientLimit(request("10.0.0.1"), scope, 2);
    await assert.rejects(
      () => enforceClientLimit(request("10.0.0.1"), scope, 2),
      (error) => error instanceof HttpError && error.status === 429,
    );
    // IP lain punya jatah sendiri
    await enforceClientLimit(request("10.0.0.2"), scope, 2);
  } finally {
    delete process.env.TRUST_PROXY;
  }
});
