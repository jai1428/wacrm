/**
 * Industries offered at signup and in Settings. The packs themselves
 * (fields, lead outcomes, pipeline) live in the database function
 * industry_pack_catalog() (migration 083); a test keeps the keys in step.
 */
export const INDUSTRIES = [
  { key: 'real_estate', label: 'Real estate', example: 'Budget, property type, site visit' },
  { key: 'education', label: 'Education and coaching', example: 'Course, batch, demo class' },
  { key: 'healthcare', label: 'Clinics and healthcare', example: 'Treatment, doctor, appointment' },
  { key: 'finance', label: 'Loans and insurance', example: 'Product, amount, documents' },
  { key: 'travel', label: 'Travel and tours', example: 'Destination, dates, travellers' },
  { key: 'ecommerce', label: 'E-commerce and retail', example: 'Product, order value, pincode' },
  { key: 'automobile', label: 'Automobile dealers', example: 'Model, test drive, exchange' },
  { key: 'agency', label: 'Agencies and services', example: 'Service, budget, proposal' },
  { key: 'other', label: 'Other', example: 'Start blank and add your own fields' },
] as const;

export type IndustryKey = (typeof INDUSTRIES)[number]['key'];

export function isIndustry(v: unknown): v is IndustryKey {
  return INDUSTRIES.some((i) => i.key === v);
}

/** One pack as returned by industry_pack_catalog(). */
export interface IndustryPack {
  label: string;
  lead_fields: PackField[];
  deal_fields: PackField[];
  company_fields: PackField[];
  dispositions: { label: string; color: string; closed?: boolean }[];
  pipeline: { name: string; stages: string[] } | null;
}

export interface PackField {
  name: string;
  type: string;
  choices?: string[];
  section?: string;
  required?: boolean;
  list?: boolean;
  visible?: 'viewer' | 'agent' | 'admin';
}
