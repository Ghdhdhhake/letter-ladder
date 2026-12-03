// Letter Ladder tuning: short game, three rounds, par-based scoring.
export const ROUNDS = [
  { len: 4, minDist: 3, maxDist: 5 },
  { len: 4, minDist: 4, maxDist: 6 },
  { len: 5, minDist: 3, maxDist: 5 },
];
export const ROUND_BASE_SCORE = 100; // points for finishing a round at par
export const MOVE_PENALTY = 25; // lost per move over par
export const TIME_BONUS_PER_SEC = 5; // per second under 60s in a round
export const TIME_BONUS_CAP_SEC = 60;
