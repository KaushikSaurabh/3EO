import { describe, it, expect } from "vitest";
import {
  extractJsonLdBlocks,
  validateJsonLdBlock,
  validateHtmlStructuredData,
} from "./validator.js";

describe("schema validation logic", () => {
  describe("extractJsonLdBlocks", () => {
    it("extracts json-ld content from script tags", () => {
      const html = `
        <!DOCTYPE html>
        <html>
        <head>
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@type": "Organization",
              "name": "Test Org",
              "url": "https://example.com"
            }
          </script>
        </head>
        <body>
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@type": "WebPage",
              "name": "Home"
            }
          </script>
        </body>
        </html>
      `;
      const blocks = extractJsonLdBlocks(html);
      expect(blocks).toHaveLength(2);
      expect(blocks[0]).toContain('"Organization"');
      expect(blocks[1]).toContain('"WebPage"');
    });

    it("handles html with no json-ld blocks safely", () => {
      const html = "<html><head><title>No Schema</title></head><body><h1>Hello</h1></body></html>";
      const blocks = extractJsonLdBlocks(html);
      expect(blocks).toHaveLength(0);
    });

    it("sanitizes untrusted content safely without executing scripts", () => {
      const html = `
        <html>
        <head>
          <script>alert('xss')</script>
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@type": "Organization",
              "name": "<script>alert(1)</script>",
              "url": "https://example.com"
            }
          </script>
        </head>
        </html>
      `;
      const blocks = extractJsonLdBlocks(html);
      expect(blocks).toHaveLength(1);
      expect(blocks[0]).toContain("Organization");
    });
  });

  describe("validateJsonLdBlock", () => {
    it("detects malformed JSON", () => {
      const issues = validateJsonLdBlock('{ "@context": "https://schema.org", "@type": "Organization", ');
      expect(issues).toHaveLength(1);
      expect(issues[0]?.findingType).toBe("schema_malformed_json");
      expect(issues[0]?.severity).toBe("error");
    });

    it("detects missing @context and missing @type", () => {
      const issues = validateJsonLdBlock('{ "name": "No Type or Context" }');
      expect(issues.some((i) => i.findingType === "schema_missing_context")).toBe(true);
      expect(issues.some((i) => i.findingType === "schema_missing_type")).toBe(true);
    });

    it("validates a complete Organization schema with no required field errors", () => {
      const json = JSON.stringify({
        "@context": "https://schema.org",
        "@type": "Organization",
        "name": "Acme Corp",
        "url": "https://acme.com",
        "logo": "https://acme.com/logo.png",
        "description": "Acme Widgets",
        "sameAs": ["https://twitter.com/acme"],
        "contactPoint": { "@type": "ContactPoint", "telephone": "+123456789" },
      });
      const issues = validateJsonLdBlock(json);
      const errors = issues.filter((i) => i.severity === "error");
      expect(errors).toHaveLength(0);
    });

    it("flags missing required fields as errors and missing recommended fields as warnings for Organization", () => {
      const json = JSON.stringify({
        "@context": "https://schema.org",
        "@type": "Organization",
        "name": "Acme Corp",
      });
      const issues = validateJsonLdBlock(json);
      const urlError = issues.find((i) => i.detail.field === "url");
      expect(urlError?.severity).toBe("error");

      const logoWarning = issues.find((i) => i.detail.field === "logo");
      expect(logoWarning?.severity).toBe("warning");
    });

    it("validates Article / BlogPosting schemas", () => {
      const json = JSON.stringify({
        "@context": "https://schema.org",
        "@type": "BlogPosting",
        "headline": "How to do AEO in 2026",
      });
      const issues = validateJsonLdBlock(json);
      const authorErr = issues.find((i) => i.detail.field === "author");
      const datePublishedErr = issues.find((i) => i.detail.field === "datePublished");
      expect(authorErr?.severity).toBe("error");
      expect(datePublishedErr?.severity).toBe("error");
    });

    it("validates FAQPage schema and nested Question/Answer items", () => {
      const json = JSON.stringify({
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
          {
            "@type": "Question",
            "name": "What is AEO?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "Answer Engine Optimization.",
            },
          },
          {
            "@type": "Question",
            "name": "Broken Question",
          },
        ],
      });
      const issues = validateJsonLdBlock(json);
      const missingAnswerErr = issues.find((i) => i.detail.field === "mainEntity[1].acceptedAnswer");
      expect(missingAnswerErr?.severity).toBe("error");
    });

    it("validates Product schema", () => {
      const json = JSON.stringify({
        "@context": "https://schema.org",
        "@type": "Product",
      });
      const issues = validateJsonLdBlock(json);
      const nameErr = issues.find((i) => i.detail.field === "name");
      expect(nameErr?.severity).toBe("error");
    });

    it("validates LocalBusiness schema", () => {
      const json = JSON.stringify({
        "@context": "https://schema.org",
        "@type": "LocalBusiness",
        "name": "Joe's Diner",
      });
      const issues = validateJsonLdBlock(json);
      const addressErr = issues.find((i) => i.detail.field === "address");
      expect(addressErr?.severity).toBe("error");
    });

    it("supports @graph wrappers", () => {
      const json = JSON.stringify({
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "Organization",
            "name": "Graph Org",
            "url": "https://graph.com",
          },
          {
            "@type": "WebPage",
            "name": "Graph Home",
          },
        ],
      });
      const issues = validateJsonLdBlock(json);
      const errors = issues.filter((i) => i.severity === "error");
      expect(errors).toHaveLength(0);
    });
  });

  describe("validateHtmlStructuredData", () => {
    it("returns a warning if no json-ld blocks are found", () => {
      const issues = validateHtmlStructuredData("<html><body>No LD+JSON</body></html>");
      expect(issues).toHaveLength(1);
      expect(issues[0]?.severity).toBe("warning");
      expect(issues[0]?.detail.message).toContain("No <script type=\"application/ld+json\">");
    });
  });
});
