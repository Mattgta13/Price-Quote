import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import JSZip from 'jszip';
import templateUrl from './assets/quote-template.xlsx?url';
import { ColumnResizer, useFormWidth } from './components/ColumnResizer';
import { DropZone } from './components/DropZone';
import { OptionCards } from './components/OptionCards';
import { DetailsForm } from './components/DetailsForm';
import { LinesEditor } from './components/LinesEditor';
import { QuotePreview, useColumnWidths, useHeadLayout } from './components/QuotePreview';
import { Highlighter, HIGHLIGHT_DEFAULT } from './components/Highlighter';
import { readWorkbook, type Sheet } from './engine/xlsxRead';
import { looksLikeCqrText, sheetFromPaste } from './engine/pastedCells';
import { findCqrSheet, hasPrices, parseCqr, type CqrData } from './engine/cqr';
import { fillTemplate } from './engine/fill';
import { DEFAULT_SALES } from './engine/sales';
import { todayIso, addDays } from './engine/cells';
import {
  DEFAULT_PALLET_WEIGHT,
  EXPIRATION_DAYS,
  LINE_ROWS,
  TOOLING_COMMENT,
  buildLines,
  buildQuote,
  buildSheets,
  defaultChoice,
  shippingFor,
  quoteFileName,
  usedLines,
  type OptionChoice,
  type QuoteDoc,
  type QuoteLine,
  type QuoteSheet,
  type Shipping,
  sheetDoc,
  type PriceAdd,
} from './engine/quote';
import { saveCustomerId, savedCustomerId } from './format';

function blankDoc(): QuoteDoc {
  const date = todayIso();
  return {
    date,
    expiration: addDays(date, EXPIRATION_DAYS),
    cqrNumber: '',
    customerId: '',
    customer: { name: '', company: '', street: '', suite: '', cityStZip: '', phone: '', email: '' },
    terms: { orderType: '', blanketLength: '', releaseQty: '', overages: '', leadTime: '', payment: 'TBD', currency: 'USD' },
    shipping: { unit: '', qtyCase: '', qtyPallet: '', palletWeight: DEFAULT_PALLET_WEIGHT, doubleStack: '', palletDims: '', freight: 'Not Included' },
    lines: [],
    comments: TOOLING_COMMENT,
    sales: { ...DEFAULT_SALES },
  };
}

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function saveBlob(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function App() {
  const [fileName, setFileName] = useState<string | null>(null);
  const [cqr, setCqr] = useState<CqrData | null>(null);
  const [choices, setChoices] = useState<OptionChoice[]>([]);
  const [doc, setDoc] = useState<QuoteDoc>(blankDoc);
  /** One quote sheet per included option; everything else on the sheet comes from `doc`. */
  const [sheets, setSheets] = useState<QuoteSheet[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [highlighting, setHighlighting] = useState(false);
  const [hlColor, setHlColor] = useState(HIGHLIGHT_DEFAULT);
  /** Only matters on narrow screens, where edit and preview take turns. */
  const [view, setView] = useState<'edit' | 'preview'>('edit');
  const [formWidth, setFormWidth, resetFormWidth] = useFormWidth();
  const [colWidths, setColWidths] = useColumnWidths();
  const [headLayout, setHeadLayout] = useHeadLayout();

  /** A CQR from a workbook file's bytes, or from cells pasted out of Excel. */
  const load = useCallback(async (name: string, data: ArrayBuffer | Sheet) => {
    setError(null);
    try {
      const sheet = data instanceof ArrayBuffer ? findCqrSheet(await readWorkbook(data)) : findCqrSheet([data]);
      const parsed = parseCqr(sheet);
      // Pre-select options that already have prices
      const initial = parsed.options.map((o) => ({ ...defaultChoice(o, parsed.palletized), include: hasPrices(o) }));
      setCqr(parsed);
      setChoices(initial);
      setDoc(buildQuote(parsed, initial, savedCustomerId(parsed.customer.company)));
      setSheets(buildSheets(parsed, initial));
      setFileName(name);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  const onFile = async (f: File) => load(f.name, await f.arrayBuffer());

  /**
   * A CQR handed over by a drop or a paste: a workbook file, or cells copied out of Excel.
   * `inField` pastes into a text box are left alone. Returns true when it was handled.
   */
  const takeTransfer = (data: DataTransfer, how: 'drop' | 'paste', inField = false): boolean => {
    // Some apps fill `files`, others only `items`
    const files = [
      ...data.files,
      ...[...data.items].filter((i) => i.kind === 'file').map((i) => i.getAsFile()),
    ].filter((f): f is File => !!f);
    const sheetFile = files.find((f) => /\.(xlsx|xlsm)$/i.test(f.name) || /spreadsheetml|ms-excel/.test(f.type));
    if (sheetFile) {
      void onFile(sheetFile);
      return true;
    }
    if (files.length) {
      setError(`${files[0].name || 'That file'} isn't an Excel CQR (.xlsx).`);
      return true;
    }
    if (inField) return false;
    const text = data.getData('text/plain');
    if (looksLikeCqrText(text)) {
      void load(how === 'drop' ? 'Dropped from Excel' : 'Pasted from Excel', sheetFromPaste(text));
      return true;
    }
    if (how === 'drop') {
      // Outlook, Apple Mail and webmail often hand over a link or a "file to come" instead of the file
      setError(
        "Your email app didn't hand the file to the browser (Outlook only passes a link). In Outlook, click the attachment's ⌄ menu and choose Download, then click the box above: it opens your Downloads folder. Or drag the attachment to your desktop first and drop it from there.",
      );
      return true;
    }
    if (text.includes('\t')) {
      setError("That paste doesn't look like a CQR: copy the .xlsx file, or select all the CQR's cells in Excel and copy them.");
      return true;
    }
    return false;
  };

  // Paste a CQR anywhere on the page (not into a text box)
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      if (!e.clipboardData) return;
      const inField = !!(e.target as HTMLElement | null)?.closest('input, textarea, [contenteditable="true"]');
      if (takeTransfer(e.clipboardData, 'paste', inField)) e.preventDefault();
    };
    window.addEventListener('paste', paste);
    return () => window.removeEventListener('paste', paste);
  });

  // Let the whole window (the drop zone included) accept a dropped file
  // Drags that start on the page itself (selected text, a picture) are left to the browser.
  useEffect(() => {
    let fromPage = false;
    const start = () => (fromPage = true);
    const end = () => (fromPage = false);
    const over = (e: DragEvent) => {
      if (fromPage) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const drop = (e: DragEvent) => {
      if (fromPage) return;
      e.preventDefault();
      if (e.dataTransfer) takeTransfer(e.dataTransfer, 'drop');
    };
    window.addEventListener('dragstart', start);
    window.addEventListener('dragend', end);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragstart', start);
      window.removeEventListener('dragend', end);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  });

  const optionLabel = (option: number) => {
    const c = choices.find((x) => x.index === option);
    return [`Option ${option}`, c?.part].filter(Boolean).join(' · ');
  };
  /** Part number for file names, falling back to "Option N" */
  const sheetLabel = (option: number) => choices.find((x) => x.index === option)?.part || `Option ${option}`;

  /** Changing an option only rebuilds (or adds / removes) that option's sheet. */
  const changeChoice = (index: number, patch: Partial<OptionChoice>) => {
    if (!cqr) return;
    const next = choices.map((c) => (c.index === index ? { ...c, ...patch } : c));
    const choice = next.find((c) => c.index === index)!;
    const existing = sheets.find((s) => s.option === index);
    if (existing?.edited) {
      const msg = choice.include
        ? `This rebuilds the line items on the ${optionLabel(index)} sheet and replaces your edits to them. Continue?`
        : `This removes the ${optionLabel(index)} sheet and your edits to its line items. Continue?`;
      if (!confirm(msg)) return;
    }
    setChoices(next);
    setSheets((prev) => {
      const rest = prev.filter((s) => s.option !== index);
      if (!choice.include) return rest;
      // A rebuilt sheet keeps its shipping details; a new one starts from the CQR
      const shipping = existing?.shipping ?? shippingFor(cqr, cqr.options.find((o) => o.index === index));
      const sheet: QuoteSheet = {
        option: index,
        lines: buildLines(cqr, [choice]),
        shipping,
        edited: false,
        priceAdd: existing?.priceAdd,
      };
      return [...rest, sheet].sort((a, b) => a.option - b.option);
    });
  };

  const setSheetLines = (option: number, lines: QuoteLine[]) =>
    setSheets((prev) => prev.map((s) => (s.option === option ? { ...s, lines, edited: true } : s)));
  const setSheetShipping = (option: number, shipping: Shipping) =>
    setSheets((prev) => prev.map((s) => (s.option === option ? { ...s, shipping } : s)));
  const setSheetPriceAdd = (option: number, priceAdd: PriceAdd) =>
    setSheets((prev) => prev.map((s) => (s.option === option ? { ...s, priceAdd } : s)));

  /** Clicking a piece with the highlighter: paint it, or clear it if it already has this colour. */
  const toggleHighlight = (option: number, key: string) =>
    setSheets((prev) =>
      prev.map((s) => {
        if (s.option !== option) return s;
        const highlights = { ...s.highlights };
        if (highlights[key] === hlColor) delete highlights[key];
        else highlights[key] = hlColor;
        return { ...s, highlights };
      }),
    );
  const anyHighlights = sheets.some((s) => Object.keys(s.highlights ?? {}).length > 0);
  const clearHighlights = () => setSheets((prev) => prev.map((s) => ({ ...s, highlights: {} })));

  const rebuildSheet = (option: number) => {
    const choice = choices.find((c) => c.index === option);
    const sheet = sheets.find((s) => s.option === option);
    if (!cqr || !choice) return;
    if (sheet?.edited && !confirm('Replace your line item edits on this sheet with fresh lines from the option?')) return;
    setSheets((prev) =>
      prev.map((s) =>
        s.option === option
          ? {
              ...s,
              lines: buildLines(cqr, [choice]),
              edited: false,
              // Fresh line items: drop their marks, keep the rest of the sheet's
              highlights: Object.fromEntries(Object.entries(s.highlights ?? {}).filter(([k]) => !k.startsWith('li:'))),
            }
          : s,
      ),
    );
  };

  const changeDoc = (next: QuoteDoc) => {
    if (next.customerId !== doc.customerId) saveCustomerId(next.customer.company, next.customerId);
    setDoc(next);
  };

  const tooLong = (s: QuoteSheet) => usedLines(s.lines).length > LINE_ROWS;
  const anyTooLong = sheets.some(tooLong);

  /** The quote as one sheet shows it: its lines, terms, and comments for its die choice */
  const docFor = (sheet: QuoteSheet) =>
    sheetDoc(doc, sheet, cqr?.orderType, choices.find((c) => c.index === sheet.option)?.pricing === 'amortized');

  const excelBytes = async (sheet: QuoteSheet) => {
    const template = await (await fetch(templateUrl)).arrayBuffer();
    return fillTemplate(template, docFor(sheet));
  };

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await job();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const downloadOne = (sheet: QuoteSheet) =>
    run(async () =>
      saveBlob(new Blob([(await excelBytes(sheet)) as BlobPart], { type: XLSX_TYPE }), quoteFileName(doc, 'xlsx', sheetLabel(sheet.option))),
    );

  /** Every sheet's Excel file, zipped (or just the file when there's only one sheet). */
  const downloadAll = () => {
    if (sheets.length === 1) return downloadOne(sheets[0]);
    return run(async () => {
      const zip = new JSZip();
      for (const s of sheets) zip.file(quoteFileName(doc, 'xlsx', sheetLabel(s.option)), await excelBytes(s));
      saveBlob(await zip.generateAsync({ type: 'blob' }), quoteFileName(doc, 'zip'));
    });
  };

  /** Print one sheet (by option) or all of them as one multi-page document. */
  const print = (option?: number) => {
    const els = [...document.querySelectorAll<HTMLElement>('.sheet')];
    const wrap = document.querySelector('.sheets');
    if (option !== undefined) {
      els.forEach((el) => el.classList.toggle('print-skip', el.dataset.option !== String(option)));
      wrap?.classList.add('print-one');
    }
    const title = document.title;
    document.title = quoteFileName(doc, 'pdf', option !== undefined ? sheetLabel(option) : '').replace(/\.pdf$/, '');
    window.print();
    document.title = title;
    els.forEach((el) => el.classList.remove('print-skip'));
    wrap?.classList.remove('print-one');
  };

  return (
    <div className="app">
      <header className="topbar">
        <h1>Price Quote Builder</h1>
        <span className="sub">CQR form → ADE price quote</span>
        <div className="view-switch" role="tablist">
          {(['edit', 'preview'] as const).map((v) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)}>
              {v === 'edit' ? 'Edit' : 'Preview'}
            </button>
          ))}
        </div>
      </header>

      <main className="panes" data-view={view} style={{ '--form-w': `${formWidth}px` } as CSSProperties}>
        <section className="left">
          <div className="step">
            <h2>
              <span className="n">1</span> CQR spreadsheet
            </h2>
            <DropZone fileName={fileName} onFile={onFile} />
            {error && <div className="error">{error}</div>}
            {cqr?.warnings.map((w) => (
              <div key={w} className="warn">
                {w}
              </div>
            ))}
          </div>

          {cqr && (
            <div className="step">
              <h2>
                <span className="n">2</span> Options to quote
              </h2>
              <p className="hint">
                Tick the CQR option columns to quote. Each ticked option gets its own quote sheet, set up in its card.
              </p>
              <OptionCards
                cqr={cqr}
                choices={choices}
                onChange={changeChoice}
                sheetEditor={(option) => {
                  const s = sheets.find((x) => x.option === option);
                  return (
                    s && (
                      <LinesEditor
                        lines={s.lines}
                        onChange={(lines) => setSheetLines(s.option, lines)}
                        onRebuild={() => rebuildSheet(s.option)}
                        shipping={s.shipping}
                        onShipping={(sh) => setSheetShipping(s.option, sh)}
                        priceAdd={s.priceAdd}
                        onPriceAdd={(p) => setSheetPriceAdd(s.option, p)}
                      />
                    )
                  );
                }}
              />
            </div>
          )}

          {cqr && (
            <div className="step">
              <h2>
                <span className="n">3</span> Quote details
              </h2>
              <p className="hint">These details go on every sheet. Shipping and line items are in each option’s card above.</p>
              <DetailsForm doc={doc} onChange={changeDoc} customerSource={cqr.customerSource} />
            </div>
          )}
        </section>

        <ColumnResizer width={formWidth} onWidth={setFormWidth} onReset={resetFormWidth} />

        <section className="right">
          <div className="toolbar">
            <Highlighter
              active={highlighting}
              onActive={setHighlighting}
              color={hlColor}
              onColor={(c) => {
                setHlColor(c);
                setHighlighting(true);
              }}
              canClear={anyHighlights}
              onClear={clearHighlights}
              disabled={!sheets.length}
            />
            {anyTooLong && (
              <span className="over">A sheet has more than {LINE_ROWS} line rows: the Excel template holds {LINE_ROWS}.</span>
            )}
            {cqr && !sheets.length && <span className="file-out">Tick an option to make a quote sheet.</span>}
            <div className="toolbar-actions">
            <button type="button" className="primary" disabled={!sheets.length || anyTooLong || busy} onClick={downloadAll}>
              {busy ? 'Building…' : sheets.length > 1 ? `Download all Excel (${sheets.length}, .zip)` : 'Download Excel'}
            </button>
            <button type="button" disabled={!sheets.length} onClick={() => print()}>
              {sheets.length > 1 ? `Print / Save all as PDF (${sheets.length})` : 'Print / Save as PDF'}
            </button>
            </div>
          </div>

          <div className="sheets">
            {sheets.length ? (
              sheets.map((s) => (
                <div className="sheet" key={s.option} data-option={s.option}>
                  <div className="sheet-bar">
                    <span className="sheet-name">{optionLabel(s.option)}</span>
                    <span className="file-out">{quoteFileName(doc, 'xlsx', sheetLabel(s.option))}</span>
                    {tooLong(s) && (
                      <span className="over">
                        {usedLines(s.lines).length} rows: the template holds {LINE_ROWS}
                      </span>
                    )}
                    <span className="grow" />
                    <button type="button" onClick={() => print(s.option)}>
                      Print / PDF
                    </button>
                    <button type="button" disabled={tooLong(s) || busy} onClick={() => downloadOne(s)}>
                      Excel
                    </button>
                  </div>
                  <QuotePreview
                    doc={docFor(s)}
                    widths={colWidths}
                    onWidths={setColWidths}
                    head={headLayout}
                    onHead={setHeadLayout}
                    highlights={s.highlights}
                    onHighlight={highlighting ? (key) => toggleHighlight(s.option, key) : undefined}
                  />
                </div>
              ))
            ) : (
              <QuotePreview doc={{ ...doc, lines: [] }} widths={colWidths} onWidths={setColWidths} head={headLayout} onHead={setHeadLayout} />
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
