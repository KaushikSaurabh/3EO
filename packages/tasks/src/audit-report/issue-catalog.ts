// Plain-language descriptions of every audit finding type, so the report reads as sentences a site owner
// can act on, not as database values ("sitemap_fetch_error"). A finding type with no entry here is shown
// with a readable version of its key and no invented advice.

export interface IssueInfo {
  title: string;
  /** Why it matters, one sentence. */
  why: string;
  /** What to do about it, one sentence. */
  fix: string;
}

export const TASK_LABELS: Record<string, string> = {
  "ai-crawler-audit": "AI crawler access",
  "gsc-technical-health": "Google Search Console health",
  "schema-validation": "Structured data",
  "sitemap-review": "Sitemap",
  "ai-discovery-files-audit": "AI discovery files",
  "image-alt-audit": "Image alt text",
  "internal-linking-audit": "Internal links",
  "backlink-audit": "Backlinks",
};

export const ISSUE_CATALOG: Record<string, IssueInfo> = {
  sitemap_fetch_error: {
    title: "The sitemap cannot be fetched",
    why: "Search engines and AI crawlers use the sitemap to find your pages; if it is unreachable they may miss new content.",
    fix: "Open the sitemap address in a browser. If it returns an error, restore it. If the sitemap lives at a different address, set that address in Brand settings.",
  },
  sitemap_not_submitted: {
    title: "The sitemap is not submitted to Google Search Console",
    why: "Google can still find pages without it, but submitting the sitemap speeds up discovery and shows Google's own errors.",
    fix: "In Google Search Console open Sitemaps and submit the sitemap address.",
  },
  sitemap_empty: {
    title: "The sitemap contains no pages",
    why: "An empty sitemap tells search engines there is nothing to index.",
    fix: "Check how the sitemap is generated and make sure it lists your published pages.",
  },
  sitemap_parse_error: {
    title: "The sitemap file is not valid",
    why: "Crawlers cannot read a malformed sitemap, so none of its pages are discovered through it.",
    fix: "Regenerate the sitemap and check it opens as valid XML.",
  },
  sitemap_gsc_error: {
    title: "Google Search Console reports an error on the sitemap",
    why: "Google found the sitemap but could not process part of it.",
    fix: "Open Sitemaps in Google Search Console and read the error it lists.",
  },
  sitemap_gsc_warning: {
    title: "Google Search Console reports a warning on the sitemap",
    why: "Google processed the sitemap but flagged something that may keep pages out of results.",
    fix: "Open Sitemaps in Google Search Console and read the warning it lists.",
  },
  indexing_issue: {
    title: "Google reports an indexing problem",
    why: "Pages Google cannot index cannot appear in search results.",
    fix: "Open Pages (indexing) in Google Search Console to see which pages and why.",
  },
  coverage_issue: {
    title: "Google reports a coverage problem",
    why: "Some pages are excluded or have errors in Google's index.",
    fix: "Open Pages (indexing) in Google Search Console to see which pages and why.",
  },
  crawler_access_blocked: {
    title: "An AI crawler is blocked",
    why: "If AI crawlers are blocked in robots.txt, AI assistants cannot read the site to quote or cite it.",
    fix: "Review robots.txt and allow the AI crawlers you want, such as GPTBot, ClaudeBot and PerplexityBot.",
  },
  empty_csr_shell: {
    title: "A page's content is built in the browser, so crawlers may see it empty",
    why: "Many AI and search crawlers do not run scripts, so they read an empty page.",
    fix: "Serve the main content in the page's HTML (server-side or pre-rendered).",
  },
  fetch_failed: {
    title: "A page could not be fetched",
    why: "The audit could not load the page, so nothing on it could be checked.",
    fix: "Check the page loads for visitors and is not blocking automated requests.",
  },
  schema_malformed_json: {
    title: "Structured data on a page is not valid",
    why: "Invalid JSON-LD is ignored by search engines, so the page loses rich results.",
    fix: "Fix the JSON-LD block; Google's Rich Results Test shows the exact error.",
  },
  missing_alt_text: {
    title: "Images are missing alt text",
    why: "Alt text is how search engines and screen readers understand an image.",
    fix: "Add a short description to each image's alt attribute.",
  },
  broken_internal_link: {
    title: "A link inside the site is broken",
    why: "Broken links frustrate visitors and waste crawler time.",
    fix: "Update or remove the broken link.",
  },
  unreachable_internal_link: {
    title: "A link inside the site could not be reached",
    why: "The audit could not load the linked page.",
    fix: "Check the linked page loads, then fix or remove the link.",
  },
  ai_discovery_file_missing: {
    title: "An AI discovery file is missing",
    why: "Files like llms.txt help AI assistants understand what the site is and which pages matter.",
    fix: "Publish the file at the address shown. The AI discovery files check lists exactly which ones.",
  },
  ai_discovery_file_malformed: {
    title: "An AI discovery file is not valid",
    why: "A file that cannot be read gives AI assistants nothing to use.",
    fix: "Correct the file's format at the address shown.",
  },
  ai_discovery_file_implausible: {
    title: "An AI discovery file looks wrong",
    why: "The file exists but its content does not look like a real, useful file.",
    fix: "Review the file at the address shown and replace it with real content.",
  },
};

export function humanizeKey(key: string): string {
  const words = key.replace(/[_-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
