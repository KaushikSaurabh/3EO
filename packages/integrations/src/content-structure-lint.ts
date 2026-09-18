export interface ContentStructureLintResult {
  passed: boolean;
  violations: string[];
  warnings: string[];
}

// The prompt TELLS the LLM to omit hero/author and to only use real GSC
// queries in faq[] - this checks it actually did, instead of trusting
// instruction-following alone. Mirrors this repo's own "assert it in code,
// don't just intend it" rule (CONTENT_STANDARDS.md), already applied to the
// em-dash check - hero/author fabrication is a worse violation than a
// banned word, so it gets the same real enforcement, not less.
export function validateNoFabrication(
  parsed: Record<string, unknown>,
  allowedFaqQuestions: string[]
): string[] {
  const violations: string[] = [];

  if (parsed.hero !== undefined) {
    violations.push("Output includes a 'hero' field - this must be omitted entirely, never populated or placeholder-filled.");
  }
  if (parsed.author !== undefined) {
    violations.push("Output includes an 'author' field - this must be omitted entirely, never populated or placeholder-filled.");
  }

  const faq = Array.isArray(parsed.faq) ? parsed.faq : [];
  if (faq.length > 0) {
    const normalize = (s: string) => s.replace(/^Q:\s*/i, "").trim().toLowerCase();
    const allowedSet = new Set(allowedFaqQuestions.map(normalize));
    for (const item of faq) {
      const q = item && typeof item === "object" ? (item as Record<string, unknown>).q : undefined;
      if (typeof q !== "string" || !allowedSet.has(normalize(q))) {
        violations.push(`FAQ question "${typeof q === "string" ? q : String(q)}" does not match any real GSC query provided - FAQ questions must never be invented.`);
      }
    }
  }

  return violations;
}

export function lintContentStructure(content: string): ContentStructureLintResult {
  const violations: string[] = [];
  const warnings: string[] = [];

  const lines = content.split('\n');

  let h1Count = 0;

  // Rules checking state
  let inFaq = false;
  let currentH2: string | null = null;
  let currentSectionWords = 0;
  let currentSectionParagraphs = 0;
  let currentParagraphWords = 0;
  let isConclusion = false;

  let totalBodyWords = 0;

  const sectionSummaries: { h2: string, words: number, paragraphs: number }[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();

    // Heading check
    const h1Match = line.match(/^#\s+(.+)$/);
    const h2Match = line.match(/^##\s+(.+)$/);
    const h3Match = line.match(/^###\s+(.+)$/);

    if (h1Match) {
      h1Count++;
    } else if (h2Match) {
      if (currentH2 !== null) {
        // Save previous section stats
        sectionSummaries.push({ h2: currentH2, words: currentSectionWords, paragraphs: currentSectionParagraphs });
      }

      currentH2 = h2Match[1].trim();
      currentSectionWords = 0;
      currentSectionParagraphs = 0;
      currentParagraphWords = 0;

      const isFaqHeading = currentH2.toLowerCase().replace(/[^a-z]/g, '').includes('faq') || currentH2.toLowerCase().replace(/[^a-z]/g, '').includes('frequentlyaskedquestions');
      inFaq = isFaqHeading;
      isConclusion = currentH2.toLowerCase().includes('conclusion');

      if (!isFaqHeading && !isConclusion && !currentH2.endsWith('?')) {
        violations.push(`H2 '${currentH2}' does not end in a question mark.`);
      }

      if (isFaqHeading && currentH2 !== 'Frequently Asked Questions') {
        violations.push(`FAQ H2 must be exactly "Frequently Asked Questions", found "${currentH2}".`);
      }
    } else if (h3Match) {
      const h3Text = h3Match[1].trim();
      if (inFaq) {
        if (!h3Text.startsWith('Q:')) {
          violations.push(`FAQ H3 '${h3Text}' does not start with 'Q:'.`);
        }
      }
    } else if (line.length > 0) {
      // It's a text line
      const words = line.split(/\s+/).filter(w => w.length > 0);
      const wordCount = words.length;
      totalBodyWords += wordCount;
      currentSectionWords += wordCount;
      currentParagraphWords += wordCount;

      // Check if it's the end of a paragraph (followed by empty line or EOF)
      const isEndOfParagraph = (i === lines.length - 1) || (lines[i+1].trim() === '');
      if (isEndOfParagraph) {
        if (currentParagraphWords > 0) {
          currentSectionParagraphs++;

          if (inFaq) {
             if (currentParagraphWords < 30 || currentParagraphWords > 50) {
               violations.push(`FAQ answer length is ${currentParagraphWords} words (must be 30-50 words).`);
             }
          }

          currentParagraphWords = 0;
        }
      }
    }
  }

  if (currentH2 !== null) {
    sectionSummaries.push({ h2: currentH2, words: currentSectionWords, paragraphs: currentSectionParagraphs });
  }

  if (h1Count !== 1) {
    violations.push(`Expected exactly 1 H1, found ${h1Count}.`);
  }

  // Section checks
  for (const sec of sectionSummaries) {
    const isFaq = sec.h2.toLowerCase().replace(/[^a-z]/g, '').includes('faq') || sec.h2.toLowerCase().replace(/[^a-z]/g, '').includes('frequentlyaskedquestions');
    const isConclusion = sec.h2.toLowerCase().includes('conclusion');

    if (isConclusion) {
      if (sec.paragraphs !== 1) {
        violations.push(`Conclusion has ${sec.paragraphs} paragraphs (must be single paragraph).`);
      }
      if (sec.words > 100) {
        violations.push(`Conclusion length is ${sec.words} words (must be <=100 words).`);
      }
    } else if (!isFaq) {
      if (sec.paragraphs < 2) {
        violations.push(`Section '${sec.h2}' has ${sec.paragraphs} paragraph(s) (must be >= 2).`);
      }
      if (sec.words < 120) {
        violations.push(`Section '${sec.h2}' length is ${sec.words} words (must be 120+ words).`);
      }
    }
  }

  // Length floor check
  if (totalBodyWords < 1800) {
    warnings.push(`Draft is ${totalBodyWords} words, which is below the 1800+ word target. This is acceptable if the topic is narrow.`);
  }

  return {
    passed: violations.length === 0,
    violations,
    warnings,
  };
}
