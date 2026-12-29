import fs from "node:fs";
import { execFileSync } from "node:child_process";

const sourceRoot = "ops/alexa-addon/assets";
const targetRoot = "docs/alexa";
const iconSizes = ["72x72", "64x64", "88x88", "126x126", "180x180", "241x241"];

fs.mkdirSync(targetRoot, { recursive: true });
for (const size of iconSizes) {
  fs.copyFileSync(`${sourceRoot}/icon-${size}.png`, `${targetRoot}/icon-${size}.png`);
}
fs.copyFileSync(`${sourceRoot}/carousel-600x900.png`, `${targetRoot}/carousel-600x900.png`);

const manifest = JSON.parse(
  fs.readFileSync("ops/alexa-addon/addon-package/addon.json", "utf8")
);
const enUs = manifest.storeListing.locales["en-US"];
if (enUs.name.value.length > 30) throw new Error("Alexa add-on name exceeds 30 characters.");
if (enUs.shortDescription.length > 123) throw new Error("Alexa short description exceeds 123 characters.");
if (enUs.fullDescription.length > 4000) throw new Error("Alexa full description exceeds 4000 characters.");
if (enUs.examplePhrases.length < 3 || enUs.examplePhrases.length > 4 ||
    enUs.examplePhrases.some(phrase => phrase.length > 200)) {
  throw new Error("Alexa example phrases are invalid.");
}

for (const entry of [...enUs.mediaAssets.icons.light, ...enUs.mediaAssets.carouselImages]) {
  const file = new URL(entry.uri).pathname.split("/").pop();
  const dimensions = execFileSync("sips", ["-g", "pixelWidth", "-g", "pixelHeight", `${targetRoot}/${file}`], {
    encoding: "utf8"
  });
  const [width, height] = entry.size.split("x").map(Number);
  if (!dimensions.includes(`pixelWidth: ${width}`) ||
      !dimensions.includes(`pixelHeight: ${height}`)) {
    throw new Error(`${file} does not match ${entry.size}.`);
  }
}

console.log("Built and validated Alexa add-on media assets.");
