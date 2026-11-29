import assert from "node:assert/strict";
import { test } from "node:test";
import { computeUserLevel, levelProgressPercent } from "./user-level.ts";

test("weights bank uploads and merges far higher than raw practice volume", () => {
  const fresh = computeUserLevel({ uploads: 0, merges: 0, practiced: 120 });
  assert.equal(fresh.level, 1);
  assert.equal(fresh.xp, 12);

  const activePractitioner = computeUserLevel({ uploads: 0, merges: 0, practiced: 560 });
  assert.equal(activePractitioner.level, 2);
  assert.equal(activePractitioner.xp, 56);

  // Single upload (120 XP) + modest practice beats 500+ practice-only user
  const singleUploader = computeUserLevel({ uploads: 1, merges: 0, practiced: 350 });
  assert.equal(singleUploader.level, 3);
  assert.equal(singleUploader.xp, 155);

  const coreContributor = computeUserLevel({ uploads: 1, merges: 2, practiced: 439 });
  assert.equal(coreContributor.level, 4);
  assert.equal(coreContributor.xp, 343);

  const seniorContributor = computeUserLevel({ uploads: 4, merges: 1, practiced: 200 });
  assert.equal(seniorContributor.level, 5);
  assert.equal(seniorContributor.xp, 590);

  const master = computeUserLevel({ uploads: 8, merges: 0, practiced: 100 });
  assert.equal(master.level, 6);
  assert.equal(master.nextLevelXp, null);
  assert.equal(levelProgressPercent(master), 100);
});
