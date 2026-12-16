import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { buildLayers, guessColumns, type JoinDraft } from "@/lib/atlas/join";
import { sheetColumns, parseSpreadsheet } from "@/lib/atlas/parse";
import { ensureZips } from "@/lib/atlas/zips";
import type { CountyLayer, DrawMode, TableSheet } from "@/lib/atlas/types";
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
  onCommit,
}: {
  file: File;
  onClose: () => void;
  onCommit: (layers: ReturnType<typeof buildLayers>["layers"]) => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(true);
  const [more, setMore] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setPending(true);
    void Promise.all([parseSpreadsheet(file), ensureZips()])
      .then(([sheets]) => {
        if (cancelled) return;
        if (sheets.length === 0 || sheets.every((sheet) => sheet.rows.length === 0)) {
          setError("That file has no rows.");
          setPending(false);
          return;
        }
        setDraft(densityDraft(sheets, file, densestSheet(sheets)));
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
  const preview = useMemo(() => (draft ? buildLayers(draft, rows) : null), [draft, rows]);

  function patch(partial: Partial<Draft>) {
    setDraft((current) => (current ? { ...current, ...partial } : current));
  }

  const countyPreview = preview?.layers.find((layer): layer is CountyLayer => layer.kind === "counties");
  const noun = columns.some((column) => /customer/i.test(column))
    ? "customers"
    : columns.some((column) => /store/i.test(column))
      ? "stores"
      : "rows";
  const amountColumns = columns.filter(
    (column) => !/zip|postal|phone|fips/i.test(column) && mostlyNumeric(rows, column),
  );

  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <div>
          <Dialog.Title className="font-display text-2xl text-ink">Color the counties</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-pretty text-muted">
            Darker counties have more of this sheet. The file stays in this browser.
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
          className="mt-5 flex flex-col gap-4"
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
          {countyPreview ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <p className="font-display text-4xl tabular-nums text-ink">
                  {countyPreview.matchedRows.toLocaleString()}
                </p>
                <p className="text-sm text-muted">{noun}</p>
              </div>
              <div>
                <p className="font-display text-4xl tabular-nums text-ink">
                  {Object.keys(countyPreview.values).length.toLocaleString()}
                </p>
                <p className="text-sm text-muted">counties</p>
              </div>
            </div>
          ) : (
            <p className="text-sm text-ink">{preview?.error ?? "This sheet needs a ZIP code or a county column."}</p>
          )}
          {countyPreview && countyPreview.unmatchedRows > 0 ? (
            <p className="text-sm text-muted">
              {countyPreview.unmatchedRows.toLocaleString()} {noun} had no ZIP in the lower 48.
            </p>
          ) : null}

          <button
            type="submit"
            disabled={!countyPreview}
            className="h-12 rounded-lg bg-accent text-sm font-medium text-accent-ink disabled:opacity-40"
          >
            Color the map
          </button>

          <button type="button" onClick={() => setMore((open) => !open)} className="self-start text-sm text-muted">
            {more ? "Hide options" : "Not a customer list?"}
          </button>

          {more ? (
            <div className="flex flex-col gap-3">
              {draft.sheets.length > 1 ? (
                <div className="flex flex-wrap gap-1">
                  {draft.sheets.map((sheet, index) => (
                    <button
                      key={sheet.name}
                      type="button"
                      onClick={() => setDraft(densityDraft(draft.sheets, file, index))}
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
              <SelectField
                label="Color by"
                value={draft.valueCol}
                columns={amountColumns}
                emptyLabel="How many rows"
                onChange={(valueCol) =>
                  patch({
                    valueCol,
                    agg: valueCol ? "sum" : "count",
                    name: valueCol || (noun === "customers" ? "Customer density" : draft.name),
                  })
                }
              />
              <label className="flex h-11 items-center gap-3 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={draft.mode === "both"}
                  onChange={(event) => patch({ mode: event.target.checked ? "both" : "counties" })}
                  className="size-4"
                />
                Also drop a pin for each row
              </label>
            </div>
          ) : null}
          {error && draft ? <p className="text-sm text-ink">{error}</p> : null}
        </form>
      ) : null}
    </div>
  );
}

function densestSheet(sheets: TableSheet[]): number {
  let best = 0;
  let bestRows = -1;
  sheets.forEach((sheet, index) => {
    const guess = guessColumns(sheetColumns(sheet.rows), sheet.rows);
    if (!guess.zipCol && !guess.countyCol && !guess.fipsCol) return;
    if (sheet.rows.length > bestRows) {
      best = index;
      bestRows = sheet.rows.length;
    }
  });
  return best;
}

function densityDraft(sheets: TableSheet[], file: File, sheetIndex: number): Draft {
  const sheet = sheets[sheetIndex] ?? sheets[0];
  const rows = sheet?.rows ?? [];
  const guess = guessColumns(sheetColumns(rows), rows);
  const customer = sheetColumns(rows).some((column) => /customer/i.test(column));
  return {
    sheets,
    sheetIndex,
    name: customer ? "Customer density" : file.name.replace(/\.[^.]+$/, "") || "Layer",
    fileName: file.name,
    mode: "counties" satisfies DrawMode,
    fipsCol: guess.fipsCol,
    countyCol: guess.countyCol,
    stateCol: guess.stateCol,
    zipCol: guess.zipCol,
    categoryCol: "",
    leaderCol: "",
    valueCol: "",
    agg: "count",
    latCol: guess.latCol,
    lonCol: guess.lonCol,
    labelCol: guess.labelCol,
    pinValueCol: "",
    ramp: "tide",
    pinRamp: "ink",
    classMode: "quantile",
    classes: 7,
  };
}

function mostlyNumeric(rows: Record<string, string>[], column: string): boolean {
  const sample = rows.slice(0, 24);
  if (sample.length === 0) return false;
  let numeric = 0;
  for (const row of sample) {
    const text = String(row[column] ?? "").replace(/[$,%\s,]/g, "");
    if (text && Number.isFinite(Number(text))) numeric += 1;
  }
  return numeric / sample.length >= 0.65;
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
