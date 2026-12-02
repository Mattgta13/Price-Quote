// On-screen and printable copy of the quote in the "framed form" layout (design concept 6E).
// Print / Save as PDF prints exactly this page.
import { useCallback, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import logoUrl from '../assets/ade-logo.jpeg';
import { isoToUs } from '../engine/cells';
import { LINE_ROWS, lineTotal, usedLines, type QuoteDoc } from '../engine/quote';
import { money, qty } from '../format';

const PAGE_W = 816; // 8.5in at 96dpi

// Line-item column widths in px, left to right. null = Description, which takes what's left.
export type Widths = (number | null)[];
const DEFAULT_WIDTHS: Widths = [100, 40, null, 48, 70, 50, 90];
const MIN_COL = 24;
const MIN_DESC = 120;
const WIDTHS_KEY = 'price-quote.lineColumnWidths';

function loadWidths(): Widths {
  try {
    const w = JSON.parse(localStorage.getItem(WIDTHS_KEY) ?? 'null');
    if (Array.isArray(w) && w.length === DEFAULT_WIDTHS.length && w[2] === null) return w;
  } catch {
    /* fall through to defaults */
  }
  return DEFAULT_WIDTHS;
}

function saveWidths(w: Widths) {
  try {
    localStorage.setItem(WIDTHS_KEY, JSON.stringify(w));
  } catch {
    /* storage unavailable: widths just won't be remembered */
  }
}

/** Line-item column widths shared by every sheet, remembered in this browser. */
export function useColumnWidths(): [Widths, (w: Widths, save?: boolean) => void] {
  const [widths, setWidths] = useState<Widths>(loadWidths);
  const set = useCallback((w: Widths, save = false) => {
    setWidths(w);
    if (save) saveWidths(w);
  }, []);
  return [widths, set];
}

interface Props {
  doc: QuoteDoc;
  widths: Widths;
  onWidths: (w: Widths, save?: boolean) => void;
}

export function QuotePreview({ doc, widths, onWidths }: Props) {
  const outer = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState(1056);
  const [dragging, setDragging] = useState<number | null>(null);
  const table = useRef<HTMLTableElement>(null);

  useLayoutEffect(() => {
    const el = outer.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth > 0) setScale(Math.min(1.25, (el.clientWidth - 32) / PAGE_W));
      setHeight(page.current?.offsetHeight ?? 1056);
    });
    ro.observe(el);
    if (page.current) ro.observe(page.current);
    return () => ro.disconnect();
  }, []);

  /**
   * Drag the border between column i and i+1. Like a spreadsheet, only one column changes size:
   * left of Description it's the column on the border's left, right of Description the one on
   * its right. Description gives or takes the difference, so the table width never changes.
   */
  const startDrag = (i: number) => (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const grip = e.currentTarget;
    grip.setPointerCapture(e.pointerId);
    const start = [...widths];
    const descIdx = start.indexOf(null);
    const fixed = start.reduce<number>((a, w) => a + (w ?? 0), 0);
    const desc = (table.current?.offsetWidth ?? PAGE_W) - fixed;
    const x0 = e.clientX;
    const col = i < descIdx ? i : i + 1;
    const sign = i < descIdx ? 1 : -1;
    const base = start[col] ?? 0;
    // Column grows by sign*dx and Description shrinks by the same
    const lo = sign > 0 ? MIN_COL - base : -(desc - MIN_DESC);
    const hi = sign > 0 ? desc - MIN_DESC : base - MIN_COL;
    let latest = start;
    setDragging(i);
    const move = (ev: globalThis.PointerEvent) => {
      const dx = Math.min(hi, Math.max(lo, (ev.clientX - x0) / scale));
      const next = [...start];
      next[col] = Math.round(base + sign * dx);
      latest = next;
      onWidths(next);
    };
    const up = () => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', up);
      setDragging(null);
      onWidths(latest, true);
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', up);
  };
  const resetWidths = () => onWidths(DEFAULT_WIDTHS, true);
  const gripW = Math.max(12, Math.round(12 / scale));
  const grip = (i: number) => (
    <div
      className={`qp-grip ${dragging === i ? 'active' : ''}`}
      style={{ width: gripW, right: -gripW / 2 }}
      title="Drag to resize · double-click to reset all columns"
      onPointerDown={startDrag(i)}
      onDoubleClick={resetWidths}
    />
  );

  const lines = usedLines(doc.lines);
  const c = doc.customer;
  const t = doc.terms;
  const s = doc.shipping;

  const info: [string, string][] = [
    ['Date', isoToUs(doc.date)],
    ['Expiration', isoToUs(doc.expiration)],
    ['ADE CQR #', doc.cqrNumber],
    ['Customer ID', doc.customerId],
  ];
  const terms: [string, string][] = [
    ['Type of order', t.orderType],
    ['Blanket length', t.blanketLength],
    ['Release qty', t.releaseQty],
    ['Overages', t.overages],
    ['Lead time', t.leadTime],
    ['Payment', t.payment],
  ];
  const shipping: [string, string][] = [
    ['Shipping unit', s.unit],
    ['Qty / case', s.qtyCase],
    ['Qty / pallet', s.qtyPallet],
    ['Pallet weight', s.palletWeight],
    ['Freight', s.freight],
    ['Currency', s.currency],
  ];
  const kv = (rows: [string, string][]) => (
    <div className="qp-kv">
      {rows.map(([k, v]) => (
        <div key={k}>
          <span className="k">{k}:</span>
          <span>{v || '—'}</span>
        </div>
      ))}
    </div>
  );

  return (
    <div className="preview-outer" ref={outer} style={{ height: height * scale + 32 }}>
      <div className="preview-scale" style={{ transform: `scale(${scale})` }}>
        <div className="page" ref={page}>
          <div className="qp-frame">
            <div className="qp-head">
              <div className="qp-brand">
                <img src={logoUrl} alt="ADE, Inc. — Packaging For What's Fragile in Your World" />
                <div>
                  1430 E. 130th Street · Chicago, IL 60633-2399
                  <br />
                  Phone 773-646-3400 · Fax 773-646-3919
                </div>
              </div>
              <div className="qp-titleblock">
                <div className="qp-title">PRICE QUOTE</div>
                <div className="qp-info">
                  {info.map(([k, v]) => (
                    <div key={k}>
                      <span className="k">{k}</span>
                      <span className="v">{v}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="qp-sec qp-cols">
              <div>
                <div className="qp-tab">Customer</div>
                <div className="qp-cell">
                  {[c.name, c.company, c.street, c.cityStZip, c.phone, c.email].map((v, i) => (
                    <div key={i}>{v || ' '}</div>
                  ))}
                </div>
              </div>
              <div>
                <div className="qp-tab">Terms</div>
                <div className="qp-cell">{kv(terms)}</div>
              </div>
              <div>
                <div className="qp-tab">Shipping details</div>
                <div className="qp-cell">{kv(shipping)}</div>
              </div>
            </div>

            <div className="qp-sec qp-items" style={{ minHeight: 40 + lines.length * 19 }}>
              <table className="qp-li" ref={table}>
                <colgroup>
                  {widths.map((w, i) => (
                    <col key={i} style={w === null ? undefined : { width: w }} />
                  ))}
                </colgroup>
                <thead>
                  <tr>
                    <th>Part number{grip(0)}</th>
                    <th className="n">Unit{grip(1)}</th>
                    <th>Description{grip(2)}</th>
                    <th className="r n">Qty{grip(3)}</th>
                    <th className="r n">Price{grip(4)}</th>
                    <th className="n">Terms{grip(5)}</th>
                    <th className="r">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, i) => (
                    <tr key={i} className={`row ${i >= LINE_ROWS ? 'overflow' : ''}`}>
                      <td className="part">{l.part}</td>
                      <td className="n">{l.unit}</td>
                      <td className={i > 0 && l.part ? 'desc first' : 'desc'}>{l.desc}</td>
                      <td className="r n">{qty(l.qty)}</td>
                      <td className="r n">{money(l.price)}</td>
                      <td className="n">{l.terms}</td>
                      <td className="r tot">{money(lineTotal(l))}</td>
                    </tr>
                  ))}
                  <tr className="fill">
                    <td />
                    <td />
                    <td />
                    <td />
                    <td />
                    <td />
                    <td className="tot" />
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="qp-sec qp-bottom">
              <div className="qp-comments">
                <div className="qp-lab">Terms of sale and other comments</div>
                <div className="body">{doc.comments}</div>
              </div>
              <div className="qp-thanks">
                <div className="big">Thank you for the opportunity to quote!</div>
                <div className="small">
                  Questions? Contact Matt LeRoy
                  <br />
                  773-646-3400 Ext. 245
                </div>
              </div>
            </div>

            <div className="qp-foot">
              ADE, Inc. · 1430 E. 130th Street · Chicago, IL 60633-2399 · Tel 1-773-646-3400 · mleroy@ade-usa.com ·
              www.ade-usa.com
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
