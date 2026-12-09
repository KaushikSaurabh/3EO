"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { TOP_LINKS, NAV_GROUPS, isGroupActive, isSubItemActive, type SubItem } from "@/lib/workspace-nav";

// Nav shape matches the approved Signal design (apps/web/signal/navigation.js
// signalNavigationGroups) - 8 capability groups explicitly naming
// SEO/AEO/GEO, per CLAUDE_HANDOFF.md's "preserve these decisions". Groups
// with real sub-pages expand, adapted from signal/navigation.js's real
// nav-group/nav-children pattern (own expand state per group, not a
// flat list) - sub-item hrefs/labels come from workspace-nav.ts, the
// same source each workspace's own page-level nav component uses.
export function Sidebar() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(NAV_GROUPS.map((group) => [group.id, isGroupActive(pathname, group)]))
  );

  // On a phone the menu is a drawer: closed until asked for, and closed again once a page is chosen.
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname, search]);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (<>
    <button type="button" className="sidebar-menu-button print-hide" aria-expanded={open} aria-controls="primary-nav" onClick={() => setOpen((was) => !was)}>{open ? "Close" : "Menu"}</button>
    {open ? <button type="button" className="sidebar-backdrop" aria-label="Close menu" tabIndex={-1} onClick={() => setOpen(false)} /> : null}
    <nav id="primary-nav" className={`sidebar${open ? " sidebar-open" : ""}`} aria-label="Primary">
      <div className="sidebar-brand">
        3EO<span className="sidebar-brand-dot">&middot;</span>
      </div>
      <div className="sidebar-caption">Search. Answers. Presence.</div>

      {TOP_LINKS.map((link) => (
        <Link key={link.href} href={link.href} className="sidebar-link" aria-current={link.href === "/" ? (pathname === "/" ? "page" : undefined) : (pathname.startsWith(link.href) ? "page" : undefined)}>
          {link.label}
        </Link>
      ))}

      <div className="sidebar-section-label">Workspaces</div>
      {NAV_GROUPS.map((group) => {
        const active = isGroupActive(pathname, group);
        const hasSubItems = !!group.subItems?.length;
        const isExpanded = expanded[group.id] ?? false;
        return (
          <div key={group.id} className="sidebar-group">
            <div className="sidebar-group-heading">
              <Link href={group.href} className="sidebar-workspace-link" aria-current={active ? "page" : undefined}>
                {group.label}
                <span className="sidebar-link-destination">{group.destination}</span>
              </Link>
              {hasSubItems ? (
                <button
                  type="button"
                  className="sidebar-expand-toggle"
                  aria-label={`${isExpanded ? "Collapse" : "Expand"} ${group.label}`}
                  aria-expanded={isExpanded}
                  onClick={() => setExpanded((prev) => ({ ...prev, [group.id]: !prev[group.id] }))}
                >
                  {isExpanded ? "−" : "+"}
                </button>
              ) : null}
            </div>
            {hasSubItems && isExpanded ? (
              <ul className="sidebar-subitems">
                {group.subItems!.map((item: SubItem) => (
                  <li key={item.href}>
                    <Link href={item.href} aria-current={isSubItemActive(pathname, search, item, group.subItems!) ? "page" : undefined}>
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        );
      })}
    </nav>
  </>);
}
