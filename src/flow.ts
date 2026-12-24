import type { Leg } from "./network.ts";

/** 시속 50km (m/s) */
export const SPEED = 50 / 3.6;
/** 같은 정지선에서 다음 빛이 출발하기까지의 간격(초) */
export const HEADWAY = 8;
/** 한 번에 이어 달리는 최대 거리. 순환 도로에서 끝없이 도는 것을 막는다 */
const MAX_RUN = 12_000;
const TAIL = 90;

/**
 * 녹색에 정지선을 떠난 빛이 시속 50km로 달리다 적색을 만나면 사라진다.
 * 실제 차량이 아니라, 신호가 얼마나 이어지는지를 보여주는 계산이다.
 */
export class Flow {
  count = 0;
  /** 멈추지 않고 달려온 거리(m) */
  run = new Float32Array(1024);
  private leg = new Int32Array(1024);
  private distance = new Float32Array(1024);
  private time = 0;
  private lastPass: Float64Array;
  private legs: Leg[];

  constructor(legs: Leg[]) {
    this.legs = legs;
    this.lastPass = new Float64Array(legs.length).fill(-Infinity);
  }

  reset() {
    this.count = 0;
    this.lastPass.fill(-Infinity);
  }

  private add(leg: number) {
    if (this.count === this.run.length) {
      const grow = <T extends Float32Array | Int32Array>(a: T, b: T) => { b.set(a); return b; };
      const size = this.count * 2;
      this.run = grow(this.run, new Float32Array(size));
      this.distance = grow(this.distance, new Float32Array(size));
      this.leg = grow(this.leg, new Int32Array(size));
    }
    this.leg[this.count] = leg;
    this.distance[this.count] = this.legs[leg].stopLine;
    this.run[this.count++] = 0;
  }

  /** seconds초 진행한다. states는 진행을 마친 시각의 접근로별 직진 신호다. */
  step(states: Uint8Array, seconds = 1) {
    const moved = SPEED * seconds;
    this.time += seconds;
    let kept = 0;
    for (let i = 0; i < this.count; i++) {
      let leg = this.leg[i], d = this.distance[i] + moved, alive = this.run[i] < MAX_RUN;
      let from = this.distance[i];
      while (alive) {
        const { stopLine, length, next } = this.legs[leg];
        if (from < stopLine && d >= stopLine) {
          if (states[leg] !== 1 && states[leg] !== 2) { alive = false; break; }
          this.lastPass[leg] = this.time;
        }
        if (d < length) break;
        if (next < 0) { alive = false; break; }
        d -= length;
        from = 0;
        leg = next;
      }
      if (!alive) continue;
      this.leg[kept] = leg;
      this.distance[kept] = d;
      this.run[kept++] = this.run[i] + moved;
    }
    this.count = kept;
    for (let leg = 0; leg < this.legs.length; leg++)
      if (states[leg] === 1 && this.legs[leg].next >= 0 && this.time - this.lastPass[leg] >= HEADWAY) {
        this.lastPass[leg] = this.time;
        this.add(leg);
      }
  }

  /** 이어진 길의 첫머리부터 i번째 빛까지의 거리(m) */
  along(i: number) {
    return this.legs[this.leg[i]].start + this.distance[i];
  }

  /** 빛마다 꼬리와 머리의 경도, 위도를 채운다. ahead는 마지막 step 이후 흐른 초(0..1)다. */
  positions(ahead: number, states: Uint8Array, tail: Float64Array, head: Float64Array) {
    for (let i = 0; i < this.count; i++) {
      const leg = this.leg[i], { stopLine, length } = this.legs[leg], d = this.distance[i];
      const blocked = d < stopLine && states[leg] !== 1 && states[leg] !== 2;
      const front = Math.min(d + SPEED * ahead, blocked ? stopLine : length);
      this.point(leg, front, head, i);
      this.point(leg, Math.max(0, front - Math.min(TAIL, this.run[i] + SPEED * ahead)), tail, i);
    }
  }

  private point(leg: number, d: number, out: Float64Array, i: number) {
    const { points, distances } = this.legs[leg];
    let k = 1;
    while (k < distances.length - 1 && distances[k] < d) k++;
    const span = distances[k] - distances[k - 1];
    const f = span ? (d - distances[k - 1]) / span : 0;
    out[2 * i] = points[2 * k - 2] + f * (points[2 * k] - points[2 * k - 2]);
    out[2 * i + 1] = points[2 * k - 1] + f * (points[2 * k + 1] - points[2 * k - 1]);
  }
}
