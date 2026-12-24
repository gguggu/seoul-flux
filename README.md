# seoul-flux

See the flow of Seoul. 서울 교차로 2,500여 곳의 신호가 지금 어떻게 흐르는지 보여주는 지도입니다.

흰 점이 있는 교차로는 T-Data 실시간 API에서 받은 **실측**이고, 나머지는 지난 기록으로 학습한 **예측**입니다. 실제 신호등을 반드시 확인하세요.

## 실행

Node 24 이상과 pnpm이 필요합니다.

```bash
pnpm install
pnpm dev
pnpm test
pnpm build
```

## 실측 연결

`.env.example`을 `.env`로 복사하고 [T-Data 10381](https://t-data.seoul.go.kr/dataprovide/trafficdataviewopenapi.do?data_id=10381) 인증키를 넣습니다. 키가 없으면 예측만 표시합니다.

- 한도는 하루 1,000회입니다. 서버가 남은 횟수에 맞춰 간격을 조절하고, 보는 사람이 없으면 호출하지 않습니다.
- `/api/live`는 `pnpm dev`와 `pnpm preview`에서만 동작합니다. 배포용 서버는 아직 없습니다.
- `pnpm live:check`는 호출 25회로 지금 신호와 예측의 일치율을 잽니다.

## 신호 모델 다시 만들기

`unzip` 명령이 필요합니다. 하루치 로그는 압축 약 1.3GB이고, 처리하면 하루에 약 1.8GB의 중간 파일이 `data/grid`에 생깁니다.

1. [T-Data 10384](https://t-data.seoul.go.kr/dataprovide/trafficdataviewfile.do?data_id=10384)에서 현시본을 받아 `data/raw/20261222.zip`처럼 날짜 이름으로 둡니다. 서버가 이어받기를 지원하지 않고, 여러 개를 동시에 받으면 매우 느려집니다.
2. 지도 CSV 4개를 `data/csv/`에 둡니다.

   | 파일 | T-Data |
   | --- | --- |
   | `crossroad.csv` | 10144 |
   | `lane.csv` | 10145 |
   | `signalconn.csv` | 10146 |
   | `node.csv` | 10147 |

3. 요일 유형별로 학습합니다. `--test`에는 학습에 쓰지 않은 날을 넣습니다.

   ```bash
   pnpm model weekday --train 20261217,20261221,20261222 --test 20261223
   pnpm model sat --train 20261212,20261219 --test 20261128
   pnpm model sun --train 20261213,20261220 --test 20261129
   ```

결과는 `public/data/`에 저장됩니다. 5주 떨어진 날과도 96% 일치하므로 한 달에 한 번 다시 만들면 됩니다. 공휴일은 `sun` 모델을 쓰며, 목록은 `src/shared/clock.ts`에서 해마다 갱신해야 합니다.

## 문서

- [설계와 데이터 검증 결과](docs/superpowers/specs/2026-12-24-seoul-flux-design.md)
- [구현 계획](docs/superpowers/plans/2026-12-24-signal-model-and-map.md)

## 출처

서울특별시 T-Data (CC BY), OpenFreeMap, OpenMapTiles, OpenStreetMap
