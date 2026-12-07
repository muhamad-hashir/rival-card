-- Rival Card: Additive migration for complete Career Statistics persistence
-- Ensures losses, best_streak, and rival_calls survive app reinstalls and cloud syncs.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS losses INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS best_streak INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS rival_calls INTEGER NOT NULL DEFAULT 0;

-- Safe idempotent backfill from existing counters
UPDATE public.profiles
SET
  losses = GREATEST(COALESCE(losses, 0), GREATEST(0, COALESCE(games_played, 0) - COALESCE(wins, 0))),
  best_streak = GREATEST(COALESCE(best_streak, 0), COALESCE(win_streak, 0));
