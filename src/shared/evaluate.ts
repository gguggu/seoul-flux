import { MOVEMENTS, type Runs, type Schedule, type State } from "./signal.ts";

/** 그 시각에 쓰는 계획 번호. 모르면 -1. */
export function planAt(schedule: Schedule, second: number): number {
  const minute = Math.floor(second / 60);
  let plan = -1;
  for (const [start, k] of schedule.segments) {
    if (start > minute) break;
    plan = k;
  }
  return plan;
}

export function runAt(runs: Runs, position: number): State {
  let state: State = 0;
  for (const [start, s] of runs) {
    if (start > position) break;
    state = s;
  }
  return state;
}

/** 이동류 24개의 상태. out을 넘기면 재사용한다. */
export function stateAt(schedule: Schedule | undefined, second: number, out = new Uint8Array(MOVEMENTS)): Uint8Array {
  out.fill(0);
  const plan = schedule?.plans[planAt(schedule, second)];
  if (!plan) return out;
  const position = Math.floor(second) % plan.cycle;
  for (const [m, runs] of plan.moves) out[m] = runAt(runs, position);
  return out;
}
