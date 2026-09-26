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

  for (const persona of personas) {
    const systemInstruction = `You are rewriting a search prompt from the perspective of a specific persona.
Persona: ${persona}
Original Prompt: "${prompt}"

Rewrite the original prompt exactly as this persona would naturally phrase it when searching or asking an AI.
Do NOT include any em-dashes (\`—\`). Do NOT include AI-writing tells (e.g., delve, tapestry, testament to, underscore, pivotal, etc.).
Return ONLY the rewritten prompt as plain text without quotes, introductory text, or explanations.`;

    const draftResult = await llm.draftWithLintGate(systemInstruction);

    let variant = draftResult.content.trim();

    // Remove surrounding quotes if the LLM happened to include them despite instructions
    if ((variant.startsWith('"') && variant.endsWith('"')) || (variant.startsWith("'") && variant.endsWith("'"))) {
      variant = variant.slice(1, -1).trim();
    }

    results.push({
      persona,
      variant,
    });
  }

  return results;
}
