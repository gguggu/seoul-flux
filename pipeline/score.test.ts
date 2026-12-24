import { expect, it } from "vitest";
import { DAY, type Schedule } from "../src/shared/signal.ts";
import { SEEN } from "./scan.ts";
import { score } from "./score.ts";

const schedule: Schedule = { plans: [{ cycle: 100, moves: [[0, [[0, 1], [50, 3]]], [1, [[0, 3]]]] }], segments: [[0, 0], [60, -1]] };

it("바뀌는 이동류만 세고, 모르는 시간은 정확도와 따로 센다", () => {
  const lo = new Uint32Array(DAY), hi = new Uint32Array(DAY);
  for (let s = 0; s < 7200; s++) {
    lo[s] = (s % 100 < 60 ? 1 : 3) | (3 << 2); // 실제로는 녹색이 10초 길다. 이동류 1은 항상 적색
    hi[s] = SEEN;
  }
  const r = score(schedule, { lo, hi });
  expect(r.total[0]).toBe(3600);
  expect(r.correct[0]).toBe(3240);
  expect(r.unknown[0]).toBe(0);
  expect([r.total[1], r.unknown[1]]).toEqual([0, 3600]);
  expect(r.total[2]).toBe(0);
});
