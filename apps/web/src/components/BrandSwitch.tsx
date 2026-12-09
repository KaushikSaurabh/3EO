"use client";

import { switchBrandAction } from "@/app/settings/organization/actions";

// Choosing a brand submits at once. Without scripts the button beside it does the same.
export function BrandSwitch({ current, brands }: { current: string; brands: Array<{ id: string; name: string }> }) {
  return <form action={switchBrandAction} className="topbar-brand-switch">
    <label className="visually-hidden" htmlFor="brand-switch">Brand</label>
    <select id="brand-switch" name="brand" defaultValue={current} onChange={(event) => event.currentTarget.form?.requestSubmit()}>
      {brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}
    </select>
    <noscript><button type="submit" className="findings-button">Open</button></noscript>
  </form>;
}
