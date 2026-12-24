import { describe, expect, it } from "vitest";
import { DAY, type Schedule, type State } from "../src/shared/signal.ts";
import { type DaySeries, learn } from "./learn.ts";
import { SEEN } from "./scan.ts";

type Signal = (second: number) => [ns: State, ew: State];
const cycle = (c: number, offset = 0): Signal => (t) => {
  const p = (t + offset) % c;
  const g = Math.floor(c * 0.55);
  return [p < g - 3 ? 1 : p < g ? 2 : 3, p < g ? 3 : p < c - 3 ? 1 : 2];
};

/** NT 직진(0)과 ET 직진(3)을 채운다. keep이 거짓인 분은 통째로 비운다. */
function series(signal: Signal, keep: (minute: number) => boolean): DaySeries {
  const lo = new Uint32Array(DAY), hi = new Uint32Array(DAY);
  for (let s = 0; s < DAY; s++) if (keep(Math.floor(s / 60))) {
    const [a, b] = signal(s);
    lo[s] = a | (b << 6);
    hi[s] = SEEN;
  }
  return { lo, hi };
}
const scattered = (rate: number, seed: number) => (m: number) => ((Math.imul(m + seed * 7919, 2654435761) >>> 16) % 100) < rate * 100;

function at(s: Schedule, second: number, movement: number): number {
  const minute = second / 60;
  const plan = s.plans[s.segments.findLast(([m]) => m <= minute)![1]];
  const p = second % plan.cycle;
  return plan.moves.find(([m]) => m === movement)![1].findLast(([start]) => start <= p)![1];
}

describe("learn", () => {
  it("60%의 분이 없어도 주기를 찾고 빈 구간을 맞힌다", () => {
    const truth = cycle(140, 33);
    const s = learn([series(truth, scattered(0.4, 1))]);
    expect(s.segments).toEqual([[0, 0]]);
    expect(s.plans.map((p) => p.cycle)).toEqual([140]);
    let ok = 0;
    for (let t = 0; t < DAY; t += 7) ok += Number(at(s, t, 0) === truth(t)[0] && at(s, t, 3) === truth(t)[1]);
    expect(ok / Math.ceil(DAY / 7)).toBeGreaterThan(0.99);
  });

  it("시간대 계획이 바뀌는 시각을 5분 이내로 찾는다", () => {
    const change = 7 * 3600 + 20 * 60;
    const [a, b] = [cycle(140), cycle(160, 50)];
    const both: Signal = (t) => (t < change ? a(t) : b(t));
    const s = learn([series(both, scattered(0.4, 1)), series(both, scattered(0.4, 2))]);
    expect(s.segments).toHaveLength(2);
    expect(Math.abs(s.segments[1][0] - change / 60)).toBeLessThanOrEqual(5);
    expect(s.segments.map(([, p]) => s.plans[p].cycle)).toEqual([140, 160]);
  });

  it("데이터가 전혀 없으면 모름이다", () => {
    expect(learn([series(cycle(140), () => false)])).toEqual({ plans: [], segments: [[0, -1]] });
  });

  it("데이터가 1시간 넘게 빈 구간은 모름이다", () => {
    const s = learn([series(cycle(120), (m) => m < 1260)]);
    expect(s.segments).toEqual([[0, 0], [1260, -1]]);
  });

  it("상태가 바뀌지 않는 교차로는 상수로 남는다", () => {
    const s = learn([series(() => [1, 0], () => true)]);
    expect(s.segments).toEqual([[0, 0]]);
    expect(s.plans[0].moves).toEqual([[0, [[0, 1]]]]);
  });
});
