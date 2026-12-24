import { stateAt } from "./shared/evaluate.ts";
import type { Reading } from "./shared/live.ts";
import { type Intersection, type Model, MOVEMENTS, movementIndex, type Road } from "./shared/signal.ts";

export type Approach = { id: number; direction: number; path: [number, number][] };

const METERS_PER_DEGREE = 111_320;

/** 도로 형상과 신호 모델을 묶어, 시각마다 접근로별 색을 정한다. */
export class SignalField {
  readonly approaches: Approach[];
  readonly names = new Map<number, string>();
  /** 접근로별 색. 직진 신호가 없으면 좌회전 신호다 */
  readonly states: Uint8Array;
  /** 접근로별 직진 신호만 */
  readonly straight: Uint8Array;
  readonly centers = new Map<number, [lon: number, lat: number]>();
  /** 지금 화면에 실측으로 나오는 교차로 */
  measured: number[] = [];
  /** 지금 화면에 예측으로 나오는 교차로 수 */
  predicted = 0;
  private byIntersection: { id: number; from: number; to: number }[] = [];
  private scratch = new Uint8Array(MOVEMENTS);
  private live = new Uint8Array(MOVEMENTS);

  constructor(intersections: Intersection[], roads: Road[]) {
    for (const [id, name, lat, lon] of intersections) { this.names.set(id, name); this.centers.set(id, [lon, lat]); }
    this.approaches = roads.filter(([id]) => this.centers.has(id)).sort((a, b) => a[0] - b[0]).map(([id, direction, offsets]) => {
      const [lon, lat] = this.centers.get(id)!;
      const east = METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180);
      const path: [number, number][] = [];
      for (let i = 0; i < offsets.length; i += 2) path.push([lon + offsets[i] / east, lat + offsets[i + 1] / METERS_PER_DEGREE]);
      return { id, direction, path };
    });
    this.approaches.forEach(({ id }, i) => {
      const last = this.byIntersection.at(-1);
      if (last?.id === id) last.to = i + 1;
      else this.byIntersection.push({ id, from: i, to: i + 1 });
    });
    this.states = new Uint8Array(this.approaches.length);
    this.straight = new Uint8Array(this.approaches.length);
  }

  /** 그 시각에 유효한 실측이 있는 이동류는 실측으로, 나머지는 모델로 채운다. */
  statesOf(id: number, model: Model, second: number, reading: Reading | undefined, epoch: number) {
    const states = stateAt(model.schedules[id], second, this.scratch);
    this.live.fill(0);
    if (reading && epoch >= reading.at) for (const [m, state, until] of reading.moves) if (epoch < until) { states[m] = state; this.live[m] = 1; }
    return { states, live: this.live };
  }

  /** 화면에 쓸 상태와 실측/예측 개수를 갱신한다. */
  update(model: Model, second: number, readings: ReadonlyMap<number, Reading> = new Map(), epoch = 0) {
    this.measured = [];
    this.predicted = 0;
    for (const { id, from, to } of this.byIntersection) {
      const { states: s, live } = this.statesOf(id, model, second, readings.get(id), epoch);
      let known = false, measured = false;
      for (let i = from; i < to; i++) {
        const straight = movementIndex(this.approaches[i].direction, 0), left = straight + 1;
        // 직진 신호가 없는 접근로(삼거리의 끝 등)는 좌회전 신호로 칠한다
        const used = s[straight] ? straight : left;
        this.straight[i] = s[straight];
        this.states[i] = s[used];
        if (s[used]) { known = true; measured ||= live[used] === 1; }
      }
      if (measured) this.measured.push(id);
      else if (known) this.predicted++;
    }
  }

  /** 화면은 그대로 두고 직진 신호만 out에 채운다. 흐름을 지난 시각부터 계산할 때 쓴다. */
  fillStraight(out: Uint8Array, model: Model, second: number, readings: ReadonlyMap<number, Reading>, epoch: number) {
    for (const { id, from, to } of this.byIntersection) {
      const { states } = this.statesOf(id, model, second, readings.get(id), epoch);
      for (let i = from; i < to; i++) out[i] = states[movementIndex(this.approaches[i].direction, 0)];
    }
  }
}
