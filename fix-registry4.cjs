const fs = require('fs');
let regContent = fs.readFileSync('apps/runner/src/registry.ts', 'utf8');

if (!regContent.includes('"health-score": {')) {
    const blockToInsert = `    "health-score": {
      module: healthScoreTask,
      prepareInput: async (_trx, _tenantId, runId) => {
        return { runId, ...previousMonthRange() };
      },
    },`;

    // find the start of the return object in createDefaultRegistry
    regContent = regContent.replace(/export function createDefaultRegistry\(\)\: TaskRegistry \{[\s\n]*return \{/, (match) => {
        return match + '\n' + blockToInsert;
    });
    fs.writeFileSync('apps/runner/src/registry.ts', regContent);
}
