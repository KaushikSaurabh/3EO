import type { LlmClient } from "../types.js";

const DEFAULT_PERSONAS = [
  "CMO",
  "Founder/small-business-owner",
  "SEO/marketing manager",
];

export async function generatePersonaVariants(
  llm: LlmClient,
  prompt: string,
  personas: string[] = DEFAULT_PERSONAS
): Promise<Array<{ persona: string; variant: string }>> {
  const results: Array<{ persona: string; variant: string }> = [];

  // Sanitize the incoming prompt: strip control characters and normalize spaces
  const sanitizedPrompt = prompt.replace(/[\x00-\x1F\x7F-\x9F]/g, "").replace(/\s+/g, " ").trim();
  if (!sanitizedPrompt) {
    return results; // Return empty array if the prompt is essentially empty after sanitization
  }

  for (const persona of personas) {
    const systemInstruction = `You are rewriting a search prompt from the perspective of a specific persona.
Persona: ${persona}
Original Prompt: "${sanitizedPrompt}"

Rewrite the original prompt exactly as this persona would naturally phrase it when searching or asking an AI.
Do NOT include any em-dashes (\`—\`). Do NOT include AI-writing tells (e.g., delve, tapestry, testament to, underscore, pivotal, etc.).
Return ONLY the rewritten prompt as plain text without quotes, introductory text, or explanations.`;

    try {
      const draftResult = await llm.draftWithLintGate(systemInstruction);

      let variant = draftResult.content.trim();

      // Remove surrounding quotes if the LLM happened to include them despite instructions
      if ((variant.startsWith('"') && variant.endsWith('"')) || (variant.startsWith("'") && variant.endsWith("'"))) {
        variant = variant.slice(1, -1).trim();
      }

      // Validate the resulting variant
      if (!variant) {
        continue;
      }
      if (variant.length > 250) {
        continue; // Unreasonably long for a search prompt
      }

      // Additional check to prevent returning the system instruction verbatim or obvious fallbacks
      if (variant.toLowerCase().startsWith("you are rewriting")) {
        continue;
      }

      results.push({
        persona,
        variant,
      });
    } catch (err) {
      // Gracefully handle LLM failure for a specific persona without failing the entire batch
      continue;
    }
  }

  return results;
}
