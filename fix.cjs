const fs = require('fs');
let code = fs.readFileSync('packages/tasks/src/health-score/index.ts', 'utf8');
code = code.replace(/return \{\n           runId: input\.runId,\n           periodEnd,\n           scores: scoresToStore,\n           factors\n        \};\n      \},\n    \},\n  \],\n\};\n    \{\n      name: "store",/,
`return {
           runId: input.runId,
           periodEnd,
           scores: scoresToStore,
           factors
        };
      },
    },
    {
      name: "store",`);
code += `  ],
};
`;
fs.writeFileSync('packages/tasks/src/health-score/index.ts', code);
