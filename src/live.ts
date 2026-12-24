import type { LiveResponse, Reading } from "./shared/live.ts";

export type Districts = Record<string, number[]>;

/** 화면에 보이는 교차로가 가장 많은 구와, 그 1/5 이상 보이는 구들. 많이 보이는 순서다. */
export function visibleDistricts(districts: Districts, centers: ReadonlyMap<number, [number, number]>, visible: (lon: number, lat: number) => boolean): string[] {
  const counts = Object.entries(districts).map(([code, ids]) => [code, ids.filter((id) => { const c = centers.get(id); return c && visible(...c); }).length] as const);
  const most = Math.max(0, ...counts.map(([, n]) => n));
  return counts.filter(([, n]) => n > 0 && n >= most / 5).sort((a, b) => b[1] - a[1]).map(([code]) => code);
}

export class LivePoller {
  readonly readings = new Map<number, Reading>();
  /** 서버 시각 - 이 기기 시각 (ms) */
  offset = 0;
  private request: (url: string) => Promise<Response>;
  private now: () => number;

  constructor(request: (url: string) => Promise<Response> = (url) => fetch(url), now: () => number = Date.now) {
    this.request = request;
    this.now = now;
  }

  async poll(codes: string[]) {
    if (!codes.length) return;
    try {
      const r = await this.request(`/api/live?sgg=${codes.join(",")}`);
      if (!r.ok) return; // 실측 서버가 없으면 예측만 쓴다
      const { now, readings } = (await r.json()) as LiveResponse;
      this.offset = now - this.now();
      for (const x of readings) this.readings.set(x.id, x);
    } catch { /* 다음 차례에 다시 시도한다 */ }
  }
}
