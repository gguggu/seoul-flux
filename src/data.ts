import type { Districts } from "./live.ts";
import type { DayType, Intersection, Model, Road } from "./shared/signal.ts";

async function load<T>(name: string): Promise<T> {
  const r = await fetch(`${import.meta.env.BASE_URL}data/${name}.json`);
  // 정적 서버는 없는 파일에 index.html을 200으로 돌려주기도 한다
  if (!r.ok || !r.headers.get("content-type")?.includes("json")) throw new Error(`${name} 파일을 받지 못했습니다 (${r.status})`);
  return r.json();
}

export const loadIntersections = () => load<Intersection[]>("intersections");
export const loadDistricts = () => load<Districts>("districts");
export const loadRoads = () => load<Road[]>("roads");

const models = new Map<DayType, Promise<Model>>();
export function loadModel(dayType: DayType): Promise<Model> {
  let m = models.get(dayType);
  if (!m) {
    m = load<Model>(`model-${dayType}`);
    m.catch(() => models.delete(dayType)); // 다음 시도에서 다시 받는다
    models.set(dayType, m);
  }
  return m;
}
