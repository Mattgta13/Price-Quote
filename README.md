# Price Quote Builder

Turns an ADE CQR form (CQR Form 34-18, `.xlsx`) into a filled-in ADE price quote.

1. Drop the CQR spreadsheet onto the page.
2. Tick which of the CQR's option columns go on the quote, and pick **Die not amortized** (prices plus a tooling line) or **Die amortized** pricing for each.
3. Check the quote details. Everything is pre-filled from the CQR and can be edited, including the line items.
4. **Download Excel** gives the real ADE quote template filled in, still fully editable. **Print / Save as PDF** prints the same layout.

Everything runs in the browser. Files are never uploaded anywhere.

## How it works

- `src/engine/xlsxRead.ts` reads cell values out of an `.xlsx` file.
- `src/engine/cqr.ts` finds the CQR fields by their printed labels (CQR #, DIST:, ORDER TYPE:, RELEASE QTY'S, ADE INVENTORY #: and so on).
- `src/engine/quote.ts` lays out the line items the way the example quote does: description lines, price tiers starting on the last description line, then the tooling line.
- `src/engine/fill.ts` writes the values straight into `src/assets/quote-template.xlsx`'s sheet XML. The logo, formatting, formulas and print setup are left untouched.
- `src/components/QuotePreview.tsx` is the on-screen and printable copy of the quote.

To change the quote's look, edit `src/assets/quote-template.xlsx` in Excel. Its cell layout (rows 9-14 for the boxes, 17-34 for line items, A37 for comments) must stay the same.

## Develop

```bash
npm install
npm run dev     # http://localhost:5173
npm test        # engine tests against test/fixtures/cqr-sample.xlsx
```

`test/fixtures/cqr-sample.xlsx` is a real CQR with the customer details replaced by made-up ones. Keep real customer files out of this public repo. A `private/` folder is git-ignored for them.
