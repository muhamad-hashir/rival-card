// src/__tests__/rewardCountUp.test.ts - Count-up must always end on the saved reward and stay display-only
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getLevelBeforeReward, getLevelFrame, getLevelUpProgress } from '../utils/rewardCountUp';

const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');

/** Same rule the game uses: each level needs level * 100 XP. */
function award(level: number, xp: number, earnedXp: number) {
  let newLevel = level;
  let currentXp = xp + earnedXp;
  while (currentXp >= newLevel * 100) {
    currentXp -= newLevel * 100;
    newLevel += 1;
  }
  return { earnedXp, newLevel, currentXp, xpToNextLevel: newLevel * 100 };
}

describe('Match rewards count-up', () => {
  test('starts at the old level, only moves forward and ends on the saved result', () => {
    for (let level = 1; level <= 12; level++) {
      for (let xp = 0; xp < level * 100; xp += 5) {
        for (const earned of [0, 5, 20, 25, 100, 200]) {
          const result = award(level, xp, earned);
          const before = getLevelBeforeReward(result);
          assert.deepEqual(before, { level, currentXp: xp });

          let last = -1;
          for (let step = 0; step <= 30; step++) {
            const frame = getLevelFrame(before, result, step / 30);
            const score = frame.level * 1000 + frame.pct;
            assert.ok(score >= last - 1e-9, 'level and bar never go backwards');
            assert.ok(frame.pct >= 0 && frame.pct <= 100);
            last = score;
          }
          const end = getLevelFrame(before, result, 1);
          assert.deepEqual(
            [end.level, end.currentXp, end.xpToNextLevel],
            [result.newLevel, result.currentXp, result.xpToNextLevel]
          );
          if (result.newLevel > level) {
            const popAt = getLevelUpProgress(result);
            assert.equal(getLevelFrame(before, result, Math.min(1, popAt + 1e-6)).level, result.newLevel);
          }
        }
      }
    }
  });

  test('a rewarded ad ends the count-up and never waits for it', () => {
    const modal = read('src/components/GameOverModal.tsx');
    assert.ok(modal.includes('isWatchingAd || claimedBonus !== null'));
    const adHandler = modal.slice(modal.indexOf('const handleWatchRewardedAd'), modal.indexOf('const seriesCompletedNaturally'));
    assert.ok(!/countUp|setTimeout/i.test(adHandler));
  });

  test('has no access to rewards, storage or ads', () => {
    for (const file of ['src/components/MatchRewardCountUp.tsx', 'src/utils/rewardCountUp.ts']) {
      const imports = read(file).match(/from '[^']+'/g)?.join(' ') ?? '';
      assert.ok(!/services|supabase|storage/i.test(imports), `${file} must stay display-only`);
    }
  });
});
