import type { SetupDraft } from "@/lib/brand-setup";
import { saveBrandSetupAction } from "@/app/settings/brand/actions";

const row = { display: "flex", gap: 10, alignItems: "flex-start", padding: "6px 0", fontSize: 13 } as const;
const field = { width: "100%", font: "inherit", fontSize: 13, padding: 8, border: "1px solid var(--line)", borderRadius: 6, background: "var(--paper)" } as const;

// Review-and-accept form: the app proposes (researched competitors and prompts), a person confirms
// by saving. Nothing is written until Save is pressed; unchecked items are not stored.
export function BrandSetupForm({ draft, outcome }: { draft: SetupDraft; outcome: { ok: boolean; text: string } | null }) {
  return <form action={saveBrandSetupAction} aria-label="Review suggested setup">
    {outcome ? <p role={outcome.ok ? "status" : "alert"} style={{ color: outcome.ok ? "var(--green)" : "var(--red)", fontSize: 13 }}>{outcome.text}</p> : null}
    {!draft.hasSuggestion ? <p className="finding-muted">The app has no research for this brand yet, so enter the details yourself.</p> : null}

    <fieldset style={{ border: 0, padding: 0, margin: "0 0 20px" }}>
      <legend style={{ fontWeight: 600, marginBottom: 6 }}>Brand names</legend>
      <p className="finding-muted" style={{ margin: "0 0 8px", fontSize: 12 }}>One per line. Put the complete brand name first, then any short forms people use.</p>
      <textarea name="brandNames" rows={4} defaultValue={draft.brandNames} style={field} aria-label="Brand names, one per line" />
    </fieldset>

    <fieldset style={{ border: 0, padding: 0, margin: "0 0 20px" }}>
      <legend style={{ fontWeight: 600, marginBottom: 6 }}>Competitors</legend>
      <p className="finding-muted" style={{ margin: "0 0 8px", fontSize: 12 }}>Suggested by the app from your site. Untick any that are not real competitors.</p>
      {draft.competitors.length === 0 ? <p className="finding-muted">No competitors suggested.</p> : draft.competitors.map(c => <label key={c.domain} style={row}>
        <input type="checkbox" name="competitor" value={`${c.name} | ${c.domain}`} defaultChecked={c.checked} />
        <span>{c.name} <span className="finding-muted">({c.domain}){c.suggested ? "" : ", saved"}</span></span>
      </label>)}
      <label style={{ display: "block", marginTop: 10, fontSize: 12 }}>Add more, one per line as <code>Name | domain.com</code>
        <textarea name="competitorExtra" rows={2} style={{ ...field, marginTop: 4 }} />
      </label>
    </fieldset>

    <fieldset style={{ border: 0, padding: 0, margin: "0 0 20px" }}>
      <legend style={{ fontWeight: 600, marginBottom: 6 }}>Prompts to track</legend>
      <p className="finding-muted" style={{ margin: "0 0 8px", fontSize: 12 }}>The questions you want AI answers to mention the brand for. Suggested by the app; tick the ones you agree with.</p>
      {draft.prompts.length === 0 ? <p className="finding-muted">No prompts suggested.</p> : draft.prompts.map(p => <label key={p.prompt} style={row}>
        <input type="checkbox" name="prompt" value={p.prompt} defaultChecked={p.checked} />
        <span>{p.prompt}{p.suggested ? "" : <span className="finding-muted">, saved</span>}</span>
      </label>)}
      <label style={{ display: "block", marginTop: 10, fontSize: 12 }}>Add your own, one per line
        <textarea name="promptExtra" rows={3} style={{ ...field, marginTop: 4 }} />
      </label>
    </fieldset>

    <fieldset style={{ border: 0, padding: 0, margin: "0 0 20px" }}>
      <legend style={{ fontWeight: 600, marginBottom: 6 }}>AI platforms</legend>
      <p className="finding-muted" style={{ margin: "0 0 8px", fontSize: 12 }}>All supported platforms are offered. Choose which to track.</p>
      {draft.platforms.map(p => <label key={p.id} style={row}>
        <input type="checkbox" name="platform" value={p.id} defaultChecked={p.checked} />
        <span>{p.label}{p.note ? <span className="finding-muted"> ({p.note})</span> : null}</span>
      </label>)}
    </fieldset>

    <fieldset style={{ border: 0, padding: 0, margin: "0 0 20px" }}>
      <legend style={{ fontWeight: 600, marginBottom: 6 }}>Trusted source sites</legend>
      <p className="finding-muted" style={{ margin: "0 0 8px", fontSize: 12 }}>The only sites the article writer may take facts from, such as the official body for your subject. One domain per line, at most 5. With none listed, articles contain no figures, dates or named documents.</p>
      <textarea name="trustedSources" rows={3} defaultValue={draft.trustedSources} style={field} aria-label="Trusted source sites, one per line" />
    </fieldset>

    <button type="submit" className="findings-button">Save setup</button>
  </form>;
}
