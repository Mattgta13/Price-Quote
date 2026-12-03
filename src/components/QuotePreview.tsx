// On-screen and printable copy of the quote in the "framed form" layout (design concept 6E).
// Print / Save as PDF prints exactly this page.
import { Fragment, useCallback, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import logoUrl from '../assets/ade-logo.jpeg';
import { isoToUs } from '../engine/cells';
import { LINE_ROWS, lineTotal, usedLines, type QuoteDoc } from '../engine/quote';
import { money, qty } from '../format';
import { footerPhone, salesPhone } from '../engine/sales';

const PAGE_W = 816; // 8.5in at 96dpi

/** Customer box lines; the suite gets its own line only when it's filled in. */
export const customerLines = (c: QuoteDoc['customer']) =>
  [c.name, c.company, c.street, ...(c.suite.trim() ? [c.suite.trim()] : []), c.cityStZip, c.phone, c.email];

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

/** Adjustable widths in the top half of the sheet, in page px. */
export interface HeadLayout {
  /** Customer and Terms column widths; Shipping details takes the rest. null = equal thirds. */
  sections: [number, number] | null;
  /** Width of the PRICE QUOTE block */
  titleW: number;
  /** Label column (Date, Expiration, ...) inside the PRICE QUOTE block */
  infoLabelW: number;
}
const DEFAULT_HEAD: HeadLayout = { sections: null, titleW: 290, infoLabelW: 110 };
const HEAD_KEY = 'price-quote.headLayout';
const MIN_SECTION = 120;

function loadHead(): HeadLayout {
  try {
    const h = JSON.parse(localStorage.getItem(HEAD_KEY) ?? 'null');
    if (h && typeof h.titleW === 'number' && typeof h.infoLabelW === 'number') {
      const ok = h.sections === null || (Array.isArray(h.sections) && h.sections.length === 2);
      if (ok) return h;
    }
  } catch {
    /* fall through to defaults */
  }
  return DEFAULT_HEAD;
}

/** Header / section widths shared by every sheet, remembered in this browser. */
export function useHeadLayout(): [HeadLayout, (h: HeadLayout, save?: boolean) => void] {
  const [head, setHead] = useState<HeadLayout>(loadHead);
  const set = useCallback((h: HeadLayout, save = false) => {
    setHead(h);
    if (save) {
      try {
        localStorage.setItem(HEAD_KEY, JSON.stringify(h));
      } catch {
        /* storage unavailable: layout just won't be remembered */
      }
    }
  }, []);
  return [head, set];
}

interface Props {
  doc: QuoteDoc;
  widths: Widths;
  onWidths: (w: Widths, save?: boolean) => void;
  head: HeadLayout;
  onHead: (h: HeadLayout, save?: boolean) => void;
  /** Highlighter marks for this sheet, by piece key */
  highlights?: Record<string, string>;
  /** Set while the highlighter is on: clicking a piece of the sheet calls this with its key */
  onHighlight?: (key: string) => void;
}

export function QuotePreview({ doc, widths, onWidths, head, onHead, highlights = {}, onHighlight }: Props) {
  const outer = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState(1056);
  const [dragging, setDragging] = useState<string | null>(null);
  const table = useRef<HTMLTableElement>(null);
  const sections = useRef<HTMLDivElement>(null);
  /** Where each line-item column ends (page px from the table's left), for the full-height handles */
  const [edges, setEdges] = useState<number[]>([]);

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

  // Measure the column borders after every layout change (widths, text, zoom)
  useLayoutEffect(() => {
    const t = table.current;
    if (!t) return;
    const measure = () => {
      const ths = [...t.querySelectorAll<HTMLElement>('thead th')];
      const next = ths.slice(0, -1).map((th) => th.offsetLeft + th.offsetWidth);
      setEdges((prev) => (prev.length === next.length && prev.every((v, i) => v === next[i]) ? prev : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(t);
    return () => ro.disconnect();
  });

  /**
   * Shared pointer handling for every drag handle: dx (in page px, clamped to [lo, hi]) goes to
   * `apply` while dragging, then `done` runs once to save.
   */
  const beginDrag = (
    id: string,
    e: PointerEvent<HTMLDivElement>,
    lo: number,
    hi: number,
    apply: (dx: number) => void,
    done: () => void,
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const grip = e.currentTarget;
    // Capture keeps the drag going off the handle, but some Windows pens/mice refuse it;
    // the window listeners below carry the drag either way.
    try {
      grip.setPointerCapture(e.pointerId);
    } catch {
      /* window listeners still follow the pointer */
    }
    const x0 = e.clientX;
    const pid = e.pointerId;
    setDragging(id);
    document.documentElement.classList.add('col-dragging');
    window.getSelection()?.removeAllRanges();
    const move = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== pid) return;
      ev.preventDefault();
      apply(Math.min(hi, Math.max(lo, (ev.clientX - x0) / scale)));
    };
    const up = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== pid) return;
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
      document.documentElement.classList.remove('col-dragging');
      setDragging(null);
      done();
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
  };

  /**
   * Line items: drag the border between column i and i+1. Like a spreadsheet, only one column
   * changes size: left of Description it's the column on the border's left, right of Description
   * the one on its right. Description gives or takes the difference.
   */
  const dragLine = (i: number) => (e: PointerEvent<HTMLDivElement>) => {
    const start = [...widths];
    const descIdx = start.indexOf(null);
    const fixed = start.reduce<number>((a, w) => a + (w ?? 0), 0);
    const desc = (table.current?.offsetWidth ?? PAGE_W) - fixed;
    const col = i < descIdx ? i : i + 1;
    const sign = i < descIdx ? 1 : -1;
    const base = start[col] ?? 0;
    const lo = sign > 0 ? MIN_COL - base : -(desc - MIN_DESC);
    const hi = sign > 0 ? desc - MIN_DESC : base - MIN_COL;
    let latest = start;
    beginDrag(`li${i}`, e, lo, hi, (dx) => {
      latest = [...start];
      latest[col] = Math.round(base + sign * dx);
      onWidths(latest);
    }, () => onWidths(latest, true));
  };

  /** Customer | Terms | Shipping: the border moves, its two neighbours trade width. */
  const dragSection = (i: 0 | 1) => (e: PointerEvent<HTMLDivElement>) => {
    const cols = [...(sections.current?.children ?? [])].map((el) => (el as HTMLElement).offsetWidth);
    const total = cols.reduce((a, w) => a + w, 0);
    const start: [number, number] = head.sections ?? [cols[0], cols[1]];
    const third = total - start[0] - start[1];
    const left = start[i];
    const right = i === 0 ? start[1] : third;
    let latest = head;
    beginDrag(`sec${i}`, e, MIN_SECTION - left, right - MIN_SECTION, (dx) => {
      const next: [number, number] = [...start];
      next[i] = Math.round(left + dx);
      if (i === 0) next[1] = Math.round(start[1] - dx);
      latest = { ...head, sections: next };
      onHead(latest);
    }, () => onHead(latest, true));
  };

  /** Left edge of the PRICE QUOTE block: dragging left widens it. */
  const dragTitle = (e: PointerEvent<HTMLDivElement>) => {
    const base = head.titleW;
    const minW = Math.max(200, head.infoLabelW + 60);
    let latest = head;
    beginDrag('title', e, base - 520, base - minW, (dx) => {
      latest = { ...head, titleW: Math.round(base - dx) };
      onHead(latest);
    }, () => onHead(latest, true));
  };

  /** Divider between the labels and values in the PRICE QUOTE block. */
  const dragInfo = (e: PointerEvent<HTMLDivElement>) => {
    const base = head.infoLabelW;
    let latest = head;
    beginDrag('info', e, 60 - base, head.titleW - 60 - base, (dx) => {
      latest = { ...head, infoLabelW: Math.round(base + dx) };
      onHead(latest);
    }, () => onHead(latest, true));
  };

  const gripW = Math.max(12, Math.round(12 / scale));
  /** A drag handle; by default it sits on its parent's right edge. */
  const handle = (
    id: string,
    onDown: (e: PointerEvent<HTMLDivElement>) => void,
    onReset: () => void,
    title: string,
    at?: number,
  ) => (
    <div
      className={`qp-grip ${dragging === id ? 'active' : ''}`}
      style={at === undefined ? { width: gripW, right: -gripW / 2 } : { width: gripW, left: at - gripW / 2, right: 'auto' }}
      title={title}
      onPointerDown={onDown}
      onMouseDown={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={onReset}
    />
  );
  /** A line-item column border: the full height of the items section, header to comments */
  const grip = (i: number, x: number) =>
    handle(`li${i}`, dragLine(i), () => onWidths(DEFAULT_WIDTHS, true), 'Drag to resize · double-click to reset all columns', x);
  const resetSections = () => onHead({ ...head, sections: null }, true);
  const resetTitle = () => onHead({ ...head, titleW: DEFAULT_HEAD.titleW, infoLabelW: DEFAULT_HEAD.infoLabelW }, true);

  /**
   * A highlightable piece of the sheet: one line-item cell, one PRICE QUOTE label or value, or one
   * row of the Customer / Terms / Shipping boxes, each bounded by the column rules around it.
   */
  const hl = (key: string) => ({
    'data-hl': key,
    style: highlights[key] ? { background: highlights[key] } : undefined,
  });
  const clickHighlight = (e: MouseEvent) => {
    if (!onHighlight) return;
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-hl]');
    if (el?.dataset.hl) onHighlight(el.dataset.hl);
  };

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
    ['Release Quantity', t.releaseQty],
    ['Overages', t.overages],
    ['Lead time', t.leadTime],
    ['Payment', t.payment],
    ['Currency', t.currency],
  ];
  const shipping: [string, string][] = [
    ['Shipping unit', s.unit],
    ['Quantity / Case', s.qtyCase],
    ['Quantity / Pallet', s.qtyPallet],
    ['Pallet weight', s.palletWeight],
    ['Pallet dims', s.palletDims],
    ['Double stack', s.doubleStack],
    ['Freight', s.freight],
  ];
  const kv = (id: string, rows: [string, string][]) => (
    <div className="qp-kv">
      {rows.map(([k, v]) => (
        <div key={k} {...hl(`${id}:${k}`)}>
          <span className="k">{k}:</span>
          <span>{v || '—'}</span>
        </div>
      ))}
    </div>
  );

  return (
    <div className="preview-outer" ref={outer} style={{ height: height * scale + 32 }}>
      <div className="preview-scale" style={{ transform: `scale(${scale})` }}>
        <div className={`page ${onHighlight ? 'highlighting' : ''}`} ref={page} onClick={clickHighlight} onDragStart={(e) => e.preventDefault()}>
          <div className="qp-frame">
            <div className="qp-head">
              <div className="qp-brand">
                <img src={logoUrl} draggable={false}alt="ADE, Inc. — Packaging For What's Fragile in Your World" />
                <div>
                  1430 E. 130th Street · Chicago, IL 60633-2399
                  <br />
                  Phone 773-646-3400 · Fax 773-646-3919
                </div>
              </div>
              <div className="qp-titleblock" style={{ width: head.titleW }}>
                {handle('title', dragTitle, resetTitle, 'Drag to resize the PRICE QUOTE block · double-click to reset', 0)}
                <div className="qp-title">PRICE QUOTE</div>
                <div className="qp-info">
                  {handle('info', dragInfo, resetTitle, 'Drag to resize · double-click to reset', head.infoLabelW)}
                  {info.map(([k, v]) => (
                    <div key={k} style={{ gridTemplateColumns: `${head.infoLabelW}px 1fr` }}>
                      <span className="k" {...hl(`info:${k}:k`)}>{k}</span>
                      <span className="v" {...hl(`info:${k}:v`)}>{v}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div
              className="qp-sec qp-cols"
              ref={sections}
              style={head.sections ? { gridTemplateColumns: `${head.sections[0]}px ${head.sections[1]}px minmax(0, 1fr)` } : undefined}
            >
              <div>
                {handle('sec0', dragSection(0), resetSections, 'Drag to resize · double-click to reset')}
                <div className="qp-tab">Customer</div>
                <div className="qp-cell">
                  {customerLines(c).map((v, i) => (
                    <div key={i} {...hl(`cust:${i}`)}>{v || ' '}</div>
                  ))}
                </div>
              </div>
              <div>
                {handle('sec1', dragSection(1), resetSections, 'Drag to resize · double-click to reset')}
                <div className="qp-tab">Terms</div>
                <div className="qp-cell">{kv('terms', terms)}</div>
              </div>
              <div>
                <div className="qp-tab">Shipping details</div>
                <div className="qp-cell">{kv('ship', shipping)}</div>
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
                    <th>Part number</th>
                    <th className="n">Unit</th>
                    <th>Description</th>
                    <th className="r n">Qty</th>
                    <th className="r n">Price</th>
                    <th className="n">Terms</th>
                    <th className="r">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, i) => (
                    <tr key={i} className={`row ${i >= LINE_ROWS ? 'overflow' : ''}`}>
                      <td className={l.part && !l.unit ? 'part sub' : 'part'} {...hl(`li:${i}:0`)}>{l.part}</td>
                      <td className="n" {...hl(`li:${i}:1`)}>{l.unit}</td>
                      <td className={i > 0 && l.part ? 'desc first' : 'desc'} {...hl(`li:${i}:2`)}>{l.desc}</td>
                      <td className="r n" {...hl(`li:${i}:3`)}>{qty(l.qty)}</td>
                      <td className="r n" {...hl(`li:${i}:4`)}>{money(l.price)}</td>
                      <td className="n" {...hl(`li:${i}:5`)}>{l.terms}</td>
                      <td className="r tot" {...hl(`li:${i}:6`)}>{money(lineTotal(l))}</td>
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
              {edges.map((x, i) => (
                <Fragment key={i}>{grip(i, x)}</Fragment>
              ))}
            </div>

            <div className="qp-sec qp-bottom">
              <div className="qp-comments">
                <div className="qp-lab">Terms of sale and other comments</div>
                <div className="body">
                  {doc.comments.split('\n').map((line, i) => (
                    <div key={i} {...hl(`cmt:${i}`)}>{line || '\u00a0'}</div>
                  ))}
                </div>
              </div>
              <div className="qp-thanks">
                <div className="big">Thank you for the opportunity to quote!</div>
                <div className="small">
                  Questions? Contact {doc.sales.name || 'ADE, Inc.'}
                  <br />
                  {salesPhone(doc.sales)}
                </div>
              </div>
            </div>

            <div className="qp-foot">
              ADE, Inc. · 1430 E. 130th Street · Chicago, IL 60633-2399 · Tel {footerPhone(doc.sales)} ·{' '}
              {doc.sales.email && `${doc.sales.email} · `}www.ade-usa.com
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
