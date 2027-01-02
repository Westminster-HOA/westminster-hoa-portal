import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const mediaDirectory = path.join(root, "docs", "assets", "images", "cms");
const maximumBytes = 2 * 1024 * 1024;

export function validateCmsMedia(directory = mediaDirectory) {
  const errors = [];
  if (!fs.existsSync(directory)) {
    return errors;
  }
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isFile() || entry.name.startsWith(".")) continue;
    const file = path.join(directory, entry.name);
    const extension = path.extname(entry.name).toLowerCase();
    if (extension !== ".webp") {
      errors.push(`${entry.name}: upload site images as WebP.`);
    }
    if (fs.statSync(file).size > maximumBytes) {
      errors.push(`${entry.name}: image must be 2 MB or smaller.`);
    }
  }
  return errors;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const errors = validateCmsMedia();
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exitCode = 1;
  } else {
    console.log("CMS media validation passed.");
  }
}
