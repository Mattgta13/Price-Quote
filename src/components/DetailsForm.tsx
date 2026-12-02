import type { ReactNode } from 'react';
import { LINE_ROWS, emptyLine, usedLines, type QuoteDoc, type QuoteLine } from '../engine/quote';
import { parseNum } from '../format';

interface Props {
  doc: QuoteDoc;
  onChange: (doc: QuoteDoc) => void;
  onLinesEdited: () => void;
  onRebuildLines: () => void;
  /** "Distributor" or "User": which side of the CQR filled the customer box */
  customerSource?: string;
}

function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={`field ${wide ? 'wide' : ''}`}>
      <span>{label}</span>
      {children}
    </label>
  );
}

export function DetailsForm({ doc, onChange, onLinesEdited, onRebuildLines, customerSource }: Props) {
  const text = <S extends 'customer' | 'terms' | 'shipping'>(section: S, key: keyof QuoteDoc[S], label: string) => (
    <Field label={label}>
      <input
        value={doc[section][key] as string}
        onChange={(e) => onChange({ ...doc, [section]: { ...doc[section], [key]: e.target.value } })}
      />
    </Field>
  );

  const setLine = (i: number, patch: Partial<QuoteLine>) => {
    const lines = doc.lines.map((l, j) => (j === i ? { ...l, ...patch } : l));
    onChange({ ...doc, lines });
    onLinesEdited();
  };
  const insertLine = (i: number) => {
    const lines = [...doc.lines];
    lines.splice(i, 0, emptyLine());
    onChange({ ...doc, lines });
    onLinesEdited();
  };
  const removeLine = (i: number) => {
    onChange({ ...doc, lines: doc.lines.filter((_, j) => j !== i) });
    onLinesEdited();
  };
  const used = usedLines(doc.lines).length;

  return (
    <div className="details">
      <section className="box">
      <h3>Quote</h3>
      <div className="grid">
        <Field label="Date">
          <input type="date" value={doc.date} onChange={(e) => onChange({ ...doc, date: e.target.value })} />
        </Field>
        <Field label="Expiration date">
          <input type="date" value={doc.expiration} onChange={(e) => onChange({ ...doc, expiration: e.target.value })} />
        </Field>
        <Field label="ADE CQR #">
          <input value={doc.cqrNumber} onChange={(e) => onChange({ ...doc, cqrNumber: e.target.value })} />
        </Field>
        <Field label="Customer ID">
          <input
            value={doc.customerId}
            placeholder="e.g. Portland Pkg"
            onChange={(e) => onChange({ ...doc, customerId: e.target.value })}
          />
        </Field>
      </div>
      </section>

      <section className="box">
      <h3>
        Customer
        {customerSource && <span className="count">from the {customerSource.toLowerCase()} on the CQR</span>}
      </h3>
      <div className="grid">
        {text('customer', 'name', 'Contact name')}
        {text('customer', 'company', 'Company')}
        {text('customer', 'street', 'Street address')}
        {text('customer', 'cityStZip', 'City, ST ZIP')}
        {text('customer', 'phone', 'Phone')}
        {text('customer', 'email', 'Email')}
      </div>
      </section>

      <section className="box">
      <h3>Terms</h3>
      <div className="grid">
        {text('terms', 'orderType', 'Type of order')}
        {text('terms', 'blanketLength', 'Blanket length')}
        {text('terms', 'releaseQty', 'Release quantities')}
        {text('terms', 'overages', 'Overages/underages')}
        {text('terms', 'leadTime', 'Initial lead time')}
        {text('terms', 'payment', 'Payment terms')}
      </div>
      </section>

      <section className="box">
      <h3>Shipping details</h3>
      <div className="grid">
        {text('shipping', 'unit', 'Shipping unit')}
        {text('shipping', 'qtyCase', 'Quantity/case')}
        {text('shipping', 'qtyPallet', 'Quantity/pallet')}
        {text('shipping', 'palletWeight', 'Pallet weight')}
        {text('shipping', 'freight', 'Freight charge')}
        {text('shipping', 'currency', 'Currency')}
      </div>
      </section>

      <section className="box">
      <div className="lines-head">
        <h3>
          Line items <span className={used > LINE_ROWS ? 'over' : 'count'}>{used} of {LINE_ROWS} rows</span>
        </h3>
        <button type="button" className="link" onClick={onRebuildLines}>
          Rebuild from options
        </button>
      </div>
      <div className="lines-wrap">
        <table className="lines">
          <thead>
            <tr>
              <th>Part #</th>
              <th>Unit</th>
              <th>Description</th>
              <th>Qty</th>
              <th>Unit price</th>
              <th>Terms</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {doc.lines.map((l, i) => (
              <tr key={i} className={i >= LINE_ROWS ? 'overflow' : ''}>
                <td>
                  <input value={l.part} onChange={(e) => setLine(i, { part: e.target.value })} />
                </td>
                <td>
                  <input value={l.unit} onChange={(e) => setLine(i, { unit: e.target.value })} />
                </td>
                <td>
                  <input value={l.desc} onChange={(e) => setLine(i, { desc: e.target.value })} />
                </td>
                <td>
                  <NumInput value={l.qty} onChange={(n) => setLine(i, { qty: n })} />
                </td>
                <td>
                  <NumInput value={l.price} onChange={(n) => setLine(i, { price: n })} />
                </td>
                <td>
                  <input value={l.terms} onChange={(e) => setLine(i, { terms: e.target.value })} />
                </td>
                <td className="row-btns">
                  <button type="button" title="Insert a row above" onClick={() => insertLine(i)}>
                    +
                  </button>
                  <button type="button" title="Delete this row" onClick={() => removeLine(i)}>
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="link" onClick={() => insertLine(doc.lines.length)}>
        + Add row
      </button>
      </section>

      <section className="box">
      <h3>Terms of sale and other comments</h3>
      <textarea
        className="comments"
        rows={4}
        value={doc.comments}
        onChange={(e) => onChange({ ...doc, comments: e.target.value })}
      />
      </section>
    </div>
  );
}

/** Number box that keeps what you type (e.g. "3." mid-entry) until it parses. */
function NumInput({ value, onChange }: { value: number | null; onChange: (n: number | null) => void }) {
  return (
    <input
      inputMode="decimal"
      className="num"
      defaultValue={value ?? ''}
      key={value ?? 'empty'}
      onBlur={(e) => {
        const n = parseNum(e.target.value);
        if (n !== value) onChange(n);
      }}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}
