import { expect, it, vi } from "vitest";
import { LiveFeed } from "./live-feed.ts";

const T = 1_800_000_000_000;
const DISTRICTS = ["11010", "11020"];

function setup(reply: (sgg: string) => Response | Promise<Response>) {
  let now = T;
  const calls: string[] = [];
  const fetch = vi.fn(async (url: URL | RequestInfo) => {
    const sgg = new URL(String(url)).searchParams.get("sggCd")!;
    calls.push(sgg);
    return reply(sgg);
  });
  return { feed: new LiveFeed({ key: "secret", districts: DISTRICTS, fetch, now: () => now }), calls, advance: (ms: number) => { now += ms; }, now: () => now };
}
const row = (id: number, at: number) => ({ itstId: String(id), trsmUtcTime: at, ntStsgStatNm: "stop-And-Remain", ntStsgRmdrCs: 100 });
const ok = (rows: unknown[], remaining = 500, reset = 50_000) => Response.json(rows, { headers: { "x-ratelimit-remaining": String(remaining), "x-ratelimit-reset": String(reset) } });

it("남은 횟수에 맞춰 간격을 두고, 요청한 구를 오래된 것부터 부른다", async () => {
  const s = setup((sgg) => ok([row(Number(sgg), s.now())])); // 50000초 / 500회 = 100초에 1번
  expect((await s.feed.get(DISTRICTS)).readings.map((r) => r.id)).toEqual([11010]);
  s.advance(99_000);
  await s.feed.get(DISTRICTS);
  expect(s.calls).toEqual(["11010"]);
  s.advance(1_000);
  expect((await s.feed.get(DISTRICTS)).readings.map((r) => r.id)).toEqual([11020]); // 11010은 60초가 지나 버린다
  s.advance(100_000);
  await s.feed.get(DISTRICTS);
  expect(s.calls).toEqual(["11010", "11020", "11010"]);
});

it("횟수가 넉넉해도 5초보다 자주 부르지 않는다", async () => {
  const s = setup(() => ok([], 900, 60));
  await s.feed.get(DISTRICTS);
  s.advance(4_900);
  await s.feed.get(DISTRICTS);
  expect(s.calls).toHaveLength(1);
  s.advance(100);
  await s.feed.get(DISTRICTS);
  expect(s.calls).toHaveLength(2);
});

it("동시에 요청해도 한 번만 부른다", async () => {
  const s = setup(() => ok([]));
  await Promise.all([s.feed.get(["11010"]), s.feed.get(["11020"]), s.feed.get(["11010"])]);
  expect(s.calls).toHaveLength(1);
});

it("한도를 다 쓰면 초기화될 때까지 부르지 않는다", async () => {
  const s = setup(() => ok([], 0, 3600));
  await s.feed.get(["11010"]);
  s.advance(3_599_000);
  await s.feed.get(["11010"]);
  expect(s.calls).toHaveLength(1);
});

it("없는 구 코드는 부르지 않는다", async () => {
  const s = setup(() => ok([]));
  expect((await s.feed.get(["99999", ""])).readings).toEqual([]);
  expect(s.calls).toEqual([]);
});

it("실패하면 1분 쉬고, 오류에 키를 남기지 않는다", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const s = setup(() => Promise.reject(new Error("https://x/?apikey=secret")));
  expect((await s.feed.get(["11010"])).readings).toEqual([]);
  expect(JSON.stringify(error.mock.calls)).not.toContain("secret");
  s.advance(59_000);
  await s.feed.get(["11010"]);
  expect(s.calls).toHaveLength(1);
  error.mockRestore();
});
