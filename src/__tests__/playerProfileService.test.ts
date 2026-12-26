// src/__tests__/playerProfileService.test.ts
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  isEligibleCareerStatMatch,
  playerProfileService,
  resolveMatchRewardType,
  AVATAR_OPTIONS,
  getAvatarConfig,
} from '../services/playerProfileService';
import { supabase } from '../services/supabase';
import { forgetMissingColumns } from '../services/cloudProfile';

describe('Player Profile Service (Guest Profile System)', () => {
  beforeEach(async () => {
    await playerProfileService.resetProfile();
  });

  it('initializes default guest profile with 0 stats and default avatar', async () => {
    const profile = await playerProfileService.getProfile();
    assert.ok(profile.id, 'Profile should have a unique ID');
    assert.strictEqual(profile.nickname, 'Player');
    assert.strictEqual(profile.avatarId, 'fox');
    assert.deepStrictEqual(profile.unlockedAvatars, ['fox', 'bot']);
    assert.strictEqual(profile.isGuest, true);
    assert.strictEqual(profile.stats.gamesPlayed, 0);
    assert.strictEqual(profile.stats.wins, 0);
    assert.strictEqual(profile.stats.winStreak, 0);
  });

  it('updates and persists nickname with trimming and 16-char limit', async () => {
    const updated = await playerProfileService.updateNickname('  AcePlayer  ');
    assert.strictEqual(updated.nickname, 'AcePlayer');

    // Verify persistence via getProfile
    const fetched = await playerProfileService.getProfile();
    assert.strictEqual(fetched.nickname, 'AcePlayer');

    // Test max length trimming (16 chars)
    const longName = await playerProfileService.updateNickname('SuperUltraChampionPlayer');
    assert.strictEqual(longName.nickname.length, 16);
    assert.strictEqual(longName.nickname, 'SuperUltraChampi');

    // Fallback to 'Player' on empty string
    const empty = await playerProfileService.updateNickname('   ');
    assert.strictEqual(empty.nickname, 'Player');
  });

  it('updates avatar only with unlocked valid avatar IDs and falls back on invalid', async () => {
    const updated = await playerProfileService.updateAvatar('avatar_2');
    assert.strictEqual(updated.avatarId, 'bot');

    const config = getAvatarConfig(updated.avatarId);
    assert.strictEqual(config.id, 'bot');
    assert.strictEqual(config.emoji, '🤖');

    // Locked avatar cannot be equipped directly without unlocking
    const lockedAttempt = await playerProfileService.updateAvatar('avatar_4');
    assert.strictEqual(lockedAttempt.avatarId, 'bot');

    // Invalid avatar id fallback
    const invalid = await playerProfileService.updateAvatar('invalid_avatar_999');
    assert.strictEqual(invalid.avatarId, 'fox');
  });

  it('records match wins correctly and tracks win streaks', async () => {
    // 1st win
    let p = await playerProfileService.recordMatchResult(true);
    assert.strictEqual(p.stats.gamesPlayed, 1);
    assert.strictEqual(p.stats.wins, 1);
    assert.strictEqual(p.stats.winStreak, 1);

    // 2nd win (streak = 2)
    p = await playerProfileService.recordMatchResult(true);
    assert.strictEqual(p.stats.gamesPlayed, 2);
    assert.strictEqual(p.stats.wins, 2);
    assert.strictEqual(p.stats.winStreak, 2);

    // 1 loss (streak resets to 0, gamesPlayed = 3, wins = 2)
    p = await playerProfileService.recordMatchResult(false);
    assert.strictEqual(p.stats.gamesPlayed, 3);
    assert.strictEqual(p.stats.wins, 2);
    assert.strictEqual(p.stats.winStreak, 0);

    // 1 win after loss (streak becomes 1)
    p = await playerProfileService.recordMatchResult(true);
    assert.strictEqual(p.stats.gamesPlayed, 4);
    assert.strictEqual(p.stats.wins, 3);
    assert.strictEqual(p.stats.winStreak, 1);
  });

  it('dispatches subscriber notifications upon profile mutation', async () => {
    const notifications: string[] = [];
    const unsubscribe = playerProfileService.subscribe((profile) => {
      notifications.push(profile.nickname);
    });

    await playerProfileService.updateNickname('NovaStriker');
    assert.ok(notifications.includes('NovaStriker'));

    unsubscribe();
    const countBefore = notifications.length;
    await playerProfileService.updateNickname('Ghost');
    assert.strictEqual(notifications.length, countBefore, 'Should not notify after unsubscribe');
  });

  it('provides avatar options list with required assets and emojis', () => {
    assert.strictEqual(AVATAR_OPTIONS.length, 12);
    for (const opt of AVATAR_OPTIONS) {
      assert.ok(opt.id.length > 0);
      assert.ok(opt.emoji.length > 0);
      assert.ok(opt.label.length > 0);
      assert.ok(opt.bgColor.startsWith('#'));
      assert.ok(opt.requiredLevel >= 1);
      assert.ok(opt.coinCost >= 0);
    }
  });

  it('mirrors to window.localStorage when available on web preview', async () => {
    // Mock global window.localStorage
    const mockStorage: Record<string, string> = {};
    (globalThis as any).window = {
      localStorage: {
        getItem: (k: string) => mockStorage[k] ?? null,
        setItem: (k: string, v: string) => { mockStorage[k] = v; },
        removeItem: (k: string) => { delete mockStorage[k]; },
      },
    };

    await playerProfileService.updateNickname('WebHero');
    const stored = (globalThis as any).window.localStorage.getItem('@rival_card_guest_player_profile_v1');
    assert.ok(stored, 'Should persist directly to localStorage');
    const parsed = JSON.parse(stored);
    assert.strictEqual(parsed.nickname, 'WebHero');

    delete (globalThis as any).window;
  });

  it('tracks losses, winRate, bestStreak, rivalCalls, and enforces matchId idempotency', async () => {
    let p = await playerProfileService.recordMatchResult(true, {
      matchId: 'mp_match_1',
      rivalCalls: 1,
    });
    assert.strictEqual(p.stats.gamesPlayed, 1);
    assert.strictEqual(p.stats.wins, 1);
    assert.strictEqual(p.stats.losses, 0);
    assert.strictEqual(p.stats.winRate, 100);
    assert.strictEqual(p.stats.winStreak, 1);
    assert.strictEqual(p.stats.bestStreak, 1);
    assert.strictEqual(p.stats.rivalCalls, 1);

    // Duplicate matchId must NOT double-count
    p = await playerProfileService.recordMatchResult(true, {
      matchId: 'mp_match_1',
      rivalCalls: 1,
    });
    assert.strictEqual(p.stats.gamesPlayed, 1);
    assert.strictEqual(p.stats.wins, 1);
    assert.strictEqual(p.stats.rivalCalls, 1);

    // Loss increments losses, resets winStreak, preserves bestStreak=1, updates winRate=50%
    p = await playerProfileService.recordMatchResult(false, {
      matchId: 'mp_match_2',
      rivalCalls: 2,
    });
    assert.strictEqual(p.stats.gamesPlayed, 2);
    assert.strictEqual(p.stats.wins, 1);
    assert.strictEqual(p.stats.losses, 1);
    assert.strictEqual(p.stats.winRate, 50);
    assert.strictEqual(p.stats.winStreak, 0);
    assert.strictEqual(p.stats.bestStreak, 1);
    assert.strictEqual(p.stats.rivalCalls, 3);
  });

  it('allows Career Stats strictly for public human-vs-human multiplayer matches only', () => {
    // Qualifying public human-vs-human Quick Match
    assert.strictEqual(
      isEligibleCareerStatMatch({
        gameMode: 'multiplayer',
        isQuickMatch: true,
        isPrivateSeries: false,
        localPlayerId: 'user_1',
        players: [
          { id: 'user_1', isBot: false },
          { id: 'user_2', isBot: false },
        ],
      }),
      true
    );

    // Excluded: Private Room match
    assert.strictEqual(
      isEligibleCareerStatMatch({
        gameMode: 'multiplayer',
        isQuickMatch: false,
        isPrivateSeries: true,
        localPlayerId: 'user_1',
        players: [
          { id: 'user_1', isBot: false },
          { id: 'user_2', isBot: false },
        ],
      }),
      false
    );

    // Excluded: Solo vs Bot
    assert.strictEqual(
      isEligibleCareerStatMatch({
        gameMode: 'vs_bot',
        isQuickMatch: false,
        isPrivateSeries: false,
        localPlayerId: 'p1',
        players: [
          { id: 'p1', isBot: false },
          { id: 'bot_1', isBot: true },
        ],
      }),
      false
    );

    // Included: Quick Match vs any of the 20 human-named undercover bots increments Career Stats & Win Streak
    assert.strictEqual(
      isEligibleCareerStatMatch({
        gameMode: 'vs_bot',
        isQuickMatch: true,
        isPrivateSeries: false,
        localPlayerId: 'user_1',
        players: [
          { id: 'user_1', isBot: false },
          { id: 'qm_bot_hamza', name: 'Hamza_OP', isBot: true, countsTowardCareerStats: true },
        ],
      }),
      true
    );

    // Excluded: Quick Match every-3rd/4th rotation vs 3 named signature bots (NovaBot, CyberBot, EchoBot)
    // leaves Career Stats untouched while still earning online_ranked XP & Coins
    for (const sigBot of [
      { id: 'bot_nova', name: 'NovaBot', isBot: true, countsTowardCareerStats: false },
      { id: 'bot_cyber', name: 'CyberBot', isBot: true, countsTowardCareerStats: false },
      { id: 'bot_echo', name: 'EchoBot', isBot: true, countsTowardCareerStats: false },
    ]) {
      assert.strictEqual(
        isEligibleCareerStatMatch({
          gameMode: 'vs_bot',
          isQuickMatch: true,
          isPrivateSeries: false,
          localPlayerId: 'user_1',
          players: [{ id: 'user_1', isBot: false }, sigBot],
        }),
        false
      );
    }

    // Identical online_ranked reward tier across human, undercover bot, and signature bot Quick Matches
    assert.strictEqual(resolveMatchRewardType({ gameMode: 'multiplayer', isQuickMatch: true }), 'online_ranked');
    assert.strictEqual(resolveMatchRewardType({ gameMode: 'vs_bot', isQuickMatch: true }), 'online_ranked');
    assert.strictEqual(resolveMatchRewardType({ gameMode: 'vs_bot', isQuickMatch: false }), 'bot');
    assert.strictEqual(resolveMatchRewardType({ gameMode: 'multiplayer', isQuickMatch: false }), 'custom_private');
    assert.strictEqual(resolveMatchRewardType({ gameMode: 'pass_and_play', isQuickMatch: false }), 'pass_and_play');

    // Excluded: Local Pass & Play
    assert.strictEqual(
      isEligibleCareerStatMatch({
        gameMode: 'pass_and_play',
        isQuickMatch: false,
        isPrivateSeries: false,
        localPlayerId: 'p1',
        players: [
          { id: 'p1', isBot: false },
          { id: 'p2', isBot: false },
        ],
      }),
      false
    );
  });

  it('Quick Match rewards vs undercover bot update stats+streak, while signature bot awards Coins/XP only', async () => {
    // 1. Win vs undercover Quick Match bot -> increments gamesPlayed, wins, winStreak AND awards 100 XP + 50 Coins
    const undercoverEligible = isEligibleCareerStatMatch({
      gameMode: 'vs_bot',
      isQuickMatch: true,
      isPrivateSeries: false,
      localPlayerId: 'local_p1',
      players: [
        { id: 'local_p1', isBot: false },
        { id: 'qm_bot_aarav', name: 'Aarav_OP', isBot: true, countsTowardCareerStats: true },
      ],
    });
    assert.strictEqual(undercoverEligible, true);
    await playerProfileService.recordMatchResult(true, { matchId: 'qm_undercover_1' });
    await playerProfileService.awardMatchRewards(
      true,
      8,
      resolveMatchRewardType({ gameMode: 'vs_bot', isQuickMatch: true })
    );

    let profile = await playerProfileService.getProfile();
    assert.strictEqual(profile.stats.gamesPlayed, 1);
    assert.strictEqual(profile.stats.wins, 1);
    assert.strictEqual(profile.stats.winStreak, 1);
    assert.strictEqual(profile.coins, 400); // 250 + 50 match + 100 level-up bonus

    // 2. Win vs named signature bot (NovaBot) in Quick Match -> awards online_ranked Coins/XP, stats & winStreak unchanged
    const novaEligible = isEligibleCareerStatMatch({
      gameMode: 'vs_bot',
      isQuickMatch: true,
      isPrivateSeries: false,
      localPlayerId: 'local_p1',
      players: [
        { id: 'local_p1', isBot: false },
        { id: 'bot_nova', name: 'NovaBot', isBot: true, countsTowardCareerStats: false },
      ],
    });
    assert.strictEqual(novaEligible, false);
    if (novaEligible) {
      await playerProfileService.recordMatchResult(true, { matchId: 'qm_nova_2' });
    }
    const novaRewards = await playerProfileService.awardMatchRewards(
      true,
      10,
      resolveMatchRewardType({ gameMode: 'vs_bot', isQuickMatch: true })
    );
    assert.strictEqual(novaRewards.earnedXp, 100);
    assert.strictEqual(novaRewards.earnedCoins, 50);

    profile = await playerProfileService.getProfile();
    assert.strictEqual(profile.stats.gamesPlayed, 1, 'NovaBot must not increment gamesPlayed');
    assert.strictEqual(profile.stats.wins, 1, 'NovaBot must not increment wins');
    assert.strictEqual(profile.stats.winStreak, 1, 'NovaBot must not alter winStreak');
    assert.strictEqual(profile.coins, 450, 'NovaBot Quick Match win still awards +50 Coins');

    // 3. Loss vs signature bot (EchoBot) -> awards online_ranked loss Coins/XP (+25 XP, +10 Coins), preserves winStreak=1
    const echoEligible = isEligibleCareerStatMatch({
      gameMode: 'vs_bot',
      isQuickMatch: true,
      isPrivateSeries: false,
      localPlayerId: 'local_p1',
      players: [
        { id: 'local_p1', isBot: false },
        { id: 'bot_echo', name: 'EchoBot', isBot: true, countsTowardCareerStats: false },
      ],
    });
    assert.strictEqual(echoEligible, false);
    await playerProfileService.awardMatchRewards(
      false,
      12,
      resolveMatchRewardType({ gameMode: 'vs_bot', isQuickMatch: true })
    );

    profile = await playerProfileService.getProfile();
    assert.strictEqual(profile.stats.gamesPlayed, 1);
    assert.strictEqual(profile.stats.wins, 1);
    assert.strictEqual(profile.stats.winStreak, 1, 'Signature bot loss must not reset winStreak');
    assert.strictEqual(profile.coins, 460, 'Signature bot Quick Match loss awards +10 Coins');
  });

  it('serializes concurrent recordMatchResult and awardMatchRewards without overwriting stats or coins', async () => {
    // Play 6 wins + 2 losses concurrently with reward payouts (mirroring Quick Match end-of-match calls)
    for (let i = 1; i <= 6; i++) {
      await Promise.all([
        playerProfileService.recordMatchResult(true, { matchId: `race_win_${i}` }),
        playerProfileService.awardMatchRewards(true, 10, 'online_ranked'),
      ]);
    }
    for (let i = 1; i <= 2; i++) {
      await Promise.all([
        playerProfileService.recordMatchResult(false, { matchId: `race_loss_${i}` }),
        playerProfileService.awardMatchRewards(false, 12, 'online_ranked'),
      ]);
    }

    const persisted = await playerProfileService.getProfile(true);
    assert.strictEqual(persisted.stats.gamesPlayed, 8);
    assert.strictEqual(persisted.stats.wins, 6);
    assert.strictEqual(persisted.stats.losses, 2);
    assert.strictEqual(persisted.stats.winRate, 75);
    assert.strictEqual(persisted.stats.winStreak, 0);
    assert.strictEqual(persisted.stats.bestStreak, 6);
    assert.ok(persisted.coins > 250, 'Coins from online_ranked matches must not be clobbered');
  });

  it('never overwrites remote cloud stats if migrateAndLinkGuestAccount fetch fails, and preserves bestStreak & re-links idempotently', async () => {
    const origFrom = supabase.from;
    const origGetSession = supabase.auth.getSession;
    const savedRows: any[] = [];
    /** A save of an existing row: update(...).eq(...).select('id') */
    const saveRequest = (answer: () => object) => {
      const request: any = { eq: () => request, is: () => request, select: async () => answer() };
      return request;
    };

    try {
      // 1. Simulate transient remote fetch failure during sign-in -> MUST NOT save an empty guest over cloud!
      const save = (row: any) => {
        savedRows.push(row);
        return saveRequest(() => ({ data: [{ id: 'cloud_user_99' }], error: null }));
      };
      (supabase as any).from = () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: null,
              error: { code: '500', message: 'network error' },
            }),
          }),
        }),
        update: save,
        insert: save,
      });
      (supabase.auth as any).getSession = async () => ({
        data: { session: { user: { id: 'cloud_user_99' } } },
      });

      await playerProfileService.migrateAndLinkGuestAccount({
        id: 'cloud_user_99',
        email: 'user99@example.com',
      });
      await playerProfileService.flushCloudSave();
      assert.strictEqual(playerProfileService.getCloudStatus().state, 'waiting');
      assert.strictEqual(savedRows.length, 0, 'Must never overwrite Supabase when remote fetch failed');

      // 2. Restore with remote best_streak=6, then verify re-linking same account ID does NOT double-count
      await playerProfileService.resetProfile();
      const restored = await playerProfileService.migrateAndLinkGuestAccount(
        { id: 'cloud_user_99', email: 'user99@example.com' },
        {
          id: 'cloud_user_99',
          email: 'user99@example.com',
          nickname: 'CardShark',
          avatar_id: 'dragon',
          level: 5,
          current_xp: 200,
          xp_to_next_level: 500,
          coins: 1200,
          gems: 20,
          games_played: 8,
          wins: 6,
          losses: 2,
          win_streak: 0,
          best_streak: 6,
          rival_calls: 4,
        }
      );
      assert.strictEqual(restored.stats.gamesPlayed, 8);
      assert.strictEqual(restored.stats.wins, 6);
      assert.strictEqual(restored.stats.losses, 2);
      assert.strictEqual(restored.stats.bestStreak, 6);
      assert.strictEqual(restored.stats.winRate, 75);

      const relinked = await playerProfileService.migrateAndLinkGuestAccount(
        { id: 'cloud_user_99', email: 'user99@example.com' },
        {
          id: 'cloud_user_99',
          email: 'user99@example.com',
          games_played: 8,
          wins: 6,
          losses: 2,
          win_streak: 0,
          best_streak: 6,
          level: 5,
          current_xp: 200,
          coins: 1200,
          gems: 20,
          inventory: {},
        }
      );
      assert.strictEqual(relinked.stats.gamesPlayed, 8, 'Re-linking same cloud user must not double-count matches');
      assert.strictEqual(relinked.stats.wins, 6);

      // 3. Verify the save falls back cleanly when remote schema lacks best_streak/losses/rival_calls columns
      let sawFullPayloadError = false;
      let fallbackSaveSucceeded = false;
      const missingColumns = ['losses', 'best_streak', 'rival_calls'];
      (supabase as any).from = () => ({
        update: (row: any) =>
          saveRequest(() => {
            const missing = missingColumns.find((column) => column in row);
            if (missing) {
              sawFullPayloadError = true;
              return {
                data: null,
                error: { code: 'PGRST204', message: `Could not find the '${missing}' column of 'profiles'` },
              };
            }
            fallbackSaveSucceeded = true;
            return { data: [{ id: 'cloud_user_99' }], error: null };
          }),
      });

      const updated = await playerProfileService.recordMatchResult(true, { matchId: 'schema_fallback_9' });
      assert.strictEqual(updated.stats.gamesPlayed, 9);
      assert.strictEqual(updated.stats.wins, 7);
      await playerProfileService.flushCloudSave();
      assert.strictEqual(sawFullPayloadError, true);
      assert.strictEqual(fallbackSaveSucceeded, true);
      assert.strictEqual(playerProfileService.getCloudStatus().state, 'saved');
    } finally {
      forgetMissingColumns();
      (supabase as any).from = origFrom;
      (supabase.auth as any).getSession = origGetSession;
    }
  });

  it('signing out and signing back into the same account preserves exact stats/currencies with zero doubling', async () => {
    const accountRemote = {
      id: 'same_user_double_guard',
      email: 'same@rivalcard.com',
      nickname: 'RivalKing',
      avatar_id: 'dragon',
      unlocked_avatars: ['fox', 'bot', 'dragon'],
      level: 5,
      current_xp: 220,
      xp_to_next_level: 500,
      coins: 1850,
      gems: 45,
      games_played: 8,
      wins: 6,
      losses: 2,
      win_streak: 4,
      best_streak: 6,
      rival_calls: 3,
      updated_at: new Date().toISOString(),
    };

    const firstLogin = await playerProfileService.migrateAndLinkGuestAccount(
      { id: accountRemote.id, email: accountRemote.email },
      accountRemote
    );
    assert.strictEqual(firstLogin.coins, 1850);
    assert.strictEqual(firstLogin.gems, 45);
    assert.strictEqual(firstLogin.stats.gamesPlayed, 8);
    assert.strictEqual(firstLogin.stats.wins, 6);
    assert.strictEqual(firstLogin.stats.bestStreak, 6);

    // Sign out clears local user state cleanly
    const guestAfterSignOut = await playerProfileService.signOut();
    assert.strictEqual(guestAfterSignOut.isGuest, true);
    assert.strictEqual(guestAfterSignOut.coins, 250);
    assert.strictEqual(guestAfterSignOut.stats.gamesPlayed, 0);

    // Sign back into the exact same account -> values remain 1x (never 2x!)
    const secondLogin = await playerProfileService.migrateAndLinkGuestAccount(
      { id: accountRemote.id, email: accountRemote.email },
      accountRemote
    );
    assert.strictEqual(secondLogin.coins, 1850);
    assert.strictEqual(secondLogin.gems, 45);
    assert.strictEqual(secondLogin.level, 5);
    assert.strictEqual(secondLogin.currentXp, 220);
    assert.strictEqual(secondLogin.stats.gamesPlayed, 8);
    assert.strictEqual(secondLogin.stats.wins, 6);
    assert.strictEqual(secondLogin.stats.losses, 2);
    assert.strictEqual(secondLogin.stats.winStreak, 4);
    assert.strictEqual(secondLogin.stats.bestStreak, 6);
  });

  it('switching from Account A to Account B isolates stats, currencies, avatars, and inventory completely', async () => {
    const accountA = {
      id: 'account_alpha_001',
      email: 'alpha@rivalcard.com',
      nickname: 'AlphaRich',
      avatar_id: 'dragon',
      unlocked_avatars: ['fox', 'bot', 'dragon', 'champ'],
      level: 12,
      current_xp: 900,
      xp_to_next_level: 1200,
      coins: 9900,
      gems: 250,
      games_played: 50,
      wins: 40,
      losses: 10,
      win_streak: 8,
      best_streak: 14,
      rival_calls: 22,
      unlocked_items: ['card_back_classic', 'card_back_golden'],
      updated_at: '2026-12-01T10:00:00.000Z',
    };

    const accountBExisting = {
      id: 'account_beta_002',
      email: 'beta@rivalcard.com',
      nickname: 'BetaFresh',
      avatar_id: 'fox',
      unlocked_avatars: ['fox', 'bot'],
      level: 2,
      current_xp: 40,
      xp_to_next_level: 200,
      coins: 310,
      gems: 15,
      games_played: 3,
      wins: 1,
      losses: 2,
      win_streak: 0,
      best_streak: 1,
      rival_calls: 0,
      unlocked_items: ['card_back_classic'],
      updated_at: '2026-12-01T10:05:00.000Z',
    };

    // Sign into rich Account A
    const loggedA = await playerProfileService.migrateAndLinkGuestAccount(
      { id: accountA.id, email: accountA.email },
      accountA
    );
    assert.strictEqual(loggedA.coins, 9900);
    assert.strictEqual(loggedA.stats.wins, 40);

    // Sign out of Account A and sign into Account B (existing row)
    await playerProfileService.signOut();
    const loggedB = await playerProfileService.migrateAndLinkGuestAccount(
      { id: accountBExisting.id, email: accountBExisting.email },
      accountBExisting
    );

    assert.strictEqual(loggedB.id, accountBExisting.id);
    assert.strictEqual(loggedB.nickname, 'BetaFresh');
    assert.strictEqual(loggedB.coins, 310, 'Account B must never inherit Account A coins');
    assert.strictEqual(loggedB.gems, 15, 'Account B must never inherit Account A gems');
    assert.strictEqual(loggedB.level, 2, 'Account B must never inherit Account A level');
    assert.strictEqual(loggedB.stats.gamesPlayed, 3);
    assert.strictEqual(loggedB.stats.wins, 1);
    assert.strictEqual(loggedB.stats.bestStreak, 1);
    assert.deepStrictEqual(loggedB.unlockedAvatars, ['fox', 'bot']);

    // Sign out of Account B and sign into brand-new Account C (no remote row yet)
    await playerProfileService.signOut();
    const loggedC = await playerProfileService.migrateAndLinkGuestAccount(
      { id: 'account_gamma_003', email: 'gamma@rivalcard.com', user_metadata: { full_name: 'GammaNew' } },
      null
    );
    assert.strictEqual(loggedC.coins, 250);
    assert.strictEqual(loggedC.gems, 10);
    assert.strictEqual(loggedC.level, 1);
    assert.strictEqual(loggedC.stats.gamesPlayed, 0);
    assert.strictEqual(loggedC.stats.wins, 0);
    assert.deepStrictEqual(loggedC.unlockedAvatars, ['fox', 'bot']);
  });

  it('replaying the same matchId across recordMatchResult and awardMatchRewards is strictly idempotent across reloads', async () => {
    const matchId = 'qm_replay_guard_42';

    const statsFirst = await playerProfileService.recordMatchResult(true, {
      matchId,
      rivalCalls: 2,
    });
    const rewardFirst = await playerProfileService.awardMatchRewards(true, 9, 'online_ranked', {
      matchId,
    });
    assert.strictEqual(statsFirst.stats.gamesPlayed, 1);
    assert.strictEqual(statsFirst.stats.wins, 1);
    assert.strictEqual(rewardFirst.earnedXp, 100);
    assert.strictEqual(rewardFirst.earnedCoins, 50);

    const profileAfterFirst = await playerProfileService.getProfile(true);
    const expectedCoins = profileAfterFirst.coins;
    const expectedGems = profileAfterFirst.gems;
    const expectedLevel = profileAfterFirst.level;
    const expectedXp = profileAfterFirst.currentXp;

    // Replay same matchId again (simulating remount / reload) -> must be strict no-op
    const statsReplay = await playerProfileService.recordMatchResult(true, {
      matchId,
      rivalCalls: 2,
    });
    const rewardReplay = await playerProfileService.awardMatchRewards(true, 9, 'online_ranked', {
      matchId,
    });

    assert.strictEqual(rewardReplay.earnedXp, 0);
    assert.strictEqual(rewardReplay.earnedCoins, 0);
    assert.strictEqual(rewardReplay.bonusCoins, 0);
    assert.strictEqual(rewardReplay.bonusGems, 0);
    assert.strictEqual(rewardReplay.leveledUp, false);
    assert.strictEqual(statsReplay.stats.gamesPlayed, 1);
    assert.strictEqual(statsReplay.stats.wins, 1);
    assert.strictEqual(statsReplay.stats.winStreak, 1);
    assert.strictEqual(statsReplay.stats.rivalCalls, 2);

    const profileAfterReplay = await playerProfileService.getProfile(true);
    assert.strictEqual(profileAfterReplay.coins, expectedCoins);
    assert.strictEqual(profileAfterReplay.gems, expectedGems);
    assert.strictEqual(profileAfterReplay.level, expectedLevel);
    assert.strictEqual(profileAfterReplay.currentXp, expectedXp);
  });

  it('disables Android Auto Backup (allowBackup: false) in Expo native configuration', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const appJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'app.json'), 'utf8'));
    assert.strictEqual(appJson.expo?.android?.allowBackup, false);
  });
});
