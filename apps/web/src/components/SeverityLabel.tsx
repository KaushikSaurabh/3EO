import { SEVERITY_COLOR } from "@/lib/finding-presentation";

export function SeverityLabel({ severity }: { severity: string }) {
  return (
    <span className="finding-severity">
      <span aria-hidden="true" className="finding-severity-dot" style={{ background: SEVERITY_COLOR[severity] ?? "var(--muted)" }} />
      <span>{severity.charAt(0).toUpperCase() + severity.slice(1)}</span>
    </span>
  );
}
