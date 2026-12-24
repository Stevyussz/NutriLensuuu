import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildObservationKey,
  hashObserver,
  mergeObservationState,
} from "../src/core/db/community-learning";
import { priceReview } from "./fixtures/price-review";

test("community observation rejects OCR, conflicts, and incomplete labels, and normalizes valid products", () => {
  const valid = buildObservationKey(priceReview);
  assert.ok(valid);
  assert.equal(valid.unit, "ml");
  assert.match(valid.key, /golda\|.*\|200ml/);

  assert.equal(
    buildObservationKey({ ...priceReview, engine: "LOCAL_OCR" }),
    null,
  );
  assert.equal(
    buildObservationKey({
      ...priceReview,
      visionReview: { status: "CONFLICT", differences: [], notice: "Konflik" },
    }),
    null,
  );
  assert.equal(
    buildObservationKey({
      ...priceReview,
      nutrition: { ...priceReview.nutrition, sugarGrams: null },
    }),
    null,
  );
});

test("consensus gate prevents single-user poisoning and requires >=2 consistent unique observers", () => {
  const userA = hashObserver("660000000000000000000001");
  const userB = hashObserver("660000000000000000000002");
  assert.notEqual(userA, userB);

  const first = mergeObservationState(null, userA, 13);
  assert.equal(first.uniqueObservers, 1);
  assert.equal(first.verifiedByConsensus, false);

  // User A scan berulang kali tidak boleh meloloskan konsensus sendirian.
  const repeatA = mergeObservationState(
    {
      observerHashes: first.observerHashes,
      nutrition: { ...priceReview.nutrition, sugarGrams: 13 },
      consistentSugar: first.consistentSugar,
      sightings: first.sightings,
    },
    userA,
    13,
  );
  assert.equal(repeatA.uniqueObservers, 1);
  assert.equal(repeatA.sightings, 2);
  assert.equal(repeatA.verifiedByConsensus, false);

  // User B dengan angka konsisten (selisih <= 1 g) meloloskan konsensus.
  const consensus = mergeObservationState(
    {
      observerHashes: repeatA.observerHashes,
      nutrition: { ...priceReview.nutrition, sugarGrams: 13 },
      consistentSugar: repeatA.consistentSugar,
      sightings: repeatA.sightings,
    },
    userB,
    13.5,
  );
  assert.equal(consensus.uniqueObservers, 2);
  assert.equal(consensus.verifiedByConsensus, true);

  // Angka bertentangan ekstrem (mis. manipulasi 13 g -> 0 g) langsung menggagalkan konsensus.
  const poisoned = mergeObservationState(
    {
      observerHashes: first.observerHashes,
      nutrition: { ...priceReview.nutrition, sugarGrams: 13 },
      consistentSugar: first.consistentSugar,
      sightings: first.sightings,
    },
    userB,
    0,
  );
  assert.equal(poisoned.consistentSugar, false);
  assert.equal(poisoned.verifiedByConsensus, false);
});
