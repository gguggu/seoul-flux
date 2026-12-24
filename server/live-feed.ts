import { type LiveResponse, parseRow, type Reading, STALE_MS } from "../src/shared/live.ts";

const ENDPOINT = "https://t-data.seoul.go.kr/apig/apiman-gateway/tapi/v2xSignalPhaseTimingFusionCurrentInfo/1.0";
const MIN_INTERVAL_MS = 5_000;
const RETRY_MS = 60_000;
const TIMEOUT_MS = 8_000;

type Options = { key: string; districts: Iterable<string>; fetch?: typeof fetch; now?: () => number };

/**
 * T-Data를 구 단위로 부르고 마지막 응답을 나눠 준다.
 * 하루 한도를 자정까지 고르게 쓰도록 남은 시간 / 남은 횟수만큼 간격을 둔다.
 */
export class LiveFeed {
  private key: string;
  private districts: Set<string>;
  private fetch: typeof fetch;
  private now: () => number;
  private snapshots = new Map<string, { askedAt: number; readings: Reading[] }>();
  private nextCallAt = 0;
  private pending: Promise<void> | null = null;

  constructor({ key, districts, fetch: f = fetch, now = Date.now }: Options) {
    this.key = key;
    this.districts = new Set(districts);
    this.fetch = f;
    this.now = now;
  }

  async get(codes: string[]): Promise<LiveResponse> {
    const wanted = [...new Set(codes)].filter((c) => this.districts.has(c));
    if (wanted.length) {
      if (!this.pending && this.now() >= this.nextCallAt) {
        const askedAt = (c: string) => this.snapshots.get(c)?.askedAt ?? 0;
        const oldest = wanted.reduce((a, b) => (askedAt(b) < askedAt(a) ? b : a));
        this.pending = this.refresh(oldest).finally(() => { this.pending = null; });
      }
      await this.pending;
    }
    const now = this.now();
    return { now, readings: wanted.flatMap((c) => this.snapshots.get(c)?.readings.filter((r) => now - r.at < STALE_MS) ?? []) };
  }

  private async refresh(district: string) {
    const askedAt = this.now();
    this.nextCallAt = askedAt + RETRY_MS; // 성공하면 아래에서 앞당긴다
    try {
      const url = new URL(ENDPOINT);
      url.search = new URLSearchParams({ apikey: this.key, sggCd: district, type: "json", pageNo: "1", numOfRows: "1000" }).toString();
      const r = await this.fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      const [remaining, reset] = ["x-ratelimit-remaining", "x-ratelimit-reset"].map((h) => Number(r.headers.get(h) ?? NaN));
      if (remaining <= 0 || r.status === 429) this.nextCallAt = askedAt + Math.max(RETRY_MS, (reset || 0) * 1000);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const rows: unknown = await r.json();
      if (!Array.isArray(rows)) throw new Error("응답이 목록이 아닙니다");
      this.snapshots.set(district, { askedAt, readings: rows.map(parseRow).filter((x) => x !== null) });
      if (remaining > 0 && reset > 0) this.nextCallAt = askedAt + Math.max(MIN_INTERVAL_MS, (reset / remaining) * 1000);
    } catch (e) {
      // 요청 주소에 키가 들어 있으므로 지우고 남긴다
      console.error(`T-Data ${district} 호출 실패:`, String(e).replaceAll(this.key, "***"));
    }
  }
}
