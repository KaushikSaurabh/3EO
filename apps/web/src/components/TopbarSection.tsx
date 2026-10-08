"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { sectionNameForPath } from "@/lib/workspace-nav";

export function TopbarSection() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  return <strong className="topbar-section">{sectionNameForPath(pathname, search)}</strong>;
}
