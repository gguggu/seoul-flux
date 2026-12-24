/** 0 모름, 1 녹, 2 황(정리), 3 적 */
export type State = 0 | 1 | 2 | 3;
export type DayType = "weekday" | "sat" | "sun";

export const DAY = 86400;
export const MOVEMENTS = 24;
export const DIRECTIONS = ["NT", "ET", "ST", "WT", "NE", "SE", "SW", "NW"] as const;
export const KINDS = ["ST", "LT", "PD"] as const;


export const movementIndex = (direction: number, kind: number) => direction * 3 + kind;

/** SAE J2735 상태명을 화면용 상태로 줄인다. 소등·점멸·미제공은 적색이 아니라 모름이다. */
export function stateCode(name: string): State {
  if (name.endsWith("Movement-Allowed")) return 1;
  if (name.endsWith("clearance")) return 2;
  if (name === "stop-And-Remain") return 3;
  return 0;
}

/** 주기 안에서 [시작 초, 상태]가 이어지는 구간 목록. 첫 구간은 항상 0초에서 시작한다. */
export type Runs = [start: number, state: State][];

export type Plan = { cycle: number; moves: [movement: number, runs: Runs][] };

/** segments는 [시작 분, 계획 번호]. 계획 번호 -1은 데이터 부족으로 모름. */
export type Schedule = { plans: Plan[]; segments: [startMinute: number, plan: number][] };

export type Model = {
  dayType: DayType;
  trainedOn: string[];
  /** 정확도를 잰 날. 학습에는 쓰지 않았다. */
  testedOn: string | null;
  schedules: Record<string, Schedule>;
  accuracy: Record<string, number>;
};

export type Intersection = [id: number, name: string, lat: number, lon: number];

/** 정지선에서 바깥으로 뻗는 접근로. path는 교차로 중심 기준 [동쪽 m, 북쪽 m, ...] */
export type Road = [id: number, direction: number, path: number[]];
