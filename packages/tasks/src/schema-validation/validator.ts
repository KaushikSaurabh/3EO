import { parseHTML } from "linkedom";

export interface SchemaIssue {
  findingType:
    | "schema_malformed_json"
    | "schema_missing_context"
    | "schema_missing_type"
    | "schema_missing_field"
    | "schema_invalid_type";
  severity: "error" | "warning";
  detail: {
    message: string;
    schemaType?: string;
    field?: string;
    blockIndex?: number;
    rawSnippet?: string;
    [key: string]: unknown;
  };
}

export function extractJsonLdBlocks(html: string): string[] {
  if (!html || typeof html !== "string") {
    return [];
  }
  // Sanitize input to remove null bytes or unexpected control characters
  const sanitizedHtml = html.replace(/\0/g, "");
  const { document } = parseHTML(sanitizedHtml);
  const scripts = document.querySelectorAll('script[type="application/ld+json"]');
  const blocks: string[] = [];

  for (let i = 0; i < scripts.length; i++) {
    const text = scripts[i]?.textContent;
    if (text) {
      blocks.push(text.trim());
    }
  }

  return blocks;
}

export interface RuleDefinition {
  requiredFields: string[];
  recommendedFields: string[];
  customChecks?: (obj: Record<string, unknown>, emitIssue: (type: SchemaIssue["findingType"], severity: SchemaIssue["severity"], field: string, message: string) => void) => void;
}

const ARTICLE_TYPES = new Set(["Article", "BlogPosting", "NewsArticle", "TechArticle"]);

const RULES: Record<string, RuleDefinition> = {
  Organization: {
    requiredFields: ["name", "url"],
    recommendedFields: ["logo", "description", "sameAs", "contactPoint"],
  },
  Article: {
    requiredFields: ["headline", "author", "datePublished"],
    recommendedFields: ["image", "publisher", "dateModified", "description"],
  },
  FAQPage: {
    requiredFields: ["mainEntity"],
    recommendedFields: ["name", "description"],
    customChecks: (obj, emitIssue) => {
      const mainEntity = obj.mainEntity;
      if (mainEntity) {
        const entities = Array.isArray(mainEntity) ? mainEntity : [mainEntity];
        if (entities.length === 0) {
          emitIssue("schema_missing_field", "error", "mainEntity", "FAQPage mainEntity array should not be empty");
        }
        entities.forEach((item, idx) => {
          if (!item || typeof item !== "object") {
            emitIssue("schema_invalid_type", "error", `mainEntity[${idx}]`, `FAQPage mainEntity item at index ${idx} is not an object`);
            return;
          }
          const itemObj = item as Record<string, unknown>;
          const itemType = normalizeType(itemObj["@type"]);
          if (itemType !== "Question") {
            emitIssue("schema_invalid_type", "error", `mainEntity[${idx}].@type`, `FAQPage mainEntity item at index ${idx} should have @type 'Question', got '${itemType ?? "none"}'`);
          }
          if (!itemObj.name && !itemObj.text) {
            emitIssue("schema_missing_field", "error", `mainEntity[${idx}].name`, `Question item at index ${idx} missing 'name' or 'text'`);
          }
          if (!itemObj.acceptedAnswer) {
            emitIssue("schema_missing_field", "error", `mainEntity[${idx}].acceptedAnswer`, `Question item at index ${idx} missing 'acceptedAnswer'`);
          } else if (typeof itemObj.acceptedAnswer === "object" && itemObj.acceptedAnswer !== null) {
            const ansObj = itemObj.acceptedAnswer as Record<string, unknown>;
            const ansType = normalizeType(ansObj["@type"]);
            if (ansType !== "Answer") {
              emitIssue("schema_invalid_type", "error", `mainEntity[${idx}].acceptedAnswer.@type`, `Question item at index ${idx} acceptedAnswer should have @type 'Answer', got '${ansType ?? "none"}'`);
            }
            if (!ansObj.text) {
              emitIssue("schema_missing_field", "error", `mainEntity[${idx}].acceptedAnswer.text`, `Answer item at index ${idx} missing 'text'`);
            }
          }
        });
      }
    },
  },
  Product: {
    requiredFields: ["name"],
    recommendedFields: ["image", "offers", "description", "brand", "aggregateRating"],
  },
  LocalBusiness: {
    requiredFields: ["name", "address"],
    recommendedFields: ["telephone", "image", "openingHours", "openingHoursSpecification", "url", "priceRange"],
  },
  WebPage: {
    requiredFields: ["name"],
    recommendedFields: ["description", "isPartOf", "publisher", "url"],
  },
};

function normalizeType(typeVal: unknown): string | undefined {
  if (typeof typeVal === "string") {
    // Remove schema.org URL prefix if present, e.g. "https://schema.org/Article" -> "Article"
    return typeVal.replace(/^https?:\/\/schema\.org\//i, "");
  }
  if (Array.isArray(typeVal) && typeVal.length > 0 && typeof typeVal[0] === "string") {
    return typeVal[0].replace(/^https?:\/\/schema\.org\//i, "");
  }
  return undefined;
}

function hasValidContext(contextVal: unknown): boolean {
  if (typeof contextVal === "string") {
    return /schema\.org/i.test(contextVal);
  }
  if (Array.isArray(contextVal)) {
    return contextVal.some((c) => typeof c === "string" && /schema\.org/i.test(c));
  }
  if (typeof contextVal === "object" && contextVal !== null) {
    return JSON.stringify(contextVal).includes("schema.org");
  }
  return false;
}

export function validateJsonLdBlock(jsonLdRaw: string, blockIndex: number = 0): SchemaIssue[] {
  const issues: SchemaIssue[] = [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonLdRaw);
  } catch (err) {
    issues.push({
      findingType: "schema_malformed_json",
      severity: "error",
      detail: {
        message: `Failed to parse JSON-LD block: ${err instanceof Error ? err.message : String(err)}`,
        blockIndex,
        rawSnippet: jsonLdRaw.slice(0, 200),
      },
    });
    return issues;
  }

  const objectsToValidate: Record<string, unknown>[] = [];

  function collectObjects(node: unknown, parentContext?: unknown) {
    if (!node || typeof node !== "object") {
      return;
    }

    if (Array.isArray(node)) {
      node.forEach((item) => collectObjects(item, parentContext));
      return;
    }

    const obj = node as Record<string, unknown>;

    // Handle @graph
    if (obj["@graph"] && Array.isArray(obj["@graph"])) {
      const topContext = obj["@context"] ?? parentContext;
      obj["@graph"].forEach((item) => collectObjects(item, topContext));
      return;
    }

    // Attach inherited context if object lacks its own
    if (!obj["@context"] && parentContext) {
      obj["@context"] = parentContext;
    }

    objectsToValidate.push(obj);
  }

  collectObjects(parsed);

  if (objectsToValidate.length === 0) {
    issues.push({
      findingType: "schema_missing_type",
      severity: "error",
      detail: {
        message: "JSON-LD block contains no valid objects to validate",
        blockIndex,
      },
    });
    return issues;
  }

  for (const obj of objectsToValidate) {
    const rawType = obj["@type"];
    const type = normalizeType(rawType);
    const context = obj["@context"];

    if (!context || !hasValidContext(context)) {
      issues.push({
        findingType: "schema_missing_context",
        severity: "error",
        detail: {
          message: "JSON-LD object is missing valid @context pointing to schema.org",
          schemaType: type,
          blockIndex,
        },
      });
    }

    if (!type) {
      issues.push({
        findingType: "schema_missing_type",
        severity: "error",
        detail: {
          message: "JSON-LD object is missing @type property",
          blockIndex,
        },
      });
      continue;
    }

    // Determine matching rule set
    let matchedRuleKey: string | undefined;
    if (RULES[type]) {
      matchedRuleKey = type;
    } else if (ARTICLE_TYPES.has(type)) {
      matchedRuleKey = "Article";
    }

    if (!matchedRuleKey) {
      // Unrecognized or out-of-scope type — no specific field validation required
      continue;
    }

    const rule = RULES[matchedRuleKey]!;

    const emitIssue = (
      findingType: SchemaIssue["findingType"],
      severity: SchemaIssue["severity"],
      field: string,
      message: string
    ) => {
      issues.push({
        findingType,
        severity,
        detail: {
          message,
          schemaType: type,
          field,
          blockIndex,
        },
      });
    };

    // Check required fields (error)
    for (const reqField of rule.requiredFields) {
      const val = obj[reqField];
      if (val === undefined || val === null || val === "" || (Array.isArray(val) && val.length === 0)) {
        emitIssue(
          "schema_missing_field",
          "error",
          reqField,
          `Missing required field '${reqField}' for ${type} schema`
        );
      }
    }

    // Check recommended fields (warning)
    for (const recField of rule.recommendedFields) {
      const val = obj[recField];
      if (val === undefined || val === null || val === "" || (Array.isArray(val) && val.length === 0)) {
        emitIssue(
          "schema_missing_field",
          "warning",
          recField,
          `Missing recommended field '${recField}' for ${type} schema`
        );
      }
    }

    // Run custom checks if defined
    if (rule.customChecks) {
      rule.customChecks(obj, emitIssue);
    }
  }

  return issues;
}

export function validateHtmlStructuredData(html: string): SchemaIssue[] {
  const blocks = extractJsonLdBlocks(html);
  if (blocks.length === 0) {
    return [
      {
        findingType: "schema_missing_type",
        severity: "warning",
        detail: {
          message: "No <script type=\"application/ld+json\"> structured data blocks found in HTML",
        },
      },
    ];
  }

  const allIssues: SchemaIssue[] = [];
  blocks.forEach((block, index) => {
    const issues = validateJsonLdBlock(block, index);
    allIssues.push(...issues);
  });

  return allIssues;
}
