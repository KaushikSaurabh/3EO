const fs = require('fs');

// 1. Export from tasks index
let idxContent = fs.readFileSync('packages/tasks/src/index.ts', 'utf8');
if (!idxContent.includes('export * from "./health-score/index.js"')) {
    idxContent += 'export * from "./health-score/index.js";\n';
    fs.writeFileSync('packages/tasks/src/index.ts', idxContent);
}

// 2. Register in apps/runner/src/registry.ts
let regContent = fs.readFileSync('apps/runner/src/registry.ts', 'utf8');

// Insert import if missing
if (!regContent.includes('healthScoreTask')) {
    regContent = regContent.replace(
        /import \{(.*?)\} from "@3eo\/tasks";/s,
        (match, group1) => {
            return 'import {' + group1 + '  healthScoreTask,\n} from "@3eo/tasks";';
        }
    );

    // Insert into tasks map
    const blockToInsert = `    "health-score": {
      module: healthScoreTask,
      prepareInput: async (_trx, _tenantId, runId) => {
        return { runId, ...previousMonthRange() };
      },
    },`;
    regContent = regContent.replace(/export function getAvailableTasks\(\)\: Record\<string\, RegisteredTask\> \{[\s\n]*return \{/, (match) => {
        return match + '\n' + blockToInsert;
    });

    fs.writeFileSync('apps/runner/src/registry.ts', regContent);
}
