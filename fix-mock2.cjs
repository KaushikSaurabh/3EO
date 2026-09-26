const fs = require('fs');
let content = fs.readFileSync('packages/tasks/src/health-score/index.test.ts', 'utf8');

// replace the entire values mock again
content = content.replace(/values: vi\.fn\(\(vals\) => \{[\s\S]*?\}\),\n      updateTable:/,
`values: vi.fn((vals) => {
        const chain = {
          onConflict: () => chain,
          columns: () => chain,
          doUpdateSet: () => chain,
          execute: async () => {
             if (vals.finding_type === "health_score_factors") {
                insertedFindings.push(vals);
             } else {
                insertedMetrics.push(vals);
             }
          }
        };
        return chain;
      }),
      updateTable:`);

fs.writeFileSync('packages/tasks/src/health-score/index.test.ts', content);
