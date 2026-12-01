// On-screen and printable copy of the quote, laid out like the Excel template
// (same 11 columns A-K and row structure), so Print / Save as PDF matches it.
import { useLayoutEffect, useRef, useState } from 'react';
import logoUrl from '../assets/ade-logo.jpeg';
import { isoToUs } from '../engine/cells';
import { LINE_ROWS, emptyLine, lineTotal, usedLines, type QuoteDoc } from '../engine/quote';
import { money, qty } from '../format';

// Template column widths (Excel character units), A..K
const COLS = [16.3, 6.9, 12.7, 8.9, 10.3, 11.0, 1.1, 11.9, 9.9, 8.7, 16.4];
const TOTAL = COLS.reduce((a, b) => a + b, 0);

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
  const rows = [...lines];
  while (rows.length < LINE_ROWS) rows.push(emptyLine());
  const c = doc.customer;
  const t = doc.terms;
  const s = doc.shipping;

  const boxRows: [string, string, string, string, string][] = [
    [c.name, 'Type of Order:', t.orderType, 'Shipping Unit:', s.unit],
    [c.company, 'Blanket Length:', t.blanketLength, 'Quantity/Case:', s.qtyCase],
    [c.street, 'Release Quantities:', t.releaseQty, 'Quantity/Pallet:', s.qtyPallet],
    [c.cityStZip, 'Overages/Underage’s:', t.overages, 'Freight Charge:', s.freight],
    [c.phone, 'Initial Lead Time:', t.leadTime, 'Currency:', s.currency],
    [c.email, 'Payment Terms:', t.payment, '', ''],
  ];
  const headRows: [string, string, string][] = [
    ['1430 E. 130th Street', 'Expiration Date', isoToUs(doc.expiration)],
    ['Chicago, IL 60633-2399', 'ADE CQR #', doc.cqrNumber],
    ['Phone: 773-646-3400', 'Customer ID', doc.customerId],
    ['Fax: 773-6463919', '', ''],
  ];

  return (
    <div className="preview-outer" ref={outer} style={{ height: height * scale + 32 }}>
      <div className="preview-scale" style={{ transform: `scale(${scale})` }}>
        <div className="page" ref={page}>
          <table className="q">
            <colgroup>
              {COLS.map((w, i) => (
                <col key={i} style={{ width: `${(w / TOTAL) * 100}%` }} />
              ))}
            </colgroup>
            <tbody>
              <tr className="r-title">
                <td colSpan={6} rowSpan={2} className="logo-cell">
                  <img src={logoUrl} alt="ADE, Inc. — Packaging For What's Fragile in Your World" />
                </td>
                <td colSpan={5} className="title">
                  PRICE QUOTE
                </td>
              </tr>
              <tr>
                <td />
                <td />
                <td colSpan={2} className="hlabel">
                  Date
                </td>
                <td className="hbox tint">{isoToUs(doc.date)}</td>
              </tr>
              {headRows.map(([a, label, v], i) => (
                <tr key={i}>
                  <td colSpan={8}>{a}</td>
                  <td colSpan={2} className="hlabel">
                    {label}
                  </td>
                  <td className={label ? `hbox ${i === 0 ? 'tint' : ''}` : ''}>{v}</td>
                </tr>
              ))}
              <tr className="gap">
                <td colSpan={11} />
              </tr>
              <tr>
                <td colSpan={3} className="bar">
                  CUSTOMER
                </td>
                <td colSpan={3} className="bar">
                  TERMS
                </td>
                <td colSpan={2} />
                <td colSpan={3} className="bar">
                  SHIPPING DETAILS
                </td>
              </tr>
              {boxRows.map(([cust, tl, tv, sl, sv], i) => (
                <tr key={i}>
                  <td colSpan={3} className="clip">
                    {cust}
                  </td>
                  <td colSpan={2} className="spill">{tl}</td>
                  <td className="ar">{tv}</td>
                  <td colSpan={2} />
                  <td colSpan={2}>{sl}</td>
                  <td>{sv}</td>
                </tr>
              ))}
              <tr className="gap">
                <td colSpan={11} />
              </tr>
              <tr className="thead">
                <td>PART NUMBER</td>
                <td>UNIT</td>
                <td colSpan={5} className="ac">
                  DESCRIPTION
                </td>
                <td className="ac">QTY</td>
                <td className="ac">UNIT PRICE</td>
                <td className="ac">TERMS</td>
                <td className="ac">TOTAL AMOUNT</td>
              </tr>
              {rows.map((l, i) => (
                <tr key={i} className={`li ${i === rows.length - 1 ? 'last' : ''} ${i >= LINE_ROWS ? 'overflow' : ''}`}>
                  <td>{l.part}</td>
                  <td className="ac">{l.unit}</td>
                  <td colSpan={5} className="clip">
                    {l.desc}
                  </td>
                  <td className="ar">{qty(l.qty)}</td>
                  <td className="ar">{money(l.price)}</td>
                  <td className="ac">{l.terms}</td>
                  <td className="ar total">{money(lineTotal(l))}</td>
                </tr>
              ))}
              <tr className="gap">
                <td colSpan={11} />
              </tr>
              <tr>
                <td colSpan={8} className="bar">
                  TERMS OF SALE AND OTHER COMMENTS
                </td>
                <td colSpan={3} />
              </tr>
              <tr>
                <td colSpan={8} className="comments-box">
                  {doc.comments}
                </td>
                <td colSpan={3} />
              </tr>
              <tr className="bar-row">
                <td colSpan={11} />
              </tr>
              <tr>
                <td colSpan={11} className="thanks">
                  Thank you for the opportunity to quote!
                </td>
              </tr>
              <tr>
                <td colSpan={11} className="contact">
                  Should you have any questions concerning this quote, please contact Matt LeRoy 773-646-3400 Ext. 245
                </td>
              </tr>
              <tr>
                <td colSpan={11} className="footer rule">
                  ADE,Inc. | 1430 E. 130th Street | Chicago, IL 60633-2399
                </td>
              </tr>
              <tr>
                <td colSpan={11} className="footer">
                  Tel: 1-773-646-3400&nbsp;&nbsp;&nbsp; Fax: 1-773-646-3919&nbsp;&nbsp;Email: mleroy@ade-usa.com&nbsp;&nbsp;Website:
                  www.ade-usa.com
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
