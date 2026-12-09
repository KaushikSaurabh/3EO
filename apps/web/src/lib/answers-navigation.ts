// Workspace destinations and exact task scopes; never sample observations.
export const ANSWER_MODULES = {
  crawler: {
    href: "/answers/crawler-access", label: "AI crawler access", taskId: "ai-crawler-audit",
    description: "AI crawler access, rendering and fetch issues.",
    emptyLabel: "No AI crawler access issues yet",
  },
  schema: {
    href: "/answers/schema-validation", label: "Schema validation", taskId: "schema-validation",
    description: "Schema validation issues from structured-data checks.",
    emptyLabel: "No schema validation issues yet",
  },
  discovery: {
    href: "/answers/discovery-files", label: "AI discovery files", taskId: "ai-discovery-files-audit",
    description: "Missing, malformed, implausible and unavailable AI discovery files.",
    emptyLabel: "No AI discovery file issues yet",
  },
  images: {
    href: "/answers/image-alt-text", label: "Image alt-text audit", taskId: "image-alt-audit",
    description: "Image alt-text audit issues.",
    emptyLabel: "No image alt-text audit issues yet",
  },
  citations: {
    href: "/answers/citation-setup", label: "AI citation setup", taskId: "ai-citation-setup-suggestion",
    description: "Citation setup recommendations connect AEO answer readiness with GEO AI visibility.",
    emptyLabel: "No AI citation setup issues yet",
  },
} as const;

export type AnswerModuleId = keyof typeof ANSWER_MODULES;

// Artifact kinds are fixed by the confirmed contract, not URL parameters.
export const ANSWER_DRAFTS = {
  schemaDraft: {
    href: "/answers/schema-generation", label: "Schema generation", kind: "schema_json",
    description: "Schema drafts alongside schema validation issues.",
    emptyLabel: "No schema generation drafts yet", audits: ["schema"],
  },
  altDraft: {
    href: "/answers/alt-text-generation", label: "Alt-text generation", kind: "image_alt_text",
    description: "Alt-text drafts alongside image alt-text audit issues.",
    emptyLabel: "No alt-text generation drafts yet", audits: ["images"],
  },
  directDraft: {
    href: "/answers/direct-answer-optimization", label: "Direct-answer optimization", kind: "direct_answer_suggestions",
    description: "Answer drafts alongside AI discovery file and crawler access issues.",
    emptyLabel: "No direct-answer optimization drafts yet", audits: ["discovery", "crawler"],
  },
} as const satisfies Record<string, {
  href: string; label: string; kind: string; description: string; emptyLabel: string; audits: readonly AnswerModuleId[];
}>;

export type AnswerDraftId = keyof typeof ANSWER_DRAFTS;
