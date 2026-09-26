const fs = require('fs');
let code = fs.readFileSync('packages/tasks/src/health-score/index.ts', 'utf8');

code = code.replace(/dimensions_hash: i === 0 \? "none" \: \`none_\$\{i\}\`\, \/\/ Ensure unique for bulk upsert/, 'dimensions_hash: "none",');

fs.writeFileSync('packages/tasks/src/health-score/index.ts', code);
