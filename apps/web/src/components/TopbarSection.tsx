"use client";

import { usePathname } from "next/navigation";
import { sectionNameForPath } from "@/lib/workspace-nav";

export function TopbarSection() {
  const pathname = usePathname();
  return <strong className="topbar-section">{sectionNameForPath(pathname)}</strong>;
}
