import { create } from "zustand";
import type { Gap } from "@/lib/atlas/gap";
import { partnerLayers } from "@/lib/atlas/partner";
import { forgetRoster, keepStaged } from "@/lib/atlas/roster";
import { sampleCountyLayer, samplePinLayer } from "@/lib/atlas/sample";
import type { Agg, AtlasLayer, ClassMode, CountyLayer, PinIcon, RampId } from "@/lib/atlas/types";

const STORAGE_KEY = "meridian.atlas.v2";

export type ViewState = { x: number; y: number; k: number };

type Persisted = {
  layers: AtlasLayer[];
  paintId: string | null;
  focusId: string | null;
  showStates: boolean;
  showLabels: boolean;
  dotScale: number;
  pinScale: number;
  gap: Gap;
  asCounties: boolean;
  places: Record<string, string>;
};

type AtlasState = Persisted & {
  hydrated: boolean;
  selectedFips: string | null;
  view: ViewState;
  rank: "high" | "low";
  hydrate: () => void;
  setView: (view: ViewState) => void;
  setDotScale: (dotScale: number) => void;
  setPinScale: (pinScale: number) => void;
  setGap: (gap: Gap) => void;
  setAsCounties: (asCounties: boolean) => void;
  setShowStates: (showStates: boolean) => void;
  setShowLabels: (showLabels: boolean) => void;
  setRank: (rank: "high" | "low") => void;
  select: (fips: string | null) => void;
  addLayers: (layers: AtlasLayer[]) => void;
  removeLayer: (id: string) => void;
  toggleLayer: (id: string) => void;
  setPaint: (id: string) => void;
  setFocus: (id: string) => void;
  patchCounty: (
    id: string,
    patch: Partial<Pick<CountyLayer, "ramp" | "mode" | "classes" | "agg" | "colorBy" | "outlineColor">>,
  ) => void;
  patchRamp: (id: string, ramp: RampId) => void;
  patchPin: (id: string, patch: { icon?: PinIcon; pinColor?: string }) => void;
  setOpacity: (id: string, opacity: number) => void;
  mergePlaces: (extra: Record<string, string>) => void;
  loadSample: () => void;
  loadView: (next: Persisted) => void;
};

function paintFrom(layers: AtlasLayer[], current: string | null): string | null {
  const counties = layers.filter(
    (layer): layer is CountyLayer => layer.kind === "counties" && !layer.outline && layer.visible,
  );
  if (current && counties.some((layer) => layer.id === current)) return current;
  return counties[0]?.id ?? null;
}

export function shownPaint(layers: AtlasLayer[], paintId: string | null): CountyLayer | undefined {
  const id = paintFrom(layers, paintId);
  return layers.find((layer): layer is CountyLayer => layer.kind === "counties" && layer.id === id);
}

function freshSample(): Persisted {
  const layers = partnerLayers();
  const paint = layers.find((layer) => layer.id === "partner-markets");
  return {
    layers,
    paintId: paint?.kind === "counties" ? paint.id : paintFrom(layers, null),
    focusId: paint?.kind === "counties" ? paint.id : paintFrom(layers, null),
    showStates: true,
    showLabels: false,
    dotScale: 1,
    pinScale: 1,
    gap: "all",
    asCounties: false,
    places: {},
  };
}

function load(): Persisted | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Persisted;
    if (!Array.isArray(parsed.layers)) return null;
    return {
      layers: parsed.layers,
      paintId: paintFrom(parsed.layers, parsed.paintId ?? null),
      focusId:
        typeof parsed.focusId === "string" && parsed.layers.some((layer) => layer.id === parsed.focusId)
          ? parsed.focusId
          : paintFrom(parsed.layers, parsed.paintId ?? null),
      showStates: parsed.showStates !== false,
      showLabels: Boolean(parsed.showLabels),
      dotScale: typeof parsed.dotScale === "number" ? parsed.dotScale : 1,
      pinScale: typeof parsed.pinScale === "number" ? parsed.pinScale : 0.85,
      gap: parsed.gap === "inside" || parsed.gap === "outside" ? parsed.gap : "all",
      asCounties: Boolean(parsed.asCounties),
      places: parsed.places && typeof parsed.places === "object" ? parsed.places : {},
    };
  } catch {
    return null;
  }
}

function persist(state: AtlasState) {
  const payload: Persisted = {
    layers: state.layers,
    paintId: state.paintId,
    focusId: state.focusId,
    showStates: state.showStates,
    showLabels: state.showLabels,
    dotScale: state.dotScale,
    pinScale: state.pinScale,
    gap: state.gap,
    asCounties: state.asCounties,
    places: state.places,
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* Quota: the session still holds the sheets. */
  }
}

export const useAtlas = create<AtlasState>((set, get) => ({
  ...freshSample(),
  hydrated: false,
  selectedFips: null,
  view: { x: 0, y: 0, k: 1 },
  rank: "high",
  hydrate: () => {
    if (get().hydrated) return;
    const saved = load();
    set(saved ? { ...saved, hydrated: true } : { hydrated: true });
  },
  setView: (view) => set({ view }),
  setDotScale: (dotScale) => set({ dotScale }),
  setPinScale: (pinScale) => set({ pinScale }),
  setGap: (gap) => set({ gap }),
  setAsCounties: (asCounties) => set({ asCounties }),
  setShowStates: (showStates) => set({ showStates }),
  setShowLabels: (showLabels) => set({ showLabels }),
  setRank: (rank) => set({ rank }),
  select: (selectedFips) => set({ selectedFips }),
  addLayers: (incoming) => {
    keepStaged(incoming.map((layer) => layer.id));
    set((state) => {
      const layers = [
        ...incoming,
        ...state.layers.map((layer) =>
          layer.fileName === "sample" ? { ...layer, visible: false } : layer,
        ),
      ];
      const painted = incoming.find((layer) => layer.kind === "counties" && !layer.outline);
      return {
        layers,
        paintId: painted?.id ?? paintFrom(layers, state.paintId),
        focusId: incoming[0]?.id ?? state.focusId,
      };
    });
  },
  removeLayer: (id) => {
    forgetRoster(id);
    set((state) => {
      const layers = state.layers.filter((layer) => layer.id !== id);
      return {
        layers,
        paintId: state.paintId === id ? paintFrom(layers, null) : state.paintId,
        focusId: state.focusId === id ? (layers[0]?.id ?? null) : state.focusId,
      };
    });
  },
  toggleLayer: (id) =>
    set((state) => {
      const layers = state.layers.map((layer) =>
        layer.id === id ? { ...layer, visible: !layer.visible } : layer,
      );
      return { layers, paintId: paintFrom(layers, state.paintId) };
    }),
  setPaint: (id) => set({ paintId: id, focusId: id }),
  setFocus: (id) => set({ focusId: id }),
  patchCounty: (id, patch) =>
    set((state) => ({
      layers: state.layers.map((layer) =>
        layer.id === id && layer.kind === "counties" ? { ...layer, ...patch } : layer,
      ),
    })),
  patchRamp: (id, ramp) =>
    set((state) => ({
      layers: state.layers.map((layer) => (layer.id === id ? { ...layer, ramp } : layer)),
    })),
  patchPin: (id, patch) =>
    set((state) => ({
      layers: state.layers.map((layer) =>
        layer.id === id && layer.kind === "pins" ? { ...layer, ...patch } : layer,
      ),
    })),
  setOpacity: (id, opacity) =>
    set((state) => ({
      layers: state.layers.map((layer) => (layer.id === id ? { ...layer, opacity } : layer)),
    })),
  mergePlaces: (extra) => set((state) => ({ places: { ...state.places, ...extra } })),
  loadSample: () =>
    set((state) => {
      const additions: AtlasLayer[] = [];
      if (!state.layers.some((layer) => layer.id === "sample-demand")) additions.push(sampleCountyLayer());
      if (!state.layers.some((layer) => layer.id === "sample-pins")) additions.push(samplePinLayer());
      if (additions.length === 0) {
        return {
          layers: state.layers.map((layer) =>
            layer.fileName === "sample" ? { ...layer, visible: true } : layer,
          ),
          paintId: state.layers.some((layer) => layer.id === "sample-demand")
            ? "sample-demand"
            : state.paintId,
        };
      }
      return {
        layers: [...additions, ...state.layers],
        paintId: additions.find((layer) => layer.kind === "counties")?.id ?? state.paintId,
      };
    }),
  loadView: (next) =>
    set({
      layers: next.layers,
      paintId: paintFrom(next.layers, next.paintId),
      focusId:
        next.focusId && next.layers.some((layer) => layer.id === next.focusId)
          ? next.focusId
          : paintFrom(next.layers, next.paintId),
      showStates: next.showStates !== false,
      showLabels: Boolean(next.showLabels),
      dotScale: typeof next.dotScale === "number" ? next.dotScale : 1,
      pinScale: typeof next.pinScale === "number" ? next.pinScale : 1,
      gap: next.gap === "inside" || next.gap === "outside" ? next.gap : "all",
      asCounties: Boolean(next.asCounties),
      places: next.places && typeof next.places === "object" ? next.places : {},
      selectedFips: null,
    }),
}));

useAtlas.subscribe((state) => {
  if (!state.hydrated) return;
  persist(state);
});

export type { Agg, ClassMode, RampId };
