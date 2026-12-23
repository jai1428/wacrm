'use client';

import { useCompanies } from './use-companies';

/** Existing company names, offered as suggestions in a Company field (`list={id}`). */
export function CompanyDatalist({ id }: { id: string }) {
  const companies = useCompanies();
  return (
    <datalist id={id}>
      {(companies ?? []).map((c) => (
        <option key={c.id} value={c.name} />
      ))}
    </datalist>
  );
}
