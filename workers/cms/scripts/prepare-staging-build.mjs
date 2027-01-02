import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const workerRoot = fileURLToPath(new URL("../", import.meta.url));
const generatedConfig = path.join(workerRoot, "dist/worker/wrangler.json");
const stagingOutput = path.join(workerRoot, "dist/worker/wrangler.staging.json");

const generated = JSON.parse(fs.readFileSync(generatedConfig, "utf8"));
generated.name = "westminster-hoa-cms-staging";
generated.routes = [];
generated.d1_databases = generated.d1_databases.map(binding => ({
  ...binding,
  database_name: "westminster-hoa-pagescms-staging",
  database_id: "650de440-3b86-469b-a11e-8b47aa1dd8bc"
}));
generated.vars = {
  ...generated.vars,
  BETTER_AUTH_URL: "https://westminster-hoa-cms-staging.westminster-hoa.workers.dev",
  PAGESCMS_MEDIA_MAX_BYTES: "2097152",
  ADMIN_EMAILS: "webmaster@westminsterhoa.com"
};
generated.workers_dev = true;

fs.writeFileSync(stagingOutput, JSON.stringify(generated, null, 2));
console.log(stagingOutput);
