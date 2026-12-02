// On-screen and printable copy of the quote in the "framed form" layout (design concept 6E).
// Print / Save as PDF prints exactly this page.
import { useLayoutEffect, useRef, useState } from 'react';
import logoUrl from '../assets/ade-logo.jpeg';
import { isoToUs } from '../engine/cells';
import { LINE_ROWS, lineTotal, usedLines, type QuoteDoc } from '../engine/quote';
import { money, qty } from '../format';

const PAGE_W = 816; // 8.5in at 96dpi

export function QuotePreview({ doc }: { doc: QuoteDoc }) {
  const outer = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState(1056);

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
              <table className="qp-li">
                <colgroup>
                  <col style={{ width: 100 }} />
                  <col style={{ width: 40 }} />
                  <col />
                  <col style={{ width: 48 }} />
                  <col style={{ width: 70 }} />
                  <col style={{ width: 50 }} />
                  <col style={{ width: 90 }} />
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
