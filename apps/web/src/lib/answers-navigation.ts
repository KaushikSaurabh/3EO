// Workspace destinations and exact task scopes; never sample observations.
export const ANSWER_MODULES = {
  crawler: {
    href: "/answers/crawler-access", label: "AI crawler access", taskId: "ai-crawler-audit",
    description: "Recorded AI crawler access, rendering and fetch findings.",
    emptyLabel: "No AI crawler access findings recorded",
  },
  schema: {
    href: "/answers/schema-validation", label: "Schema validation", taskId: "schema-validation",
    description: "Recorded schema validation findings from structured-data checks.",
    emptyLabel: "No schema validation findings recorded",
  },
  discovery: {
    href: "/answers/discovery-files", label: "AI discovery files", taskId: "ai-discovery-files-audit",
    description: "Recorded missing, malformed, implausible and unavailable AI discovery files.",
    emptyLabel: "No AI discovery file findings recorded",
  },
  images: {
    href: "/answers/image-alt-text", label: "Image alt-text audit", taskId: "image-alt-audit",
    description: "Recorded image alt-text audit findings.",
    emptyLabel: "No image alt-text audit findings recorded",
  },
  citations: {
    href: "/answers/citation-setup", label: "AI citation setup", taskId: "ai-citation-setup-suggestion",
    description: "Citation setup recommendations connect AEO answer readiness with GEO AI visibility.",
    emptyLabel: "No AI citation setup findings recorded",
  },
} as const;

export type AnswerModuleId = keyof typeof ANSWER_MODULES;

// Artifact kinds are fixed by the confirmed contract, not URL parameters.
export const ANSWER_DRAFTS = {
  schemaDraft: {
    href: "/answers/schema-generation", label: "Schema generation", kind: "schema_json",
    description: "Review recorded schema drafts alongside schema validation findings.",
    emptyLabel: "No schema generation drafts recorded", audits: ["schema"],
  },
  altDraft: {
    href: "/answers/alt-text-generation", label: "Alt-text generation", kind: "image_alt_text",
    description: "Review recorded alt-text drafts alongside image alt-text audit findings.",
    emptyLabel: "No alt-text generation drafts recorded", audits: ["images"],
  },
  directDraft: {
    href: "/answers/direct-answer-optimization", label: "Direct-answer optimization", kind: "direct_answer_suggestions",
    description: "Review recorded answer drafts alongside AI discovery file and crawler access findings.",
    emptyLabel: "No direct-answer optimization drafts recorded", audits: ["discovery", "crawler"],
  },
} as const satisfies Record<string, {
  href: string; label: string; kind: string; description: string; emptyLabel: string; audits: readonly AnswerModuleId[];
}>;

export type AnswerDraftId = keyof typeof ANSWER_DRAFTS;
