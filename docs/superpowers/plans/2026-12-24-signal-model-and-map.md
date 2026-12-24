# 신호 모델 + 지도 MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 여러 날의 현시 로그로 교차로별 신호 주기 모델을 만들고, 현재 시각의 서울 신호를 지도에 보여준다.

**Architecture:** Node 배치가 로그를 교차로별 1초 상태로 바꾸고, 시간대 계획을 찾아 주기표를 학습해 JSON으로 낸다. 브라우저는 그 JSON과 시계만으로 상태를 계산한다. 실측(3단계)이 들어올 자리는 상태 조회 함수의 `source` 값으로 미리 열어 둔다.

**Tech Stack:** TypeScript, Node 24, Vite, Vitest, MapLibre GL 6, deck.gl 9.4, pnpm

**Spec:** `docs/superpowers/specs/2026-12-24-seoul-flux-design.md` (1, 2단계)

## Global Constraints

- 시각은 모두 한국 시간의 자정 기준 초(`0..86399`). 브라우저 시간대와 무관해야 한다.
- 상태 코드: `0` 모름, `1` 녹(`*-Movement-Allowed`), `2` 황(`*-clearance`), `3` 적(`stop-And-Remain`). 그 외 값과 빈 값은 `0`이며 화면에서 회색이다.
- 이동류 번호: `방위*3 + 종류`. 방위 `NT ET ST WT NE SE SW NW` = 0..7, 종류 `ST LT PD` = 0..2.
- 요일 유형: `weekday`, `sat`, `sun`(공휴일 포함).
- 검증에 쓰는 날은 학습에 넣지 않는다. 통과 기준은 평일 전체 95%, 시간대별 90%.
- 화면에는 실측/예측 구분, `서울특별시 T-Data (CC BY)`, `참고용입니다. 실제 신호등을 반드시 확인하세요`가 항상 보인다.
- 원본 로그와 중간 파일은 커밋하지 않는다.

## Review Focus

- 자정을 넘기는 순간: 요일 유형과 초가 함께 바뀌고 화면이 멈추지 않는다 (Task 4).
- 한국 밖 시간대의 브라우저: 서울 시각으로 계산한다 (Task 4).
- 공휴일(예: 12-25 금요일): `sun` 모델을 쓴다 (Task 4).
- 모델에 없는 교차로나 시간대: 회색으로 나오고 오류가 없다 (Task 4).
- 모델 파일 로딩 실패: 빈 지도 대신 안내 문구가 나온다 (Task 5).

## File Structure

| 파일 | 책임 |
| --- | --- |
| `src/shared/signal.ts` | 상태 코드, 이동류 번호, 모델 타입 |
| `src/shared/clock.ts` | 서울 시각, 요일 유형, 공휴일 |
| `src/shared/evaluate.ts` | 모델 + 시각 → 상태 |
| `pipeline/scan.ts` | 로그 스트림 → 하루치 격자 파일 |
| `pipeline/learn.ts` | 격자 → 주기와 시간대 계획 |
| `pipeline/build.ts` | 전체 실행, 병렬 처리, 모델 저장 |
| `pipeline/score.ts`, `pipeline/worker.ts` | 검증용 날짜로 정확도 측정, 병렬 실행 |
| `pipeline/intersections.ts` | 좌표 CSV 정리 |
| `src/main.ts`, `src/map.ts`, `src/controls.ts`, `src/style.css` | 화면 |

---

### Task 1: 로그 스캐너

**Files:** Create `package.json`, `tsconfig.json`, `src/shared/signal.ts`, `pipeline/scan.ts`; Test `pipeline/scan.test.ts`

**Interfaces — Produces:**
- `stateCode(name: string): 0|1|2|3`, `movementIndex(dir: number, kind: number): number`
- `type DayGrid = { ids: number[]; lo: Uint32Array; hi: Uint32Array }`. 위치는 `교차로 순번*86400 + 초`. 이동류 0..15는 `lo`, 16..23은 `hi`에 2비트씩. `hi`의 최상위 비트는 관측 여부.
- `scan(stream: Readable): Promise<DayGrid>`, `saveGrid(path, grid)`, `loadGrid(path)`

- [x] 실패하는 테스트: 헤더 순서로 컬럼을 찾는다(북쪽만 `ST`가 맨 앞). 줄이 청크 중간에서 잘려도 결과가 같다. `dark`는 0. `TRSM_UTC_TIME 1797865560242`는 서울 00:06:00이므로 초 360.
- [x] 구현: 바이트 단위로 읽는다. 문자열로 바꾸지 않는다.
- [x] 실제 12-22 현시본으로 확인: 81,564,891행, 교차로 2,559개.

### Task 2: 주기와 시간대 계획 학습

**Files:** Create `pipeline/learn.ts`; Test `pipeline/learn.test.ts`

**Interfaces — Produces:**
- `type Plan = { cycle: number; moves: [movement: number, runs: [start: number, state: number][]][] }`
- `type Schedule = { plans: Plan[]; segments: [startMinute: number, plan: number][] }` (`plan = -1`은 모름)
- `learn(lo, hi, weight): Schedule` — 하루치로 합친 86,400초 배열을 받는다.

- [x] 실패하는 테스트: 주기 140초 합성 신호에서 60%의 분을 지워도 140을 찾는다. 07:20에 주기 140→160으로 바뀌면 경계를 5분 이내로 찾는다. 하루 종일 데이터가 없으면 `plan = -1`. 상태가 안 바뀌는 점멸 교차로는 오류 없이 상수 상태가 된다.
- [x] 구현: ① 1시간 창에서 `x[s] == x[s+C]` 일치율로 주기 후보를 찾는다. 최고점에서 0.02 이내인 가장 짧은 주기를 고른다. ② 후보별로 `초 % 주기` 표를 다수결로 만든다. ③ 분마다 후보와의 일치율을 구하고, 전환 벌점을 둔 비터비로 하루 계획을 정한다. ④ 배정된 분으로 표를 다시 만들고 한 번 더 반복한다.

### Task 3: 모델 생성과 검증

**Files:** Create `pipeline/build.ts`, `pipeline/score.ts`, `pipeline/worker.ts`, `pipeline/intersections.ts`, `public/data/*.json`; Test `pipeline/intersections.test.ts`

**Interfaces — Produces:**
- `public/data/intersections.json`: `[id, name, lat, lon][]`
- `public/data/model-{weekday,sat,sun}.json`: `{ dayType, trainedOn: string[], schedules: Record<id, Schedule>, accuracy: Record<id, number> }`

- [x] 실패하는 테스트: `0.3757238, 1.2691475` → `37.57238, 126.91475`. 보정해도 서울 범위 밖이면 버린다.
- [x] 여러 날을 초 단위 다수결로 합치고 워커로 병렬 학습한다.
- [x] 학습에 안 쓴 날로 평일 시간대별 정확도를 출력하고 결과를 설계 문서에 적는다.
- [x] 토요일, 일요일 모델을 만들고 검증한다.
- [x] 5주 전 평일(11-17)로 정확도가 얼마나 떨어지는지 잰다.

### Task 4: 시계와 상태 계산

**Files:** Create `src/shared/clock.ts`, `src/shared/evaluate.ts`; Test 각 `*.test.ts`

**Interfaces — Produces:**
- `seoulTime(epochMs: number): { date: string; second: number; dayType: DayType }`
- `stateAt(schedule: Schedule | undefined, second: number): Uint8Array` (길이 24)

- [x] 실패하는 테스트: `2026-12-24T15:00:00Z` → `2026-12-25`, 0초, `sun`. 그 1초 전 → 86399초, `weekday`. `undefined` → 전부 0. 계획 경계 전후로 다른 표를 쓴다.
- [x] 구현하고 통과를 확인한다.

### Task 5: 지도 화면

**Files:** Create `index.html`, `src/main.ts`, `src/map.ts`, `src/controls.ts`, `src/style.css`

- [x] MapLibre 6과 deck.gl `MapboxOverlay` 조합이 뜨는지 먼저 확인한다.
- [x] 교차로마다 방위별 접근로를 짧은 선으로 그리고 직진 상태로 칠한다. 멀리서는 점으로 보인다.
- [x] 지금/시간 이동/배속(1, 10, 60배), 실측·예측 개수, 출처와 안전 안내를 넣는다.
- [x] 교차로를 누르면 이름, 이동류별 상태, 실측/예측, 모델 정확도가 나온다.
- [x] 브라우저로 확인: 콘솔 오류 없음, 테헤란로 08시 서행 물결이 보임, 임의 교차로 3곳의 화면 상태가 `stateAt`과 일치, 데이터 로딩 실패 시 안내 문구.
