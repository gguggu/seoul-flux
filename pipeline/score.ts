import { stateAt } from "../src/shared/evaluate.ts";
import { MOVEMENTS, type Schedule } from "../src/shared/signal.ts";
import type { DaySeries } from "./learn.ts";

/** 시간대(0..23)별 이동류·초 개수. unknown은 모델이 답하지 않은 몫이라 total에 넣지 않는다. */
export type Score = { correct: number[]; total: number[]; unknown: number[] };

export const emptyScore = (): Score => ({ correct: Array(24).fill(0), total: Array(24).fill(0), unknown: Array(24).fill(0) });

/** 그 시간대에 실제로 바뀐 이동류만 센다. 늘 같은 색인 이동류를 넣으면 정확도가 부풀려진다. */
export function score(schedule: Schedule, { lo, hi }: DaySeries): Score {
  const r = emptyScore();
  const predicted = new Uint8Array(MOVEMENTS);
  const actual = (s: number, m: number) => (m < 16 ? lo[s] >>> (2 * m) : hi[s] >>> (2 * (m - 16))) & 3;
  for (let h = 0; h < 24; h++) {
    const seen: number[] = [];
    for (let s = h * 3600; s < (h + 1) * 3600; s++) if (hi[s] >>> 31) seen.push(s);
    const moving: number[] = [];
    for (let m = 0; m < MOVEMENTS; m++) {
      let green = 0, red = 0;
      for (const s of seen) { const x = actual(s, m); if (x === 1) green++; else if (x === 3) red++; }
      if (green > seen.length / 50 && red > seen.length / 50) moving.push(m);
    }
    if (!moving.length) continue;
    for (const s of seen) {
      stateAt(schedule, s, predicted);
      if (predicted.every((x) => x === 0)) { r.unknown[h] += moving.length; continue; }
      r.total[h] += moving.length;
      for (const m of moving) if (predicted[m] === actual(s, m)) r.correct[h]++;
    }
  }
  return r;
}
