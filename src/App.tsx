import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import templateUrl from './assets/quote-template.xlsx?url';
import sampleUrl from '../test/fixtures/cqr-sample.xlsx?url';
import { ColumnResizer, useFormWidth } from './components/ColumnResizer';
import { DropZone } from './components/DropZone';
import { OptionCards } from './components/OptionCards';
import { DetailsForm } from './components/DetailsForm';
import { QuotePreview } from './components/QuotePreview';
import { readWorkbook } from './engine/xlsxRead';
import { findCqrSheet, hasPrices, parseCqr, type CqrData } from './engine/cqr';
import { fillTemplate } from './engine/fill';
import { todayIso, addDays } from './engine/cells';
import {
  EXPIRATION_DAYS,
  LINE_ROWS,
  TOOLING_COMMENT,
  buildLines,
  buildQuote,
  defaultChoice,
  quoteFileName,
  usedLines,
  type OptionChoice,
  type QuoteDoc,
} from './engine/quote';
import { saveCustomerId, savedCustomerId } from './format';

function blankDoc(): QuoteDoc {
  const date = todayIso();
  return {
    date,
    expiration: addDays(date, EXPIRATION_DAYS),
    cqrNumber: '',
    customerId: '',
    customer: { name: '', company: '', street: '', cityStZip: '', phone: '', email: '' },
    terms: { orderType: '', blanketLength: '', releaseQty: '', overages: '', leadTime: '', payment: 'TBD' },
    shipping: { unit: '', qtyCase: '', qtyPallet: '', palletWeight: '', freight: 'Not Included', currency: 'USD' },
    lines: [],
    comments: TOOLING_COMMENT,
  };
}

export function App() {
  const [fileName, setFileName] = useState<string | null>(null);
  const [cqr, setCqr] = useState<CqrData | null>(null);
  const [choices, setChoices] = useState<OptionChoice[]>([]);
  const [doc, setDoc] = useState<QuoteDoc>(blankDoc);
  const [linesEdited, setLinesEdited] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Only matters on narrow screens, where edit and preview take turns. */
  const [view, setView] = useState<'edit' | 'preview'>('edit');
  const [formWidth, setFormWidth, resetFormWidth] = useFormWidth();

  const load = useCallback(async (name: string, data: ArrayBuffer) => {
    setError(null);
    try {
      const parsed = parseCqr(findCqrSheet(await readWorkbook(data)));
      // Pre-select options that already have prices
      const initial = parsed.options.map((o) => ({ ...defaultChoice(o, parsed.palletized), include: hasPrices(o) }));
      setCqr(parsed);
      setChoices(initial);
      setDoc(buildQuote(parsed, initial, savedCustomerId(parsed.customer.company)));
      setLinesEdited(false);
      setFileName(name);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  const onFile = async (f: File) => load(f.name, await f.arrayBuffer());
  const onSample = async () => load('Sample CQR (A350).xlsx', await (await fetch(sampleUrl)).arrayBuffer());

  // Let the whole window accept a dropped file
  useEffect(() => {
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => {
      e.preventDefault();
      const f = e.dataTransfer?.files[0];
      if (f) void onFile(f);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  });

  const changeChoice = (index: number, patch: Partial<OptionChoice>) => {
    if (!cqr) return;
    if (linesEdited && !confirm('Changing options rebuilds the line items and replaces your edits to them. Continue?')) return;
    const next = choices.map((c) => (c.index === index ? { ...c, ...patch } : c));
    setChoices(next);
    setDoc((d) => ({ ...d, lines: buildLines(cqr, next) }));
    setLinesEdited(false);
  };

  const rebuildLines = () => {
    if (!cqr) return;
    if (linesEdited && !confirm('Replace your line item edits with fresh lines from the options?')) return;
    setDoc((d) => ({ ...d, lines: buildLines(cqr, choices) }));
    setLinesEdited(false);
  };

  const changeDoc = (next: QuoteDoc) => {
    if (next.customerId !== doc.customerId) saveCustomerId(next.customer.company, next.customerId);
    setDoc(next);
  };

  const used = usedLines(doc.lines).length;
  const tooLong = used > LINE_ROWS;

  const downloadExcel = async () => {
    setBusy(true);
    setError(null);
    try {
      const template = await (await fetch(templateUrl)).arrayBuffer();
      const bytes = await fillTemplate(template, doc);
      const blob = new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = quoteFileName(doc, 'xlsx');
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const print = () => {
    const title = document.title;
    document.title = quoteFileName(doc, 'pdf').replace(/\.pdf$/, '');
    window.print();
    document.title = title;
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
            <DropZone fileName={fileName} onFile={onFile} onSample={onSample} />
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
              <p className="hint">Tick the CQR option columns to put on the quote and pick the pricing for each.</p>
              <OptionCards cqr={cqr} choices={choices} onChange={changeChoice} />
            </div>
          )}

          {cqr && (
            <div className="step">
              <h2>
                <span className="n">3</span> Quote details
              </h2>
              <DetailsForm
                doc={doc}
                onChange={changeDoc}
                onLinesEdited={() => setLinesEdited(true)}
                onRebuildLines={rebuildLines}
                customerSource={cqr.customerSource}
              />
            </div>
          )}
        </section>

        <ColumnResizer width={formWidth} onWidth={setFormWidth} onReset={resetFormWidth} />

        <section className="right">
          <div className="toolbar">
            <button type="button" className="primary" disabled={!cqr || tooLong || busy} onClick={downloadExcel}>
              {busy ? 'Building…' : 'Download Excel'}
            </button>
            <button type="button" disabled={!cqr} onClick={print}>
              Print / Save as PDF
            </button>
            {tooLong && (
              <span className="over">
                {used} line rows: the template holds {LINE_ROWS}. Remove rows or untick an option.
              </span>
            )}
            {cqr && !tooLong && <span className="file-out">{quoteFileName(doc, 'xlsx')}</span>}
          </div>
          <QuotePreview doc={doc} />
        </section>
      </main>
    </div>
  );
}
