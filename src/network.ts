import type { Approach } from "./field.ts";

/**
 * 앞 교차로 중심에서 이 교차로 중심까지 달리는 구간. 순서는 SignalField.approaches와 같다.
 * points는 [경도, 위도, ...], distances는 각 점까지의 누적 거리(m).
 * start는 이어진 길의 첫머리부터 이 구간 시작까지의 거리(m)다.
 */
export type Leg = { points: Float64Array; distances: Float64Array; length: number; stopLine: number; next: number; start: number };

const METERS = 111_320;
const EAST = METERS * Math.cos((37.55 * Math.PI) / 180);
/** 접근로 기록이 끝난 뒤에도 이만큼까지는 곧게 이어진다고 보고 앞 교차로를 찾는다 */
const MAX_LINK = 700;
const MIN_LINK = 35;
const MAX_OFFSET = 40;
const MAX_TURN = (40 * Math.PI) / 180;

type Point = [x: number, y: number];
const toMeters = ([lon, lat]: [number, number]): Point => [(lon - 127) * EAST, (lat - 37.55) * METERS];
const heading = (a: Point, b: Point) => Math.atan2(b[1] - a[1], b[0] - a[0]);
const turn = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

export function buildLegs(approaches: Approach[], centers: ReadonlyMap<number, [number, number]>): Leg[] {
  const nodes = [...centers].map(([id, c]) => ({ id, at: toMeters(c) }));
  const CELL = 200;
  const grid = new Map<string, typeof nodes>();
  for (const n of nodes) {
    const k = `${Math.floor(n.at[0] / CELL)},${Math.floor(n.at[1] / CELL)}`;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k)!.push(n);
  }

  const byIntersection = new Map<number, number[]>();
  approaches.forEach(({ id }, i) => {
    if (!byIntersection.has(id)) byIntersection.set(id, []);
    byIntersection.get(id)!.push(i);
  });
  const travelHeading = approaches.map(({ path }) => heading(toMeters(path[Math.min(1, path.length - 1)]), toMeters(path[0])));
  /** 그 교차로를 이 방향으로 직진해 나가는 접근로가 있는가 */
  const passes = (id: number, leaving: number) => byIntersection.get(id)?.some((j) => turn(travelHeading[j], leaving) < MAX_TURN);

  /** 정지선에서 바깥으로 따라가며 처음 만나는, 직진으로 지나올 수 있는 교차로 */
  function upstream(id: number, outward: Point[]) {
    let travelled = 0;
    for (let i = 1; i < outward.length; i++) {
      const [a, b] = [outward[i - 1], outward[i]];
      const size = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (!size) continue;
      const [ux, uy] = [(b[0] - a[0]) / size, (b[1] - a[1]) / size];
      let best: { id: number; at: Point; along: number; segment: number } | undefined;
      const [x0, x1, y0, y1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[1], b[1])];
      for (let gx = Math.floor((x0 - MAX_OFFSET) / CELL); gx <= Math.floor((x1 + MAX_OFFSET) / CELL); gx++)
        for (let gy = Math.floor((y0 - MAX_OFFSET) / CELL); gy <= Math.floor((y1 + MAX_OFFSET) / CELL); gy++)
          for (const n of grid.get(`${gx},${gy}`) ?? []) {
            if (n.id === id) continue;
            const [dx, dy] = [n.at[0] - a[0], n.at[1] - a[1]];
            const along = Math.min(size, Math.max(0, dx * ux + dy * uy));
            if (travelled + along < MIN_LINK || travelled + along > MAX_LINK) continue;
            if (Math.hypot(dx - along * ux, dy - along * uy) <= MAX_OFFSET && (!best || along < best.along) && passes(n.id, Math.atan2(-uy, -ux))) best = { id: n.id, at: n.at, along, segment: i };
          }
      if (best) return best;
      travelled += size;
    }
  }

  const cuts = approaches.map(({ id, path }) => {
    const center = toMeters(centers.get(id)!);
    const line = path.map(toMeters);
    const last = line.at(-1)!;
    // 기록 끝에 1m짜리 점이 섞여 있어 25m 이상 떨어진 점으로 방향을 정한다
    const before = line.findLast(([x, y]) => Math.hypot(x - last[0], y - last[1]) > 25) ?? center;
    const h = heading(before, last);
    const extended: Point[] = [center, ...line, [last[0] + MAX_LINK * Math.cos(h), last[1] + MAX_LINK * Math.sin(h)]];
    const from = upstream(id, extended);
    // 앞 교차로까지의 점만 남긴다. extended[segment]부터는 앞 교차로 너머다
    const kept = from ? extended.slice(1, from.segment) : line;
    const inward: Point[] = [...(from ? [from.at] : []), ...(kept.length ? kept : [line[0]]).slice().reverse(), center];
    return { from, inward };
  });

  const legs: Leg[] = cuts.map(({ inward }) => {
    const points = new Float64Array(inward.length * 2), distances = new Float64Array(inward.length);
    inward.forEach(([x, y], i) => {
      points[2 * i] = 127 + x / EAST;
      points[2 * i + 1] = 37.55 + y / METERS;
      if (i) distances[i] = distances[i - 1] + Math.hypot(x - inward[i - 1][0], y - inward[i - 1][1]);
    });
    return { points, distances, length: distances.at(-1)!, stopLine: distances.at(-2)!, next: -1, start: 0 };
  });

  const turnInto = new Float64Array(approaches.length).fill(MAX_TURN);
  cuts.forEach(({ from, inward }, i) => {
    if (!from) return;
    const leaving = heading(inward[0], inward[1]);
    for (const j of byIntersection.get(from.id) ?? []) {
      const t = turn(travelHeading[j], leaving);
      if (t < turnInto[j]) { turnInto[j] = t; legs[j].next = i; }
    }
  });
  chain(legs);
  return legs;
}

/** 길의 첫머리부터 next를 따라가며 start를 채운다. 순환 도로는 아무 데서나 시작한다. */
export function chain(legs: Pick<Leg, "length" | "next" | "start">[]) {
  const entered = new Set(legs.map((l) => l.next));
  const done = new Set<number>();
  const heads = legs.map((_, i) => i).sort((a, b) => Number(entered.has(a)) - Number(entered.has(b)));
  for (const head of heads) {
    let at = 0;
    for (let i = head; i >= 0 && !done.has(i); i = legs[i].next) {
      done.add(i);
      legs[i].start = at;
      at += legs[i].length;
    }
  }
}
