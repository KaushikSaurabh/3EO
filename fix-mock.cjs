const fs = require('fs');
let content = fs.readFileSync('packages/tasks/src/health-score/index.test.ts', 'utf8');

// replace the entire values mock
content = content.replace(/values: vi\.fn\(\(vals\) => \{[\s\S]*?\}\),\n      updateTable:/,
`values: vi.fn((vals) => {
        return {
          onConflict: vi.fn(() => ({
            columns: vi.fn(() => ({
              doUpdateSet: vi.fn(() => ({
                execute: async () => {
                  insertedMetrics.push(vals);
                }
              }))
            }))
          })),
          execute: async () => {
            insertedFindings.push(vals);
          }
        };
      }),
      updateTable:`);

fs.writeFileSync('packages/tasks/src/health-score/index.test.ts', content);
