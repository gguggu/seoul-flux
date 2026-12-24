import { MapboxOverlay } from "@deck.gl/mapbox";
import { PathLayer, ScatterplotLayer } from "@deck.gl/layers";
import { Map as MapLibre, NavigationControl, setWorkerUrl, type StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import type { Approach, SignalField } from "./field.ts";

setWorkerUrl(workerUrl);

const STYLE = "https://tiles.openfreemap.org/styles/dark";
const LAND = "#131c2b", RIVER = "#22344f";
type Rgba = [number, number, number, number];
/** 적색은 뒤로 물리고 녹색이 떠오르게 한다. 색을 구분하기 어려워도 밝기와 굵기로 읽힌다. */
const COLORS: Rgba[] = [[122, 136, 156, 90], [61, 240, 181, 255], [255, 192, 74, 235], [224, 82, 106, 95]];

/** 신호가 주인공이 되도록 바탕 지도를 강, 녹지, 동네 이름만 남긴다. */
async function baseStyle(): Promise<StyleSpecification> {
  const r = await fetch(STYLE);
  if (!r.ok) throw new Error(`바탕 지도를 받지 못했습니다 (${r.status})`);
  const style = (await r.json()) as StyleSpecification;
  style.layers = style.layers.filter((l) => /^(background|water|waterway|landuse_park|landcover_wood|highway_minor|highway_major_inner|highway_motorway_inner|place_(suburb|town|city|city_large))$/.test(l.id));
  for (const l of style.layers) {
    if (l.type === "background") l.paint = { "background-color": LAND };
    else if (l.type === "fill") l.paint = { "fill-color": l.id === "water" ? RIVER : "#17243a" };
    else if (l.type === "line") l.paint = { ...l.paint, "line-color": l.id === "waterway" ? RIVER : "#1f2c41" };
    else if (l.type === "symbol") {
      l.paint = { "text-color": "#8495ad", "text-halo-color": LAND, "text-halo-width": 1.5 };
      l.layout = { ...l.layout, "text-field": ["coalesce", ["get", "name:ko"], ["get", "name"]] };
    }
  }
  return style;
}

export async function createMap(container: HTMLElement, field: SignalField, onPick: (id: number | null) => void) {
  const map = new MapLibre({
    container,
    style: await baseStyle(),
    bounds: [[126.8, 37.435], [127.185, 37.692]],
    fitBoundsOptions: { padding: { top: 24, right: 16, bottom: container.clientWidth > 640 ? 110 : 150, left: 16 } },
    hash: "map",
    minZoom: 8.5,
    maxZoom: 18,
    maxBounds: [[126.4, 37.2], [127.6, 37.9]],
    attributionControl: false,
  });
  map.addControl(new NavigationControl({ showCompass: false }), "bottom-right");
  const overlay = new MapboxOverlay({
    layers: [],
    pickingRadius: 10,
    getCursor: ({ isDragging, isHovering }) => (isDragging ? "grabbing" : isHovering ? "pointer" : "grab"),
    onClick: (info) => onPick((info.object as Approach | undefined)?.id ?? null),
  });
  map.addControl(overlay);

  let tick = 0;
  let selected: number | null = null;
  return {
    map,
    select(id: number | null) { selected = id; },
    draw() {
      tick++;
      const { approaches, states } = field;
      const common = { data: approaches, getPath: (a: Approach) => a.path, widthUnits: "meters", capRounded: true, jointRounded: true } as const;
      overlay.setProps({
        layers: [
          new PathLayer<Approach>({
            ...common,
            id: "signals",
            pickable: true,
            getWidth: 7,
            widthMinPixels: 1.1,
            getColor: (_, { index }) => (states[index] === 1 ? [0, 0, 0, 0] : COLORS[states[index]]),
            updateTriggers: { getColor: tick },
          }),
          // 녹색은 항상 다른 색 위에 더 굵게 그린다
          new PathLayer<Approach>({
            ...common,
            id: "greens",
            getWidth: 11,
            widthMinPixels: 1.9,
            getColor: (_, { index }) => (states[index] === 1 ? COLORS[1] : [0, 0, 0, 0]),
            updateTriggers: { getColor: tick },
          }),
          // 흰 점은 실측으로 표시 중인 교차로
          new ScatterplotLayer<number>({
            id: "measured",
            data: field.measured,
            getPosition: (id) => field.centers.get(id)!,
            getRadius: 9,
            radiusMinPixels: 1.8,
            getFillColor: [232, 238, 246, 255],
          }),
          new PathLayer<Approach>({
            ...common,
            id: "selected",
            data: selected === null ? [] : approaches.filter((a) => a.id === selected),
            getWidth: 3,
            widthMinPixels: 1,
            getColor: [232, 238, 246, 255],
          }),
        ],
      });
    },
  };
}
