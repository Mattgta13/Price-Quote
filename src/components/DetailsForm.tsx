import type { ReactNode } from 'react';
import type { QuoteDoc } from '../engine/quote';

interface Props {
  doc: QuoteDoc;
  onChange: (doc: QuoteDoc) => void;
  /** The per-sheet editors (shipping details + line items), shown before Comments */
  children?: ReactNode;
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

export function DetailsForm({ doc, onChange, customerSource, children }: Props) {
  const text = <S extends 'customer' | 'terms'>(section: S, key: keyof QuoteDoc[S], label: string, placeholder?: string) => (
    <Field label={label}>
      <input
        placeholder={placeholder}
        value={doc[section][key] as string}
        onChange={(e) => onChange({ ...doc, [section]: { ...doc[section], [key]: e.target.value } })}
      />
    </Field>
  );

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
        {text('customer', 'suite', 'Suite #', 'Optional, e.g. Suite 200')}
        {text('customer', 'cityStZip', 'City, ST ZIP')}
        {text('customer', 'phone', 'Phone')}
        {text('customer', 'email', 'Email')}
      </div>
      </section>

      <section className="box">
      <h3>Terms</h3>
      <div className="grid">
        {text('terms', 'orderType', 'Type of order', 'Automatic: from each sheet’s pricing')}
        {text('terms', 'blanketLength', 'Blanket length', 'Automatic: 6 Months on blanket sheets')}
        {text('terms', 'releaseQty', 'Release Quantity', 'Automatic: As Needed on blanket sheets')}
        {text('terms', 'overages', 'Overages/underages')}
        {text('terms', 'leadTime', 'Initial lead time')}
        {text('terms', 'payment', 'Payment terms')}
        {text('terms', 'currency', 'Currency')}
      </div>
      </section>

      <section className="box">
      <h3>
        Sales person <span className="count">contact shown on every sheet</span>
      </h3>
      <div className="grid">
        <Field label="Name">
          <input value={doc.sales.name} onChange={(e) => onChange({ ...doc, sales: { ...doc.sales, name: e.target.value } })} />
        </Field>
        <Field label="Direct phone">
          <input
            placeholder="Blank: main line + extension"
            value={doc.sales.phone ?? ''}
            onChange={(e) => onChange({ ...doc, sales: { ...doc.sales, phone: e.target.value } })}
          />
        </Field>
        <Field label="Extension">
          <input value={doc.sales.ext} onChange={(e) => onChange({ ...doc, sales: { ...doc.sales, ext: e.target.value } })} />
        </Field>
        <Field label="Email" wide>
          <input
            type="email"
            value={doc.sales.email}
            onChange={(e) => onChange({ ...doc, sales: { ...doc.sales, email: e.target.value } })}
          />
        </Field>
      </div>
      </section>

      {children}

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
