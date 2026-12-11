import test from "node:test";
import assert from "node:assert/strict";
import { calculateDynamicSpeed, type SilenceSkipperConfig } from "../src/lib/player/silence-skipper";
import { deepRecallSearch } from "../src/lib/education/deep-recall";
import { searchKnowledgeBaseForTerm } from "../src/lib/player/argus-glance";

test("god-mode suite: silence skipper, deep recall & glance", async (t) => {
  await t.test("calculates dynamic elastic speed during silence", () => {
    const config: SilenceSkipperConfig = {
      enabled: true,
      baseSpeed: 1.5,
      fastSpeed: 3.0,
      silenceThresholdDb: -32,
      minSilenceDurationSec: 0.4,
    };
    // Loud speech (-15 dB) -> base speed
    const speechSpeed = calculateDynamicSpeed(-15, config);
    assert.equal(speechSpeed, 1.5);

    // Silent pause (-45 dB) -> fast speed
    const silenceSpeed = calculateDynamicSpeed(-45, config);
    assert.equal(silenceSpeed, 3.0);
  });

  await t.test("matches high-yield medical pearls in Argus Glance", () => {
    const result = searchKnowledgeBaseForTerm("pheochromocytoma");
    assert.ok(result.medicalTermDefinition);
    assert.ok(result.medicalTermDefinition.includes("Rule of 10s"));
  });

  await t.test("deep recall searches QBank and study notes cleanly", () => {
    const results = deepRecallSearch("cardiac", 10);
    assert.ok(Array.isArray(results));
  });
});
