// The ADE sales person named on a quote: who the customer contacts, at which extension and email.

export interface SalesPerson {
  name: string;
  /** Phone extension on the main line, e.g. "245" */
  ext: string;
  /** A direct number, shown instead of the main line and extension when set */
  phone: string;
  email: string;
}

export const MAIN_PHONE = '773-646-3400';
const EMAIL_DOMAIN = 'ade-usa.com';

/**
 * Known sales people, matched on the first name the CQR's "Submitted by" gives.
 * leadTime: their quotes' default lead time, used instead of the CQR's.
 */
const TEAM: { first: RegExp; person: Partial<SalesPerson>; leadTime?: string }[] = [
  { first: /^(matt|matthew)$/i, person: { name: 'Matt LeRoy', ext: '245', email: 'mleroy@ade-usa.com' } },
  { first: /^(mike|michael)$/i, person: { phone: '773-587-6836' }, leadTime: '25-35 Business Days' },
];

const teamMember = (submittedBy: string) => {
  const first = cleanName(submittedBy).split(' ')[0];
  return first ? TEAM.find((t) => t.first.test(first)) : undefined;
};

/** The sales person's own default lead time, or '' to use the CQR's. */
export const salesLeadTime = (submittedBy: string) => teamMember(submittedBy)?.leadTime ?? '';

export const DEFAULT_SALES: SalesPerson = { name: 'Matt LeRoy', ext: '245', phone: '', email: 'mleroy@ade-usa.com' };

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
  const known = teamMember(name)?.person ?? {};
  const fullName = known.name ?? name;
  return {
    name: fullName,
    ext: known.ext ?? '',
    phone: known.phone ?? '',
    email: known.email ?? guessEmail(fullName),
  };
}

/** The footer's Tel: the sales person's direct number if they have one, else ADE's main line. */
export function footerPhone(s: SalesPerson): string {
  const n = s.phone?.trim() || MAIN_PHONE;
  return /^(\+|1[-. ])/.test(n) ? n : `1-${n}`;
}

/** "773-587-6836" (a direct number), "773-646-3400 Ext. 245", or the main line */
export function salesPhone(s: SalesPerson): string {
  if (s.phone?.trim()) return s.phone.trim();
  return s.ext ? `${MAIN_PHONE} Ext. ${s.ext}` : MAIN_PHONE;
}
