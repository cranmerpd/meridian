import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Minus, Plus, Scan } from "lucide-react";
import { buildScale, categoryPalette, colorFor, formatNum, mixStops, RAMPS } from "@/lib/atlas/color";
import {
  BASE_RADIUS,
  MAP_H,
  MAP_W,
  byFips,
  clampView,
  nearestCounty,
  placed,
  stateLabels,
  statePaths,
} from "@/lib/atlas/geo";
import { countyLabel } from "@/lib/atlas/join";
import { shownPaint, useAtlas } from "@/lib/atlas/store";
import type { CountyLayer, Pin, PinLayer } from "@/lib/atlas/types";
import { PinMark, colorForName, iconForName } from "@/components/atlas/pin-mark";
import { cn } from "@/lib/cn";

const Dots = memo(function Dots({
  fills,
  strokes,
  radius,
}: {
  fills: string[];
  strokes: string[];
  radius: number;
}) {
  return (
    <g>
      {placed.map((county, index) => {
        const outlined = strokes[index] !== "var(--color-field)";
        return (
          <circle
            key={county.fips}
            cx={county.x}
            cy={county.y}
            r={radius}
            fill={fills[index]}
            stroke={strokes[index]}
            strokeWidth={outlined ? 2.4 : 0.7}
            vectorEffect="non-scaling-stroke"
          />
        );
      })}
    </g>
  );
});

export function CountyMap() {
  const svgRef = useRef<SVGSVGElement>(null);
  const layers = useAtlas((state) => state.layers);
  const paintId = useAtlas((state) => state.paintId);
  const showStates = useAtlas((state) => state.showStates);
  const showLabels = useAtlas((state) => state.showLabels);
  const dotScale = useAtlas((state) => state.dotScale);
  const pinScale = useAtlas((state) => state.pinScale);
  const setPinScale = useAtlas((state) => state.setPinScale);
  const selectedFips = useAtlas((state) => state.selectedFips);
  const view = useAtlas((state) => state.view);
  const setView = useAtlas((state) => state.setView);
  const select = useAtlas((state) => state.select);
  const setDotScale = useAtlas((state) => state.setDotScale);
  const setShowStates = useAtlas((state) => state.setShowStates);

  const [ready, setReady] = useState(false);
  const [tip, setTip] = useState<{ x: number; y: number; title: string; lines: string[] } | null>(
    null,
  );

  const paint = shownPaint(layers, paintId);

  const radius = BASE_RADIUS * dotScale;

  const fills = useMemo(() => {
    if (!paint || !paint.visible) return placed.map(() => "var(--color-quiet)");
    if (paint.colorBy === "category" && paint.categories) {
      const palette = categoryPalette(Object.values(paint.categories));
      return placed.map((county) => {
        const name = paint.categories?.[county.fips];
        return name ? (palette.get(name) ?? "var(--color-quiet)") : "var(--color-quiet)";
      });
    }
    const values = Object.values(paint.values);
    const scale = buildScale(values, paint.mode, paint.classes);
    return placed.map((county) =>
      colorFor(paint.values[county.fips], scale, paint.ramp, paint.mode, paint.classes),
    );
  }, [paint]);

  const strokes = useMemo(() => {
    const coverage = layers.filter(
      (layer): layer is CountyLayer => layer.kind === "counties" && Boolean(layer.outline) && layer.visible,
    );
    if (coverage.length === 0) return placed.map(() => "var(--color-field)");
    const palettes = coverage.map((layer) => categoryPalette(Object.values(layer.categories ?? {})));
    return placed.map((county) => {
      for (let index = 0; index < coverage.length; index += 1) {
        const name = coverage[index]?.categories?.[county.fips];
        if (name) return palettes[index]?.get(name) ?? "var(--color-field)";
      }
      return "var(--color-field)";
    });
  }, [layers]);

  const pinLayers = layers.filter((layer): layer is PinLayer => layer.kind === "pins" && layer.visible);

  const viewRef = useRef(view);
  viewRef.current = view;
  const drag = useRef<{ px: number; py: number; vx: number; vy: number; moved: boolean } | null>(null);

  function toMap(clientX: number, clientY: number) {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    const scale = Math.min(rect.width / MAP_W, rect.height / MAP_H);
    if (scale <= 0) return null;
    const ox = (rect.width - MAP_W * scale) / 2;
    const oy = (rect.height - MAP_H * scale) / 2;
    const vx = (clientX - rect.left - ox) / scale;
    const vy = (clientY - rect.top - oy) / scale;
    const current = viewRef.current;
    return {
      vx,
      vy,
      mx: (vx - current.x) / current.k,
      my: (vy - current.y) / current.k,
      scale,
      rect,
    };
  }

  function tooltipForCounty(fips: string): { title: string; lines: string[] } | null {
    const county = byFips.get(fips);
    if (!county) return null;
    const lines: string[] = [];
    for (const layer of layers) {
      if (!layer.visible || layer.kind !== "counties") continue;
      const value = layer.values[county.fips];
      const category = layer.categories?.[county.fips];
      const detail = layer.details?.[county.fips];
      if (layer.colorBy === "category" && category) {
        lines.push(`${layer.name} · ${category}`);
        if (detail) lines.push(detail);
        else if (value != null) lines.push(`${formatNum(value)} ${layer.valueLabel.toLowerCase()}`);
      } else if (detail && category) {
        lines.push(
          value == null
            ? `${layer.name} · ${category}`
            : `${layer.name} · ${formatNum(value)} · ${category}`,
        );
        lines.push(detail);
      } else {
        lines.push(value == null ? `${layer.name} · no value` : `${layer.name} · ${formatNum(value)}`);
      }
    }
    return { title: countyLabel(county), lines };
  }

  useEffect(() => {
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const mapped = toMap(event.clientX, event.clientY);
      if (!mapped) return;
      const current = viewRef.current;
      const nextK = Math.min(14, Math.max(1, current.k * (event.deltaY < 0 ? 1.12 : 1 / 1.12)));
      const mx = (mapped.vx - current.x) / current.k;
      const my = (mapped.vy - current.y) / current.k;
      setView(clampView({ k: nextK, x: mapped.vx - nextK * mx, y: mapped.vy - nextK * my }));
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [setView, ready]);

  const selected = selectedFips ? byFips.get(selectedFips) : undefined;

  if (!ready) {
    return <div className="h-full min-h-0 w-full bg-field" />;
  }

  return (
    <div className="relative h-full min-h-0 w-full bg-field">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${MAP_W} ${MAP_H}`}
        className="h-full w-full touch-none"
        role="img"
        aria-label="Continental United States, one dot per county"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          (event.currentTarget as SVGSVGElement).setPointerCapture(event.pointerId);
          drag.current = {
            px: event.clientX,
            py: event.clientY,
            vx: viewRef.current.x,
            vy: viewRef.current.y,
            moved: false,
          };
        }}
        onPointerMove={(event) => {
          const active = drag.current;
          if (active && (event.currentTarget as SVGSVGElement).hasPointerCapture(event.pointerId)) {
            const mapped = toMap(event.clientX, event.clientY);
            const origin = toMap(active.px, active.py);
            if (!mapped || !origin) return;
            const dx = mapped.vx - origin.vx;
            const dy = mapped.vy - origin.vy;
            if (Math.hypot(event.clientX - active.px, event.clientY - active.py) > 4) {
              active.moved = true;
            }
            setView(clampView({ x: active.vx + dx, y: active.vy + dy, k: viewRef.current.k }));
            setTip(null);
            return;
          }
          const mapped = toMap(event.clientX, event.clientY);
          if (!mapped) return;
          const pinHit = (14 * pinScale) / viewRef.current.k;
          let bestPin: { pin: Pin; layer: PinLayer; distance: number } | null = null;
          for (const layer of pinLayers) {
            for (const pin of layer.pins) {
              const distance = Math.hypot(pin.x - mapped.mx, pin.y - mapped.my);
              if (distance < pinHit && (!bestPin || distance < bestPin.distance)) {
                bestPin = { pin, layer, distance };
              }
            }
          }
          const box = (event.currentTarget as SVGSVGElement).getBoundingClientRect();
          const x = event.clientX - box.left;
          const y = event.clientY - box.top;
          if (bestPin) {
            const value =
              bestPin.pin.value == null ? null : formatNum(bestPin.pin.value);
            setTip({
              x,
              y,
              title: bestPin.pin.label,
              lines: [
                value ? `${bestPin.layer.name} · ${value}` : bestPin.layer.name,
                bestPin.pin.note ?? `${bestPin.pin.lat.toFixed(3)}, ${bestPin.pin.lon.toFixed(3)}`,
              ],
            });
            return;
          }
          const county = nearestCounty(mapped.mx, mapped.my, radius * 1.8);
          if (!county) {
            setTip(null);
            return;
          }
          const next = tooltipForCounty(county.fips);
          if (!next) return;
          setTip({ x, y, ...next });
        }}
        onPointerUp={(event) => {
          const active = drag.current;
          drag.current = null;
          if (!active || active.moved) return;
          const mapped = toMap(event.clientX, event.clientY);
          if (!mapped) return;
          const county = nearestCounty(mapped.mx, mapped.my, radius * 1.8);
          select(county && county.fips !== selectedFips ? county.fips : null);
        }}
        onPointerLeave={() => setTip(null)}
        onDoubleClick={(event) => {
          const mapped = toMap(event.clientX, event.clientY);
          if (!mapped) return;
          const current = viewRef.current;
          const nextK = Math.min(14, current.k * 1.8);
          setView(
            clampView({
              k: nextK,
              x: mapped.vx - nextK * mapped.mx,
              y: mapped.vy - nextK * mapped.my,
            }),
          );
        }}
      >
        <rect width={MAP_W} height={MAP_H} fill="var(--color-field)" />
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {showStates
            ? statePaths.map((feature) => (
                <path
                  key={feature.usps}
                  d={feature.d}
                  fill="none"
                  stroke="var(--color-guide)"
                  strokeWidth={1}
                  vectorEffect="non-scaling-stroke"
                />
              ))
            : null}
          <Dots fills={fills} strokes={strokes} radius={radius} />
          {selected ? (
            <circle
              cx={selected.x}
              cy={selected.y}
              r={radius + 1.6}
              fill="none"
              stroke="var(--color-ink)"
              strokeWidth={1.6}
              vectorEffect="non-scaling-stroke"
            />
          ) : null}
          {pinLayers.map((layer) => {
            const color = colorForName(layer.name, layer.pinColor);
            const icon = iconForName(layer.name, layer.icon);
            return (
              <g key={layer.id}>
                {layer.pins.map((pin) => (
                  <g key={pin.id} transform={`translate(${pin.x} ${pin.y}) scale(${1 / view.k})`}>
                    <PinMark icon={icon} color={color} size={16 * pinScale} />
                  </g>
                ))}
              </g>
            );
          })}
          {showLabels && view.k >= 1.6
            ? stateLabels.map((label) => (
                <g key={label.usps} transform={`translate(${label.x} ${label.y}) scale(${1 / view.k})`}>
                  <text
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fill="var(--color-ink)"
                    fillOpacity={0.55}
                    fontSize={12}
                    fontFamily="var(--font-sans)"
                    style={{ letterSpacing: "0.14em" }}
                  >
                    {label.usps}
                  </text>
                </g>
              ))
            : null}
        </g>
      </svg>

      {tip ? (
        <div
          className="pointer-events-none absolute z-10 max-w-64 rounded-card border border-line bg-surface px-3 py-2 shadow-float"
          style={{
            left: Math.min(tip.x + 14, (svgRef.current?.clientWidth ?? 320) - 200),
            top: Math.max(8, tip.y - 18),
          }}
        >
          <p className="font-display text-sm leading-snug text-ink">{tip.title}</p>
          {tip.lines.map((line) => (
            <p key={line} className="mt-0.5 text-xs leading-snug text-muted">
              {line}
            </p>
          ))}
        </div>
      ) : null}

      <div className="pointer-events-none absolute inset-x-3 bottom-3 flex flex-col items-stretch gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-2">
          <Legend layer={paint?.outline ? undefined : paint} />
          <CoverageLegend layers={layers} />
        </div>
        <div className="pointer-events-auto flex items-center gap-2 self-end rounded-card border border-line bg-surface px-3 py-2 shadow-float">
          <label className="flex items-center gap-2 text-xs text-muted">
            Dots
            <input
              type="range"
              min={0.65}
              max={1.7}
              step={0.05}
              value={dotScale}
              aria-label="Dot size"
              onChange={(event) => setDotScale(Number(event.target.value))}
              className="h-1 w-20 accent-accent"
            />
          </label>
          <label className="flex items-center gap-2 text-xs text-muted">
            Pins
            <input
              type="range"
              min={0.55}
              max={1.8}
              step={0.05}
              value={pinScale}
              aria-label="Pin size"
              onChange={(event) => setPinScale(Number(event.target.value))}
              className="h-1 w-20 accent-accent"
            />
          </label>
          <button
            type="button"
            onClick={() => setShowStates(!showStates)}
            className={cn(
              "h-9 rounded-lg px-2 text-xs",
              showStates ? "bg-ink text-paper" : "text-muted",
            )}
            aria-pressed={showStates}
          >
            Guides
          </button>
        </div>
      </div>

      <div className="absolute top-3 right-3 flex flex-col gap-1">
        <MapButton label="Zoom in" onClick={() => setView(clampView({ ...view, k: view.k * 1.3 }))}>
          <Plus className="size-4" />
        </MapButton>
        <MapButton label="Zoom out" onClick={() => setView(clampView({ ...view, k: view.k / 1.3 }))}>
          <Minus className="size-4" />
        </MapButton>
        <MapButton label="Fit the map" onClick={() => setView({ x: 0, y: 0, k: 1 })}>
          <Scan className="size-4" />
        </MapButton>
      </div>
    </div>
  );
}

function MapButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex size-11 items-center justify-center rounded-card border border-line bg-surface text-ink shadow-float"
    >
      {children}
    </button>
  );
}

function CoverageLegend({ layers }: { layers: { kind: string; outline?: boolean; visible: boolean; name: string; categories?: Record<string, string> }[] }) {
  const coverage = layers.filter(
    (layer) => layer.kind === "counties" && layer.outline && layer.visible && layer.categories,
  );
  if (coverage.length === 0) return null;
  const counts = new Map<string, number>();
  for (const layer of coverage) {
    for (const name of Object.values(layer.categories ?? {})) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const rows = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const palette = categoryPalette(rows.map(([name]) => name));
  return (
    <div className="pointer-events-none max-h-[28vh] overflow-hidden rounded-card border border-line bg-surface px-3 py-2 shadow-float sm:max-w-80">
      <p className="truncate text-xs text-muted">Market outline</p>
      <ul className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1">
        {rows.map(([name, count]) => (
          <li key={name} className="flex items-center gap-2 text-xs text-ink">
            <span className="size-2.5 shrink-0 rounded-full border-2 bg-transparent" style={{ borderColor: palette.get(name) }} />
            <span className="min-w-0 flex-1 truncate">{name}</span>
            <span className="tabular-nums text-muted">{count}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Legend({ layer }: { layer: CountyLayer | undefined }) {
  if (!layer || !layer.visible) {
    return (
      <div className="pointer-events-none rounded-card border border-line bg-surface px-3 py-2 text-xs text-muted shadow-float">
        Dots are quiet until a layer is coloring them.
      </div>
    );
  }
  if (layer.colorBy === "category" && layer.categories) {
    const counts = new Map<string, number>();
    for (const name of Object.values(layer.categories)) counts.set(name, (counts.get(name) ?? 0) + 1);
    const rows = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const palette = categoryPalette(rows.map(([name]) => name));
    return (
      <div className="pointer-events-none max-h-[34vh] overflow-hidden rounded-card border border-line bg-surface px-3 py-2 shadow-float sm:max-w-80">
        <p className="truncate text-xs text-muted">{layer.name}</p>
        <ul className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1">
          {rows.map(([name, count]) => (
            <li key={name} className="flex items-center gap-2 text-xs text-ink">
              <span
                className="size-2.5 shrink-0 rounded-full"
                style={{ background: palette.get(name) }}
              />
              <span className="min-w-0 flex-1 truncate">{name}</span>
              <span className="tabular-nums text-muted">{count}</span>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  const values = Object.values(layer.values);
  const scale = buildScale(values, layer.mode, layer.classes);
  const stops = RAMPS[layer.ramp].stops;
  return (
    <div className="pointer-events-none max-w-56 rounded-card border border-line bg-surface px-3 py-2 shadow-float">
      <p className="truncate text-xs text-muted">{layer.name}</p>
      <div
        className="mt-1.5 h-2 rounded-full"
        style={{
          background:
            layer.mode === "continuous"
              ? `linear-gradient(90deg, ${stops.join(", ")})`
              : `linear-gradient(90deg, ${Array.from({ length: layer.classes }, (_, index) => {
                  const color = mixStops(stops, index / Math.max(1, layer.classes - 1));
                  const start = (index / layer.classes) * 100;
                  const end = ((index + 1) / layer.classes) * 100;
                  return `${color} ${start}%, ${color} ${end}%`;
                }).join(", ")})`,
        }}
      />
      <div className="mt-1 flex justify-between text-xs tabular-nums text-ink">
        <span>{formatNum(scale.min)}</span>
        <span>{formatNum(scale.max)}</span>
      </div>
    </div>
  );
}
