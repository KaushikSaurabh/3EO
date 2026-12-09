// Workspace destinations and exact task scopes; never sample observations.
export const ANSWER_MODULES = {
  crawler: {
    href: "/answers/crawler-access", label: "AI crawler access", taskId: "ai-crawler-audit",
    description: "Whether the crawlers of AI assistants can reach and read the site. A blocked crawler means the site cannot be quoted.",
    emptyLabel: "No AI crawler access issues yet",
  },
  schema: {
    href: "/answers/schema-validation", label: "Schema validation", taskId: "schema-validation",
    description: "Whether the structured data on the pages is valid. It tells search engines and AI assistants what each page is about.",
    emptyLabel: "No schema validation issues yet",
  },
  discovery: {
    href: "/answers/discovery-files", label: "AI discovery files", taskId: "ai-discovery-files-audit",
    description: "The files that tell AI assistants what the site is and which pages matter.",
    emptyLabel: "No AI discovery file issues yet",
  },
  images: {
    href: "/answers/image-alt-text", label: "Image alt-text audit", taskId: "image-alt-audit",
    description: "Images that have no text description. Without one, search engines and AI assistants cannot tell what an image shows.",
    emptyLabel: "No image alt-text audit issues yet",
  },
  citations: {
    href: "/answers/citation-setup", label: "AI citation setup", taskId: "ai-citation-setup-suggestion",
    description: "What to set up so AI assistants can be asked about the brand and their answers tracked.",
    emptyLabel: "No AI citation setup issues yet",
  },
} as const;

export type AnswerModuleId = keyof typeof ANSWER_MODULES;

// Artifact kinds are fixed by the confirmed contract, not URL parameters.
export const ANSWER_DRAFTS = {
  schemaDraft: {
    href: "/answers/schema-generation", label: "Schema generation", kind: "schema_json",
    description: "Structured data drafted for the pages, ready to review.",
    emptyLabel: "No schema generation drafts yet", audits: ["schema"],
  },
  altDraft: {
    href: "/answers/alt-text-generation", label: "Alt-text generation", kind: "image_alt_text",
    description: "Text descriptions drafted for images, ready to review.",
    emptyLabel: "No alt-text generation drafts yet", audits: ["images"],
  },
  directDraft: {
    href: "/answers/direct-answer-optimization", label: "Direct-answer optimization", kind: "direct_answer_suggestions",
    description: "Direct answers drafted for the pages, so AI assistants have something clear to quote.",
    emptyLabel: "No direct-answer optimization drafts yet", audits: ["discovery", "crawler"],
  },
} as const satisfies Record<string, {
  href: string; label: string; kind: string; description: string; emptyLabel: string; audits: readonly AnswerModuleId[];
}>;

export type AnswerDraftId = keyof typeof ANSWER_DRAFTS;
