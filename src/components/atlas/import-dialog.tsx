import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { buildLayers, guessColumns, type JoinDraft } from "@/lib/atlas/join";
import { sheetColumns, parseSpreadsheet } from "@/lib/atlas/parse";
import { ensureZips } from "@/lib/atlas/zips";
import type { Agg, ClassMode, CountyLayer, DrawMode, PinLayer, RampId, TableSheet } from "@/lib/atlas/types";
import { RAMP_IDS, RAMPS } from "@/lib/atlas/color";
import { cn } from "@/lib/cn";

type Draft = JoinDraft & { sheets: TableSheet[]; sheetIndex: number };

export function ImportDialog({
  file,
  onClose,
  onCommit,
}: {
  file: File | null;
  onClose: () => void;
  onCommit: (layers: ReturnType<typeof buildLayers>["layers"]) => void;
}) {
  return (
    <Dialog.Root open={file != null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/40" />
        <Dialog.Content className="fixed inset-x-3 top-6 z-50 mx-auto max-h-[calc(100dvh-3rem)] w-full max-w-xl overflow-y-auto rounded-card border border-line bg-surface p-4 shadow-float md:p-5">
          {file ? <ImportForm key={file.name + file.size + file.lastModified} file={file} onClose={onClose} onCommit={onCommit} /> : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ImportForm({
  file,
  onClose,
  onCommit,
}: {
  file: File;
  onClose: () => void;
  onCommit: (layers: ReturnType<typeof buildLayers>["layers"]) => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setPending(true);
    void Promise.all([parseSpreadsheet(file), ensureZips()])
      .then(([sheets]) => {
        if (cancelled) return;
        const first = sheets[0];
        if (!first) {
          setError("That file has no rows.");
          setPending(false);
          return;
        }
        const columns = sheetColumns(first.rows);
        const guess = guessColumns(columns, first.rows);
        setDraft({
          sheets,
          sheetIndex: 0,
          name: file.name.replace(/\.[^.]+$/, "") || "Layer",
          fileName: file.name,
          mode: guess.mode,
          fipsCol: guess.fipsCol,
          countyCol: guess.countyCol,
          stateCol: guess.stateCol,
          zipCol: guess.zipCol,
          categoryCol: guess.categoryCol,
          leaderCol: guess.leaderCol,
          valueCol: guess.valueCol,
          agg: guess.valueCol ? "sum" : "count",
          latCol: guess.latCol,
          lonCol: guess.lonCol,
          labelCol: guess.labelCol,
          pinValueCol: guess.pinValueCol,
          ramp: "tide",
          pinRamp: "copper",
          classMode: "continuous",
          classes: 5,
        });
        setError(null);
        setPending(false);
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setError(reason instanceof Error ? reason.message : "Couldn't read that file.");
        setPending(false);
      });
    return () => {
      cancelled = true;
    };
  }, [file]);

  const rows = draft?.sheets[draft.sheetIndex]?.rows ?? [];
  const columns = useMemo(() => sheetColumns(rows), [rows]);
  const preview = useMemo(() => {
    if (!draft) return null;
    return buildLayers(draft, rows);
  }, [draft, rows]);

  function patch(partial: Partial<Draft>) {
    setDraft((current) => (current ? { ...current, ...partial } : current));
  }

  function chooseSheet(index: number) {
    if (!draft) return;
    const sheet = draft.sheets[index];
    if (!sheet) return;
    const guess = guessColumns(sheetColumns(sheet.rows), sheet.rows);
    setDraft({
      ...draft,
      sheetIndex: index,
      fipsCol: guess.fipsCol,
      countyCol: guess.countyCol,
      stateCol: guess.stateCol,
      zipCol: guess.zipCol,
      categoryCol: guess.categoryCol,
      leaderCol: guess.leaderCol,
      valueCol: guess.valueCol,
      agg: guess.valueCol ? "sum" : "count",
      latCol: guess.latCol,
      lonCol: guess.lonCol,
      labelCol: guess.labelCol,
      pinValueCol: guess.pinValueCol,
      mode: guess.mode,
    });
  }

  const countyPreview = preview?.layers.find((layer): layer is CountyLayer => layer.kind === "counties");
  const pinPreview = preview?.layers.find((layer): layer is PinLayer => layer.kind === "pins");
  const countiesOn = draft?.mode === "counties" || draft?.mode === "both";
  const pinsOn = draft?.mode === "pins" || draft?.mode === "both";

  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <div>
          <Dialog.Title className="font-display text-2xl text-ink">Add a layer</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-pretty text-muted">
            County or ZIP sheets color the dots. A ZIP, or latitude and longitude, can drop pins. Nothing leaves this browser.
          </Dialog.Description>
        </div>
        <Dialog.Close className="flex size-11 items-center justify-center rounded-lg text-muted" aria-label="Close">
          <X className="size-4" />
        </Dialog.Close>
      </div>

      {pending ? <p className="py-8 text-sm text-muted">Reading the sheet…</p> : null}
      {error && !draft ? <p className="py-6 text-sm text-ink">{error}</p> : null}

      {draft ? (
        <form
          className="mt-4 flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const result = buildLayers(draft, rows);
            if (result.error || result.layers.length === 0) {
              setError(result.error ?? "Nothing matched.");
              return;
            }
            onCommit(result.layers);
          }}
        >
          {draft.sheets.length > 1 ? (
            <div className="flex flex-wrap gap-1">
              {draft.sheets.map((sheet, index) => (
                <button
                  key={sheet.name}
                  type="button"
                  onClick={() => chooseSheet(index)}
                  className={cn(
                    "h-9 rounded-full px-3 text-sm",
                    index === draft.sheetIndex ? "bg-ink text-paper" : "bg-paper text-muted",
                  )}
                >
                  {sheet.name}
                </button>
              ))}
            </div>
          ) : null}

          <Field label="Layer name">
            <input
              value={draft.name}
              onChange={(event) => patch({ name: event.target.value })}
              className="field"
            />
          </Field>

          <div className="grid grid-cols-3 gap-1 rounded-card bg-paper p-1">
            {(
              [
                ["counties", "Counties"],
                ["pins", "Pins"],
                ["both", "Both"],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                aria-pressed={draft.mode === mode}
                onClick={() => patch({ mode: mode satisfies DrawMode })}
                className={cn(
                  "h-10 rounded-lg text-sm",
                  draft.mode === mode ? "bg-surface text-ink shadow-sm" : "text-muted",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {countiesOn ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <SelectField label="FIPS" value={draft.fipsCol} columns={columns} onChange={(fipsCol) => patch({ fipsCol })} />
              <SelectField label="County" value={draft.countyCol} columns={columns} onChange={(countyCol) => patch({ countyCol })} />
              <SelectField label="ZIP" value={draft.zipCol} columns={columns} onChange={(zipCol) => patch({ zipCol })} />
              <SelectField label="Category" value={draft.categoryCol} columns={columns} onChange={(categoryCol) => patch({ categoryCol })} />
              <SelectField label="State" value={draft.stateCol} columns={columns} onChange={(stateCol) => patch({ stateCol })} />
              <SelectField
                label="Value"
                value={draft.valueCol}
                columns={columns}
                emptyLabel="Count rows"
                onChange={(valueCol) => patch({ valueCol, agg: valueCol ? draft.agg : "count" })}
              />
            </div>
          ) : null}

          {countiesOn && draft.valueCol ? (
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  ["sum", "Sum"],
                  ["avg", "Average"],
                  ["max", "Max"],
                ] as const
              ).map(([agg, label]) => (
                <button
                  key={agg}
                  type="button"
                  aria-pressed={draft.agg === agg}
                  onClick={() => patch({ agg: agg satisfies Agg })}
                  className={cn(
                    "h-10 rounded-lg text-sm",
                    draft.agg === agg ? "bg-ink text-paper" : "bg-paper text-muted",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}

          {pinsOn ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <SelectField label="Latitude" value={draft.latCol} columns={columns} onChange={(latCol) => patch({ latCol })} />
              <SelectField label="Longitude" value={draft.lonCol} columns={columns} onChange={(lonCol) => patch({ lonCol })} />
              <SelectField label="ZIP" value={draft.zipCol} columns={columns} onChange={(zipCol) => patch({ zipCol })} />
              <SelectField label="Pin label" value={draft.labelCol} columns={columns} onChange={(labelCol) => patch({ labelCol })} />
              <SelectField
                label="Pin value"
                value={draft.pinValueCol}
                columns={columns}
                emptyLabel="None"
                onChange={(pinValueCol) => patch({ pinValueCol })}
              />
            </div>
          ) : null}

          <div>
            <p className="mb-2 text-xs tracking-wide text-muted uppercase">Ramp</p>
            <div className="flex gap-2">
              {RAMP_IDS.map((ramp) => (
                <button
                  key={ramp}
                  type="button"
                  aria-label={RAMPS[ramp].name}
                  aria-pressed={draft.ramp === ramp}
                  onClick={() => patch({ ramp: ramp satisfies RampId })}
                  className={cn(
                    "h-8 flex-1 rounded-full",
                    draft.ramp === ramp && "ring-2 ring-ink ring-offset-2 ring-offset-surface",
                  )}
                  style={{ background: `linear-gradient(90deg, ${RAMPS[ramp].stops.join(", ")})` }}
                />
              ))}
            </div>
          </div>

          {countiesOn ? (
            <div className="grid grid-cols-3 gap-1">
              <ModeButton
                active={draft.classMode === "continuous"}
                label="Flow"
                onClick={() => patch({ classMode: "continuous" satisfies ClassMode })}
              />
              <ModeButton
                active={draft.classMode === "quantile"}
                label="5 bins"
                onClick={() => patch({ classMode: "quantile", classes: 5 })}
              />
              <ModeButton
                active={draft.classMode === "equal"}
                label="Even steps"
                onClick={() => patch({ classMode: "equal", classes: 5 })}
              />
            </div>
          ) : null}

          <div className="overflow-x-auto rounded-card border border-line">
            <table className="w-full text-left text-xs">
              <thead className="text-muted">
                <tr>
                  {columns.slice(0, 5).map((column) => (
                    <th key={column} className="px-2 py-2 font-medium">
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 3).map((row, index) => (
                  <tr key={index} className="border-t border-line">
                    {columns.slice(0, 5).map((column) => (
                      <td key={column} className="max-w-32 truncate px-2 py-1.5 text-ink">
                        {row[column]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="text-sm text-ink">
            {rows.length.toLocaleString()} rows
            {countyPreview ? ` · ${Object.keys(countyPreview.values).length.toLocaleString()} counties` : ""}
            {pinPreview ? ` · ${pinPreview.pins.length.toLocaleString()} pins` : ""}
          </p>
          {preview?.error ? <p className="text-sm text-ink">{preview.error}</p> : null}
          {preview?.layers[0]?.issues[0] ? (
            <p className="text-sm text-muted">{preview.layers[0].issues[0]}</p>
          ) : null}

          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={onClose} className="h-11 rounded-lg px-4 text-sm text-muted">
              Cancel
            </button>
            <button
              type="submit"
              disabled={Boolean(preview?.error)}
              className="h-11 rounded-lg bg-accent px-4 text-sm font-medium text-accent-ink disabled:opacity-40"
            >
              Add layer
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs tracking-wide text-muted uppercase">{label}</span>
      {children}
    </label>
  );
}

function SelectField({
  label,
  value,
  columns,
  emptyLabel = "None",
  onChange,
}: {
  label: string;
  value: string;
  columns: string[];
  emptyLabel?: string;
  onChange: (value: string) => void;
}) {
  return (
    <Field label={label}>
      <select value={value} onChange={(event) => onChange(event.target.value)} className="field">
        <option value="">{emptyLabel}</option>
        {columns.map((column) => (
          <option key={column} value={column}>
            {column}
          </option>
        ))}
      </select>
    </Field>
  );
}

function ModeButton({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn("h-10 rounded-lg text-sm", active ? "bg-ink text-paper" : "bg-paper text-muted")}
    >
      {label}
    </button>
  );
}
