// Categories from the confirmed citation task catalog, not observations.
export const GEO_FINDING_TYPES = [
  { value: "ai_citation_content_gap", label: "Content gaps" },
  { value: "ai_citation_discovered_competitor", label: "Discovered competitors" },
  { value: "ai_citation_persona_variants", label: "Persona variants" },
  { value: "ai_citation_prompt_highlights", label: "Prompt highlights" },
  { value: "ai_citation_query_fan_out", label: "Query fan-out" },
  { value: "ai_citation_web_query_insight", label: "Web query insights" },
] as const;

export const GEO_DISCOVERY_TYPE = "ai_citation_discovered_competitor";
export const GEO_DISCOVERY_HREF = `/ai/citation-tracking?findingType=${GEO_DISCOVERY_TYPE}`;
