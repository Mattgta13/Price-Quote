// The ADE sales person named on a quote: who the customer contacts, at which extension and email.

export interface SalesPerson {
  name: string;
  /** Phone extension on the main line, e.g. "245" */
  ext: string;
  email: string;
}

export const MAIN_PHONE = '773-646-3400';
const EMAIL_DOMAIN = 'ade-usa.com';

/** Known sales people, matched on the first name the CQR's "Submitted by" gives. */
const TEAM: { first: RegExp; person: Partial<SalesPerson> }[] = [
  { first: /^(matt|matthew)$/i, person: { name: 'Matt LeRoy', ext: '245', email: 'mleroy@ade-usa.com' } },
  { first: /^(mike|michael)$/i, person: { ext: '230' } },
];

export const DEFAULT_SALES: SalesPerson = { name: 'Matt LeRoy', ext: '245', email: 'mleroy@ade-usa.com' };

/** "Matt LeRoy (MDL)" → "Matt LeRoy" */
const cleanName = (s: string) => s.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();

/** ADE's address pattern: first initial + last name, e.g. Matt LeRoy → mleroy@ade-usa.com */
function guessEmail(name: string): string {
  const parts = name.split(' ').filter(Boolean);
  if (parts.length < 2) return '';
  const last = parts[parts.length - 1].toLowerCase().replace(/[^a-z]/g, '');
  return last ? `${parts[0][0].toLowerCase()}${last}@${EMAIL_DOMAIN}` : '';
}

/** The sales person for a CQR, from its "Submitted by" text. Falls back to Matt LeRoy. */
export function salesPersonFor(submittedBy: string): SalesPerson {
  const name = cleanName(submittedBy);
  if (!name) return { ...DEFAULT_SALES };
  const first = name.split(' ')[0];
  const known = TEAM.find((t) => t.first.test(first))?.person ?? {};
  const fullName = known.name ?? name;
  return {
    name: fullName,
    ext: known.ext ?? '',
    email: known.email ?? guessEmail(fullName),
  };
}

/** "773-646-3400 Ext. 245" */
export function salesPhone(s: SalesPerson): string {
  return s.ext ? `${MAIN_PHONE} Ext. ${s.ext}` : MAIN_PHONE;
}
