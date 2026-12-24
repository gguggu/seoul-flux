import { DAY, MOVEMENTS, type Plan, type Runs, type Schedule, type State } from "../src/shared/signal.ts";
import { SEEN } from "./scan.ts";

/** 한 교차로의 하루. 비트 배치는 DayGrid와 같다. */
export type DaySeries = { lo: Uint32Array; hi: Uint32Array };

type Table = { cycle: number; lo: Uint32Array; hi: Uint32Array };

const MIN_CYCLE = 30;
const MAX_CYCLE = 300;
const MINUTES = 1440;
const WINDOW = 3600;
const STEP = 1800;
/** 1시간 창을 믿기 위한 최소 관측 초 */
const MIN_OBSERVED = 600;
/** 계획을 바꾸려면 불일치가 이만큼(초) 넘게 줄어야 한다 */
const SWITCH_COST = 90;
/** 이보다 오래 관측이 없으면 이어 붙이지 않고 모름으로 둔다 */
const MAX_SILENT_MINUTES = 60;

function popcount(x: number) {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}
const differing = (a: number, b: number) => {
  const x = a ^ b;
  return popcount((x | (x >>> 1)) & 0x55555555);
};
const stateOf = (lo: number, hi: number, m: number) => ((m < 16 ? lo >>> (2 * m) : hi >>> (2 * (m - 16))) & 3) as State;

/** 같은 초의 여러 날 값을 이동류별 다수결로 합친다. */
export function merge(days: DaySeries[]): DaySeries {
  if (days.length === 1) return days[0];
  const lo = new Uint32Array(DAY), hi = new Uint32Array(DAY);
  const votes = new Uint8Array(4);
  for (let s = 0; s < DAY; s++) {
    const seen = days.filter((d) => d.hi[s] >>> 31);
    if (!seen.length) continue;
    const [first] = seen;
    let l = first.lo[s], h = first.hi[s];
    if (seen.some((d) => d.lo[s] !== first.lo[s] || d.hi[s] !== first.hi[s])) {
      l = h = 0;
      for (let m = 0; m < MOVEMENTS; m++) {
        votes.fill(0);
        for (const d of seen) votes[stateOf(d.lo[s], d.hi[s], m)]++;
        const best = votes.indexOf(Math.max(...votes));
        if (m < 16) l |= best << (2 * m);
        else h |= best << (2 * (m - 16));
      }
    }
    lo[s] = l;
    hi[s] = h | SEEN;
  }
  return { lo, hi };
}

/** x[s]와 x[s+C]가 얼마나 같은지로 주기를 고른다. 배수 주기보다 가장 짧은 주기를 택한다. */
function findCycle({ lo, hi }: DaySeries, from: number, to: number): number | undefined {
  const at: number[] = [];
  for (let s = from; s < to; s++) if (hi[s] >>> 31) at.push(s);
  if (at.length < MIN_OBSERVED) return undefined;
  const score = new Float64Array(MAX_CYCLE + 1);
  let best = 0;
  for (let c = MIN_CYCLE; c <= MAX_CYCLE; c++) {
    let pairs = 0, same = 0;
    for (const s of at) {
      const t = s + c;
      if (t >= to) break;
      if (hi[t] >>> 31) { pairs++; if (lo[s] === lo[t] && hi[s] === hi[t]) same++; }
    }
    if (pairs < MIN_OBSERVED / 4) continue;
    score[c] = same / pairs;
    best = Math.max(best, score[c]);
  }
  if (!best) return undefined;
  let c = score.findIndex((v) => v >= best - 0.02);
  while (c < MAX_CYCLE && score[c + 1] > score[c]) c++;
  return c;
}

/** use(분)이 참인 관측만으로 주기 위치별 상태를 다수결로 정한다. */
function buildTable(days: DaySeries[], cycle: number, fromMinute: number, toMinute: number, use?: (minute: number) => boolean): Table {
  const votes = new Uint32Array(cycle * MOVEMENTS * 4);
  const seen = new Uint32Array(cycle);
  for (let m = fromMinute; m < toMinute; m++) {
    if (use && !use(m)) continue;
    for (const { lo, hi } of days) for (let s = m * 60; s < m * 60 + 60; s++) {
      if (!(hi[s] >>> 31)) continue;
      const p = s % cycle;
      seen[p]++;
      for (let k = 0; k < MOVEMENTS; k++) votes[(p * MOVEMENTS + k) * 4 + stateOf(lo[s], hi[s], k)]++;
    }
  }
  const t: Table = { cycle, lo: new Uint32Array(cycle), hi: new Uint32Array(cycle) };
  for (let p = 0; p < cycle; p++) for (let k = 0; k < MOVEMENTS; k++) {
    const i = (p * MOVEMENTS + k) * 4;
    let best = 0;
    for (let x = 1; x < 4; x++) if (votes[i + x] > votes[i + best]) best = x;
    if (k < 16) t.lo[p] |= best << (2 * k);
    else t.hi[p] |= best << (2 * (k - 16));
  }
  // 관측이 없는 위치는 바로 앞 상태가 이어진다고 본다
  const start = seen.findIndex((n) => n > 0);
  for (let i = 1; start >= 0 && i < cycle; i++) {
    const p = (start + i) % cycle, q = (p + cycle - 1) % cycle;
    if (!seen[p]) { t.lo[p] = t.lo[q]; t.hi[p] = t.hi[q]; }
  }
  return t;
}

function similar(a: Table, b: Table, moving: number) {
  if (a.cycle !== b.cycle) return false;
  let d = 0;
  for (let p = 0; p < a.cycle; p++) d += differing(a.lo[p], b.lo[p]) + differing(a.hi[p], b.hi[p]);
  return d / (a.cycle * moving) < 0.02;
}

/** 분마다 어느 표를 쓸지 정한다. 자주 갈아타지 않도록 전환마다 비용을 매긴다. */
function assign(days: DaySeries[], tables: Table[], moving: number): Uint16Array {
  const n = tables.length;
  let cost = new Float64Array(n);
  const back = new Uint16Array(MINUTES * n);
  for (let m = 0; m < MINUTES; m++) {
    let cheapest = 0;
    for (let k = 1; k < n; k++) if (cost[k] < cost[cheapest]) cheapest = k;
    const next = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      const jump = cost[cheapest] + SWITCH_COST;
      const stay = cost[k] <= jump;
      back[m * n + k] = stay ? k : cheapest;
      const { cycle, lo, hi } = tables[k];
      let miss = 0;
      for (const d of days) for (let s = m * 60; s < m * 60 + 60; s++) {
        const h = d.hi[s];
        if (h >>> 31) { const p = s % cycle; miss += differing(d.lo[s], lo[p]) + differing(h & 0xffff, hi[p]); }
      }
      next[k] = (stay ? cost[k] : jump) + miss / moving;
    }
    cost = next;
  }
  const path = new Uint16Array(MINUTES);
  let k = cost.indexOf(Math.min(...cost));
  for (let m = MINUTES - 1; m >= 0; m--) { path[m] = k; k = back[m * n + k]; }
  return path;
}

function toPlan({ cycle, lo, hi }: Table): Plan {
  const moves: Plan["moves"] = [];
  for (let k = 0; k < MOVEMENTS; k++) {
    const states = Array.from({ length: cycle }, (_, p) => stateOf(lo[p], hi[p], k));
    if (states.every((s) => s === 0)) continue;
    // 앞뒤가 같은데 1초만 튀는 값은 기록 지연에서 온 잡음이다
    for (let p = 0; p < cycle; p++) {
      const before = states[(p + cycle - 1) % cycle];
      if (states[p] !== before && states[(p + 1) % cycle] === before) states[p] = before;
    }
    const runs: Runs = [];
    states.forEach((s, p) => { if (p === 0 || s !== states[p - 1]) runs.push([p, s]); });
    moves.push([k, runs]);
  }
  return { cycle, moves };
}

export function learn(days: DaySeries[]): Schedule {
  const merged = merge(days);
  const observed = new Uint8Array(MINUTES);
  let first = -1, varies = 0, variesHi = 0;
  for (let s = 0; s < DAY; s++) if (merged.hi[s] >>> 31) {
    observed[Math.floor(s / 60)] = 1;
    if (first < 0) first = s;
    varies |= merged.lo[s] ^ merged.lo[first];
    variesHi |= merged.hi[s] ^ merged.hi[first];
  }
  const moving = Math.max(1, differing(varies, 0) + differing(variesHi, 0));

  let tables: Table[] = [];
  for (let from = 0; from + WINDOW <= DAY; from += STEP) {
    const cycle = findCycle(merged, from, from + WINDOW);
    if (!cycle) continue;
    const t = buildTable(days, cycle, from / 60, (from + WINDOW) / 60);
    if (!tables.some((o) => similar(o, t, moving))) tables.push(t);
  }
  if (!tables.length) return { plans: [], segments: [[0, -1]] };

  let path = assign(days, tables, moving);
  for (let round = 0; round < 2; round++) {
    const kept: Table[] = [];
    for (const k of new Set(path)) {
      const t = buildTable(days, tables[k].cycle, 0, MINUTES, (m) => path[m] === k);
      if (!kept.some((o) => similar(o, t, moving))) kept.push(t);
    }
    tables = kept;
    path = assign(days, tables, moving);
  }

  const assigned = Int32Array.from(path);
  for (let m = 0; m < MINUTES;) {
    if (observed[m]) { m++; continue; }
    let end = m;
    while (end < MINUTES && !observed[end]) end++;
    if (end - m > MAX_SILENT_MINUTES) assigned.fill(-1, m, end);
    m = end;
  }
  const order: number[] = [];
  const segments: Schedule["segments"] = [];
  assigned.forEach((k, m) => {
    if (m > 0 && assigned[m - 1] === k) return;
    if (k >= 0 && !order.includes(k)) order.push(k);
    segments.push([m, k < 0 ? -1 : order.indexOf(k)]);
  });
  return { plans: order.map((k) => toPlan(tables[k])), segments };
}
