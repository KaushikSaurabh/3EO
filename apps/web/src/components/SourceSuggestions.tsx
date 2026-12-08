import type { SourceSuggestion } from "@/lib/source-suggestions";
import { decideSourceAction } from "@/app/settings/brand/actions";

// The app found these sites and checked each one answers with a real page. A site is only used for article facts
// after a person says yes.
export function SourceSuggestions({ suggestions, outcome }: { suggestions: SourceSuggestion[]; outcome: { ok: boolean; text: string } | null }) {
  return <div>
    {outcome ? <p role={outcome.ok ? "status" : "alert"} style={{ color: outcome.ok ? "var(--green)" : "var(--red)", fontSize: 13 }}>{outcome.text}</p> : null}
    {suggestions.length > 0 ? <p className="finding-muted" style={{ fontSize: 12 }}>The article writer takes facts only from sites you approve. The app found these and checked that each one loads. Say yes only if the site is a source you would cite.</p> : null}
    {suggestions.map((s) => <form key={s.domain} action={decideSourceAction} style={{ display: "flex", gap: 10, alignItems: "center", padding: "6px 0", fontSize: 13 }}>
      <input type="hidden" name="domain" value={s.domain} />
      <span style={{ flex: 1 }}><strong>{s.domain}</strong> <span className="finding-muted">{s.official ? "Looks like a government, regulator or university site" : "Not an official-looking domain: check it before saying yes"}</span></span>
      <button type="submit" name="decision" value="yes" className="findings-button">Use it</button>
      <button type="submit" name="decision" value="no" className="findings-button">Not this one</button>
    </form>)}
  </div>;
}
