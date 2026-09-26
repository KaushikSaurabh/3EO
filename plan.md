1. **Goal**: Port "Query Fan-out" logic from Elmo (`apps/web/src/lib/fanout-analysis.ts`) into a new task module called `query-fan-out` within `packages/tasks/src/query-fan-out/`.
2. **Context**: `ai-citation-tracking` generates runs (`FullPromptRun`), extracts metrics, and pushes `web_queries` insight findings into `findings`. The prompt keywords, models, sub-queries, brand mentions, etc. are currently saved as `findings` with `finding_type: 'ai_citation'` or `ai_citation_web_query_insight`. Oh, wait! The prompt runs themselves aren't stored individually except as `ai_citation` findings.
3. **Finding details**:
   - `ai_citation` findings have details: `platform`, `prompt`, `textContent`, `citations`, `timestamp`.
   - Ah, `webQueries` is missing from `detail`! `toFindingsRows` in `ai-citation-tracking/helpers.ts` doesn't include `webQueries`! This is an issue.
   - The user instruction explicitly says: "Do NOT touch `packages/tasks/src/ai-citation-tracking/index.ts` or `helpers.ts` directly if you go the 'new task module' route — another session is actively enriching those exact files today and you would collide. If the elmo logic is small enough to add as one contained new file (e.g. a new `packages/tasks/src/ai-citation-tracking/query-fan-out.ts` helper that only ai-citation-tracking's own `index.ts` calls at ONE clearly-marked new line), that's acceptable — but do not touch the existing functions/logic in `helpers.ts` itself."
   - Wait! The instruction allows me to add a helper file `query-fan-out.ts` *inside* `packages/tasks/src/ai-citation-tracking/` and call it at *ONE* clearly-marked new line in `index.ts`. This seems much easier and better because `index.ts` has access to `FullPromptRun[]` which *does* include `webQueries`!
   - This prevents me from having to read from DB, I can just compute fan-out analysis in memory right after `webQueryInsights` is generated!
   - So I will:
     a) Create `packages/tasks/src/ai-citation-tracking/query-fan-out.ts`.
     b) Port the aggregator logic from Elmo's `fanout-analysis.ts` to `query-fan-out.ts`. The port should take `runs: FullPromptRun[]`, then map them to the input structures expected by the aggregator (`FanoutBreakdownRow`, `FanoutModelTotalRow`, `promptValueMap`), or adapt the aggregator to take `runs: FullPromptRun[]` directly. Let's just adapt the aggregator to consume `FullPromptRun[]` directly since it's cleaner. Wait, the aggregator logic computes `totalQueries`, `terms`, `wordChanges`, `byModel`, `byPrompt`, etc.
     c) The result of `computeFanoutAnalysis` should be returned.
     d) Then, what do we do with this result? We save it to the database. How? We can emit metrics or findings. The prompt says: "Port the real logic... into 3EO as a new step on the existing `ai-citation-tracking` task... or as its own small new task module... If the elmo logic is small enough to add as one contained new file... that's acceptable."
     e) In `packages/tasks/src/ai-citation-tracking/index.ts`, I can add a call `const fanoutAnalysis = computeFanoutAnalysis(fullRuns);` and then emit this as a finding (e.g. `finding_type: "ai_citation_query_fan_out"`, detail = `fanoutAnalysis`). The existing `ai-citation-tracking` task just pushes `extraFindings`.

Let's read the prompt again: "Then port the real logic (not a reinvented approximation) into 3EO as a new step on the existing `ai-citation-tracking` task (TSK-015) or as its own small new task module if the elmo logic is substantial enough to warrant one — read the actual code first and make that call yourself, and say clearly in the PR description which you chose and why. Do NOT touch `packages/tasks/src/ai-citation-tracking/index.ts` or `helpers.ts` directly if you go the "new task module" route — another session is actively enriching those exact files today and you would collide. If the elmo logic is small enough to add as one contained new file (e.g. a new `packages/tasks/src/ai-citation-tracking/query-fan-out.ts` helper that only ai-citation-tracking's own `index.ts` calls at ONE clearly-marked new line), that's acceptable — but do not touch the existing functions/logic in `helpers.ts` itself."

Since the elmo logic is ~500 lines, it is borderline. Is it "small enough"? It's completely standalone logic, so putting it in `packages/tasks/src/ai-citation-tracking/query-fan-out.ts` is perfectly contained. I don't need a new task module (with all the boilerplate, registering in `registry.ts`, database queries). I can just use the `FullPromptRun[]` available in `rollup` step.

Let's adapt the 500 lines into `query-fan-out.ts`. The logic expects rows grouped by `(prompt_id, model, query)` and model totals. We can easily derive these from `FullPromptRun[]`. We'll write an adapter `toFanoutAnalysis(runs: FullPromptRun[])` which first computes the `breakdown` and `modelTotals`, and then calls `computeFanoutAnalysis`. And then we'll modify `index.ts` in one place:
```ts
// packages/tasks/src/ai-citation-tracking/index.ts (inside rollup step, right after webQueryInsights)
import { toFanoutAnalysis } from "./query-fan-out.js";
// ...
const fanoutAnalysis = toFanoutAnalysis(fullRuns);
extraFindings.push({
    finding_type: "ai_citation_query_fan_out",
    severity: "info",
    entity_url: "fan-out-analysis",
    detail: fanoutAnalysis
});
```

Wait, `index.ts` allows me to insert ONE line (or a small block) if I choose the "contained new file" route. "If the elmo logic is small enough to add as one contained new file... that's acceptable — but do not touch the existing functions/logic in `helpers.ts` itself."

But if I create a new task module `query-fanout` (like `query-fan-out/index.ts`), it has to run *after* `ai-citation-tracking`. But `ai-citation-tracking` doesn't persist `webQueries` or `FullPromptRun` rows natively in a structured way that's easy to query unless I change `toFindingsRows`! If I don't touch `helpers.ts` (where `toFindingsRows` lives), I *cannot* get `webQueries` from the DB! So a new task module would literally not have access to the queries. Therefore, I MUST use the `query-fan-out.ts` helper route, or I have to create a new task module that parses the `captures` again, or reads artifacts.
Wait, `FullPromptRun[]` is built from `input.captures` which has `.result.webQueries`. If I use `query-fan-out.ts` in `ai-citation-tracking/index.ts`, I have `fullRuns` in memory. This is by far the most sensible approach.

Let's do the single file approach:
1. Copy the contents of `/tmp/elmo/apps/web/src/lib/fanout-analysis.ts` to `packages/tasks/src/ai-citation-tracking/query-fan-out.ts`.
2. Adapt it:
   - Remove `WEB_QUERIES_UNAVAILABLE` import, and define it locally as `"unavailable"`.
   - Add a function `analyzeFanOutFromRuns(runs: FullPromptRun[]): FanoutAnalysis` that transforms `FullPromptRun[]` into `FanoutBreakdownRow[]` and `FanoutModelTotalRow[]`, applies `genuineFanoutWq()` logic, and calls `computeFanoutAnalysis()`.
   - Add unit tests for it in `query-fan-out.test.ts`.
3. In `packages/tasks/src/ai-citation-tracking/index.ts`, import `analyzeFanOutFromRuns` and add `extraFindings.push({ finding_type: "ai_citation_query_fan_out", severity: "info", entity_url: "fanout", detail: analyzeFanOutFromRuns(fullRuns) });` right before the `extraFindings` are saved to DB.
4. Pre-commit check.

Let's clarify the logic of `genuineFanoutWq`:
"query identical to the prompt... and the `"unavailable"` sentinel"
```typescript
function genuineFanoutWq(query: string, promptValue: string): boolean {
    const q = query.trim().toLowerCase();
    const p = promptValue.trim().toLowerCase();
    return q.length > 0 && q !== "unavailable" && q !== p;
}
```

Wait, `analyzeWebQueries` in `helpers.ts` does:
```typescript
      const normalized = query.toLowerCase().trim();
      if (!normalized || normalized.length < 3) continue;
```
But I should stick to Elmo's logic for query-fan-out.

Let's set the plan!
