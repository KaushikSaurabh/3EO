import { createDb } from "../client.js";
import { bootstrapOwner } from "../bootstrap-owner.js";

// Usage: DATABASE_URL=... npm run db:bootstrap-owner -- --email you@x.com --org "Org Name" --brand "Brand Name" [--name "Your Name"]
function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function main() {
  const connectionString = process.env.DATABASE_URL;
  const email = arg("email"), orgName = arg("org"), brandName = arg("brand");
  if (!connectionString || !email || !orgName || !brandName) {
    console.error('Need DATABASE_URL and --email, --org, --brand (optional --name).');
    process.exit(2);
  }
  const db = createDb(connectionString);
  try {
    const result = await bootstrapOwner(db, { email, orgName, brandName, name: arg("name") });
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
