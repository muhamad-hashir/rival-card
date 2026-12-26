// src/utils/winPicture.ts - What stands on the picture a winner can share. Null for everybody who did not win.
import type { Player, SeriesState } from '../types';
import { getSeriesStandings, isSeriesNaturallyCompleted } from './seriesEngine';

export interface WinPictureRow {
  id: string;
  name: string;
  avatarId?: string;
  detail: string;
}

export interface WinPictureContent {
  winner: { id: string; name: string; avatarId?: string };
  /** Stands below the name of the winner. */
  headline: string;
  rows: WinPictureRow[];
}

const toSeat = ({ id, name, avatarId }: Player) => ({ id, name, avatarId });

/** Quick Match and bot matches. `sortedPlayers`: as in the standings on the screen. */
export function getMatchWinPicture(
  winner: Player | null,
  sortedPlayers: Player[],
  localPlayerId: string | undefined
): WinPictureContent | null {
  if (!winner || !localPlayerId || winner.id !== localPlayerId) return null;
  return {
    winner: toSeat(winner),
    headline: 'WON THE MATCH!',
    rows: sortedPlayers.map((player) => {
      const cards = `${player.hand.length} ${player.hand.length === 1 ? 'card' : 'cards'} left`;
      return { ...toSeat(player), detail: player.id === winner.id ? 'WINNER' : cards };
    }),
  };
}

/** Friends' rooms: the winner of the match, and after the last match only the champion of the series. */
export function getSeriesWinPicture(
  series: SeriesState | null | undefined,
  roundWinner: Player | null,
  localPlayerId: string
): WinPictureContent | null {
  // A series that ended because everybody left has no real champion
  if (!series?.isPrivateSeries || series.seriesEndedEarly) return null;
  const standings = getSeriesStandings(series);
  const isFinal = isSeriesNaturallyCompleted(series) || series.currentMatchNumber >= series.totalMatches;
  const winnerId = isFinal ? standings[0]?.playerId : roundWinner?.id;
  const winner = standings.find(({ playerId }) => playerId === localPlayerId);
  if (!winner || winnerId !== localPlayerId) return null;
  return {
    winner: { id: winner.playerId, name: winner.name, avatarId: winner.avatarId },
    headline: isFinal ? 'SERIES CHAMPION!' : `WON MATCH ${series.currentMatchNumber} OF ${series.totalMatches}!`,
    rows: standings.map(({ playerId, name, avatarId, totalPoints }) => ({
      id: playerId,
      name,
      avatarId,
      detail: `${totalPoints} pts`,
    })),
  };
}
