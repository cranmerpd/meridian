import { useMemo, useRef } from "react";
import { Eye, EyeOff, Trash2 } from "lucide-react";
import { buildScale, formatNum, layerColor, PIN_COLORS, RAMPS, RAMP_IDS } from "@/lib/atlas/color";
import { coveredSet, visibleValues } from "@/lib/atlas/gap";
import { byFips, frameOn, placed } from "@/lib/atlas/geo";
import { countyLabel } from "@/lib/atlas/join";
import { COUNTY_TEMPLATE, downloadText, PIN_TEMPLATE } from "@/lib/atlas/parse";
import { shownPaint, useAtlas } from "@/lib/atlas/store";
import type { ClassMode, CountyLayer, PinIcon } from "@/lib/atlas/types";
import { PIN_ICONS, PinMark, colorForName, iconForName } from "@/components/atlas/pin-mark";
import { cn } from "@/lib/cn";

function median(sorted: number[]): number {
  if (sorted.length === 0) return 0;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2) return sorted[mid]!;
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

export function SidePanel({ onClose }: { onClose?: () => void }) {
  const layers = useAtlas((state) => state.layers);
  const paintId = useAtlas((state) => state.paintId);
  const rank = useAtlas((state) => state.rank);
  const selectedFips = useAtlas((state) => state.selectedFips);
  const toggleLayer = useAtlas((state) => state.toggleLayer);
  const removeLayer = useAtlas((state) => state.removeLayer);
  const setPaint = useAtlas((state) => state.setPaint);
  const setFocus = useAtlas((state) => state.setFocus);
  const focusId = useAtlas((state) => state.focusId);
  const gap = useAtlas((state) => state.gap);
  const loadView = useAtlas((state) => state.loadView);
  const viewFile = useRef<HTMLInputElement>(null);
  const patchCounty = useAtlas((state) => state.patchCounty);
  const patchPin = useAtlas((state) => state.patchPin);
  const setOpacity = useAtlas((state) => state.setOpacity);
  const setRank = useAtlas((state) => state.setRank);
  const select = useAtlas((state) => state.select);
  const setView = useAtlas((state) => state.setView);
  const loadSample = useAtlas((state) => state.loadSample);
  const showLabels = useAtlas((state) => state.showLabels);
  const setShowLabels = useAtlas((state) => state.setShowLabels);

  const paint = shownPaint(layers, paintId);
  const focus = layers.find((layer) => layer.id === focusId);
  const readingLayer = focus?.kind === "counties" ? focus : paint;

  const reading = useMemo(() => {
    if (!readingLayer || readingLayer.kind !== "counties") return null;
    const values = readingLayer.outline ? readingLayer.values : visibleValues(readingLayer, coveredSet(layers), gap);
    const entries = Object.entries(values)
      .map(([fips, value]) => ({ fips, value, county: byFips.get(fips) }))
      .filter((entry): entry is { fips: string; value: number; county: NonNullable<typeof entry.county> } =>
        Boolean(entry.county),
      );
    const numbers = entries.map((entry) => entry.value).sort((a, b) => a - b);
    const ordered = [...entries].sort((a, b) =>
      rank === "high" ? b.value - a.value : a.value - b.value,
    );
    return {
      entries: ordered.slice(0, 8),
      total: numbers.reduce((sum, value) => sum + value, 0),
      median: median(numbers),
      peak: numbers[numbers.length - 1] ?? 0,
      covered: entries.length,
      values,
    };
  }, [readingLayer, rank, layers, gap]);

  function saveView() {
    const state = useAtlas.getState();
    downloadText(
      "meridian-view.json",
      JSON.stringify({
        layers: state.layers,
        paintId: state.paintId,
        focusId: state.focusId,
        showStates: state.showStates,
        showLabels: state.showLabels,
        dotScale: state.dotScale,
        pinScale: state.pinScale,
        gap: state.gap,
        places: state.places,
      }),
    );
  }

  function focusCounty(fips: string) {
    const county = byFips.get(fips);
    if (!county) return;
    select(fips);
    setView(frameOn(county.x, county.y));
    onClose?.();
  }

  function exportLayer() {
    if (!readingLayer || readingLayer.kind !== "counties") return;
    const lines = readingLayer.categories ? ["fips,county,state,value,category"] : ["fips,county,state,value"];
    for (const county of placed) {
      const value = readingLayer.values[county.fips];
      if (value == null) continue;
      const category = readingLayer.categories?.[county.fips]?.replaceAll('"', '""') ?? "";
      lines.push(
        `${county.fips},"${county.name.replaceAll('"', '""')}",${county.state},${value}${
          readingLayer.categories ? `,"${category}"` : ""
        }`,
      );
    }
    const slug = readingLayer.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    downloadText(`${slug || "meridian"}-counties.csv`, lines.join("\n"));
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      <div className="border-b border-line px-4 py-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-display text-lg text-ink">Layers</h2>
          <span className="text-xs tabular-nums text-muted">{layers.length}</span>
        </div>
        <p className="mt-1 text-sm leading-snug text-pretty text-muted">
          Hide a layer without deleting it. A new sheet stays in this browser.
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {layers.length === 0 ? (
          <p className="px-1 py-6 text-sm text-muted">
            No layers yet. Upload a county sheet or a list of latitude and longitude pins.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {layers.map((layer) => {
              const coloring = layer.kind === "counties" && layer.id === paint?.id;
              return (
                <li
                  key={layer.id}
                  className={cn(
                    "rounded-card border bg-paper px-2 py-2",
                    layer.id === focusId ? "border-ink" : "border-line",
                  )}
                >
                  <div className="flex items-start gap-1">
                    <button
                      type="button"
                      aria-label={layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`}
                      aria-pressed={layer.visible}
                      onClick={() => toggleLayer(layer.id)}
                      className="mt-0.5 flex size-11 shrink-0 items-center justify-center rounded-lg text-ink"
                    >
                      {layer.visible ? <Eye className="size-4" /> : <EyeOff className="size-4 text-muted" />}
                    </button>
                    <button type="button" onClick={() => setFocus(layer.id)} className="min-w-0 flex-1 pt-2 text-left">
                      <p className={cn("truncate text-sm font-medium", layer.visible ? "text-ink" : "text-muted")}>
                        {layer.name}
                      </p>
                      <p className="text-xs text-muted">
                        {layer.kind === "counties"
                          ? `${Object.keys(layer.values).length.toLocaleString()} counties`
                          : `${layer.pins.length.toLocaleString()} pins`}
                        {layer.kind === "counties" && layer.unmatchedRows > 0
                          ? ` · ${layer.unmatchedRows.toLocaleString()} skipped`
                          : ""}
                      </p>
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${layer.name}`}
                      onClick={() => removeLayer(layer.id)}
                      className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                  {layer.kind === "counties" && layer.outline ? (
                    <div className="mb-1 ml-12 flex flex-wrap gap-1">
                      {PIN_COLORS.map((color) => (
                        <button
                          key={color}
                          type="button"
                          aria-label={`Outline color ${color}`}
                          aria-pressed={layerColor(layer.name, layer.outlineColor) === color}
                          onClick={() => {
                            setFocus(layer.id);
                            patchCounty(layer.id, { outlineColor: color });
                          }}
                          className={cn(
                            "size-5 rounded-full border-2 bg-transparent",
                            layerColor(layer.name, layer.outlineColor) === color &&
                              "ring-2 ring-ink ring-offset-2 ring-offset-paper",
                          )}
                          style={{ borderColor: color }}
                        />
                      ))}
                    </div>
                  ) : layer.kind === "counties" ? (
                    <div className="mb-1 ml-12">
                      <button
                        type="button"
                        onClick={() => setPaint(layer.id)}
                        className={cn(
                          "rounded-full px-2.5 py-1 text-xs",
                          coloring ? "bg-accent text-accent-ink" : "text-muted",
                        )}
                        aria-pressed={coloring}
                      >
                        {coloring ? "Numbers" : "Use for numbers"}
                      </button>
                      <div className="mt-1.5 grid grid-cols-4 gap-1">
                        {RAMP_IDS.map((ramp) => (
                          <button
                            key={ramp}
                            type="button"
                            aria-label={RAMPS[ramp].name}
                            title={RAMPS[ramp].name}
                            aria-pressed={layer.ramp === ramp}
                            onClick={() => {
                              setFocus(layer.id);
                              patchCounty(layer.id, { ramp });
                            }}
                            className={cn(
                              "h-3.5 rounded-full",
                              layer.ramp === ramp && "ring-2 ring-ink ring-offset-1 ring-offset-paper",
                            )}
                            style={{ background: `linear-gradient(90deg, ${RAMPS[ramp].stops.join(", ")})` }}
                          />
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="mb-1 ml-12 flex flex-col gap-1.5">
                      <div className="flex gap-1">
                        {PIN_ICONS.map((item) => {
                          const current = iconForName(layer.name, layer.icon);
                          const swatch = colorForName(layer.name, layer.pinColor);
                          return (
                          <button
                            key={item.id}
                            type="button"
                            aria-label={item.label}
                            title={item.label}
                            aria-pressed={current === item.id}
                            onClick={() => {
                              setFocus(layer.id);
                              patchPin(layer.id, { icon: item.id satisfies PinIcon });
                            }}
                            className={cn(
                              "flex size-7 items-center justify-center rounded-md",
                              current === item.id ? "bg-ink" : "bg-surface",
                            )}
                          >
                            <svg viewBox="-10 -10 20 20" className="size-4">
                              <PinMark icon={item.id} color={current === item.id ? "#efeae2" : swatch} size={16} />
                            </svg>
                          </button>
                          );
                        })}
                      </div>
                      <div className="flex gap-1">
                        {PIN_COLORS.map((color) => (
                          <button
                            key={color}
                            type="button"
                            aria-label={`Pin color ${color}`}
                            aria-pressed={colorForName(layer.name, layer.pinColor) === color}
                            onClick={() => {
                              setFocus(layer.id);
                              patchPin(layer.id, { pinColor: color });
                            }}
                            className={cn(
                              "size-5 rounded-full",
                              colorForName(layer.name, layer.pinColor) === color &&
                                "ring-2 ring-ink ring-offset-2 ring-offset-paper",
                            )}
                            style={{ background: color }}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                  <label className="mt-1 ml-12 flex items-center gap-2 pr-2 text-xs text-muted">
                    Fade
                    <input
                      type="range"
                      min={0.2}
                      max={1}
                      step={0.05}
                      value={layer.opacity ?? 1}
                      aria-label={`Opacity for ${layer.name}`}
                      onChange={(event) => setOpacity(layer.id, Number(event.target.value))}
                      className="h-1 flex-1 accent-accent"
                    />
                  </label>
                  {layer.issues.length > 0 ? (
                    <p className="px-2 pb-1 text-xs leading-snug text-muted">{layer.issues[0]}</p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}

        {reading && readingLayer && readingLayer.kind === "counties" && !readingLayer.outline ? (
          <section className="mt-5 px-1">
            <div className="flex items-baseline justify-between">
              <h3 className="text-xs tracking-wide text-muted uppercase">Reading</h3>
              <button type="button" onClick={exportLayer} className="text-xs text-accent">
                Export
              </button>
            </div>
            <dl className="mt-2 grid grid-cols-3 gap-2">
              <Stat label="Total" value={formatNum(reading.total)} />
              <Stat label="Median" value={formatNum(reading.median)} />
              <Stat label="Counties" value={reading.covered.toLocaleString()} />
            </dl>
            <Histogram values={Object.values(reading.values)} rampStops={RAMPS[readingLayer.ramp].stops} mode={readingLayer.mode} classes={readingLayer.classes} />
            <div className="mt-3 flex gap-1">
              <ClassButton active={rank === "high"} onClick={() => setRank("high")} label="Highest" />
              <ClassButton active={rank === "low"} onClick={() => setRank("low")} label="Quietest" />
            </div>
            <ol className="mt-2">
              {reading.entries.map((entry, index) => {
                const width = reading.peak === 0 ? 0 : Math.max(6, (Math.abs(entry.value) / Math.abs(reading.peak || 1)) * 100);
                const active = entry.fips === selectedFips;
                return (
                  <li key={entry.fips}>
                    <button
                      type="button"
                      onClick={() => focusCounty(entry.fips)}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-lg px-1 py-1.5 text-left",
                        active && "bg-paper",
                      )}
                    >
                      <span className="w-4 text-xs tabular-nums text-muted">{index + 1}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm text-ink">{countyLabel(entry.county)}</span>
                        {readingLayer.categories?.[entry.fips] ? (
                          <span className="block truncate text-xs text-muted">{readingLayer.categories[entry.fips]}</span>
                        ) : null}
                        <span className="mt-1 block h-1 overflow-hidden rounded-full bg-line">
                          <span
                            className="block h-full rounded-full bg-accent"
                            style={{ width: `${Math.min(100, width)}%` }}
                          />
                        </span>
                      </span>
                      <span className="text-sm tabular-nums text-ink">{formatNum(entry.value)}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-line px-4 py-3">
        <button type="button" onClick={() => setShowLabels(!showLabels)} className="text-sm text-muted">
          {showLabels ? "Hide state tags" : "State tags when zoomed"}
        </button>
        <div className="flex gap-3">
          <button type="button" onClick={saveView} className="text-sm text-muted">
            Save view
          </button>
          <button type="button" onClick={() => viewFile.current?.click()} className="text-sm text-muted">
            Open view
          </button>
          <input
            ref={viewFile}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              void file.text().then((text) => {
                try {
                  const parsed = JSON.parse(text) as { layers?: unknown };
                  if (!parsed || !Array.isArray(parsed.layers)) return;
                  loadView(parsed as Parameters<typeof loadView>[0]);
                } catch {
                  /* Not a view file. */
                }
              });
            }}
          />
          <button
            type="button"
            onClick={() => downloadText("meridian-counties.csv", COUNTY_TEMPLATE)}
            className="text-sm text-muted"
          >
            County template
          </button>
          <button
            type="button"
            onClick={() => downloadText("meridian-pins.csv", PIN_TEMPLATE)}
            className="text-sm text-muted"
          >
            Pin template
          </button>
          <button type="button" onClick={loadSample} className="text-sm text-accent">
            Sample
          </button>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-paper px-2 py-2">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="text-sm font-medium tabular-nums text-ink">{value}</dd>
    </div>
  );
}

function ClassButton({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "h-9 rounded-lg px-1 text-xs",
        active ? "bg-ink text-paper" : "bg-paper text-muted",
      )}
    >
      {label}
    </button>
  );
}

function Histogram({
  values,
  rampStops,
  mode,
  classes,
}: {
  values: number[];
  rampStops: string[];
  mode: ClassMode;
  classes: number;
}) {
  const bins = 16;
  if (values.length === 0) return null;
  const scale = buildScale(values, "continuous", classes);
  const counts = Array.from({ length: bins }, () => 0);
  for (const value of values) {
    const t =
      scale.max === scale.min ? 0 : Math.sqrt(Math.min(1, Math.max(0, (value - scale.min) / (scale.max - scale.min))));
    const index = Math.min(bins - 1, Math.max(0, Math.floor(t * bins)));
    counts[index] = (counts[index] ?? 0) + 1;
  }
  const peak = Math.max(...counts, 1);
  return (
    <div className="mt-3 flex h-12 items-end gap-0.5" aria-hidden>
      {counts.map((count, index) => (
        <div
          key={index}
          className="flex-1 rounded-sm"
          style={{
            height: `${Math.max(8, (count / peak) * 100)}%`,
            background: rampStops[Math.min(rampStops.length - 1, Math.round((index / (bins - 1)) * (rampStops.length - 1)))] ,
            opacity: mode === "continuous" ? 0.55 + (index / bins) * 0.45 : 0.9,
          }}
        />
      ))}
    </div>
  );
}
