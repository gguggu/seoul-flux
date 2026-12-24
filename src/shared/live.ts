import { DIRECTIONS, KINDS, movementIndex, type State, stateCode } from "./signal.ts";

/** 한 교차로의 실측. until(epoch ms)이 지나면 그 이동류는 더 이상 실측이 아니다. */
export type Reading = { id: number; at: number; moves: [movement: number, state: State, until: number][] };
export type LiveResponse = { now: number; readings: Reading[] };

/** 이보다 오래된 전송은 통신이 끊긴 장비의 마지막 값이다. */
export const STALE_MS = 60_000;
const UNTIMED_MS = 10_000;
/** SAE J2735 TimeMark: 36000은 1시간 이상, 36001은 모름 */
const TIME_UNKNOWN = 36_000;

const FIELDS = DIRECTIONS.flatMap((d, i) => KINDS.map((k, j) => {
  const prefix = `${d.toLowerCase()}${k[0]}${k[1].toLowerCase()}sg`;
  return { movement: movementIndex(i, j), state: `${prefix}StatNm`, remaining: `${prefix}RmdrCs` };
}));

export function parseRow(row: Record<string, unknown>): Reading | null {
  const id = Number(row.itstId), at = Number(row.trsmUtcTime);
  if (!id || !at) return null;
  const moves: Reading["moves"] = [];
  for (const f of FIELDS) {
    const name = row[f.state];
    if (typeof name !== "string" || !name) continue;
    const r = row[f.remaining];
    const timed = typeof r === "number" && r >= 0 && r < TIME_UNKNOWN;
    moves.push([f.movement, stateCode(name), at + (timed ? r * 100 : UNTIMED_MS)]);
  }
  return moves.length ? { id, at, moves } : null;
}
