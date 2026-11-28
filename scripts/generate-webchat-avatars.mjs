// Builds the webchat guest avatars in public/assets/img/webchat: every animal silhouette in
// src/assets/webchatAnimals on every background colour in src/assets/webchatAvatars.json.
// Run `npm run webchat:avatars` after changing either, and commit the output.
// Avatars must be real image URLs, because WidgetBot passes them on to Discord. The silhouettes
// are white, so each background colour needs at least 4.5:1 contrast against white.
// Uses the sharp package that Next.js installs for image optimisation.
import { mkdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const SIZE = 128;
const root = fileURLToPath(new URL("../", import.meta.url));
const sources = path.join(root, "src/assets/webchatAnimals");
const output = path.join(root, "public/assets/img/webchat");
const { animals, colors } = JSON.parse(
  await readFile(path.join(root, "src/assets/webchatAvatars.json"), "utf8"),
);

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
for (const animal of animals) {
  const silhouette = await readFile(path.join(sources, `${animal}.png`));
  for (const [name, background] of Object.entries(colors)) {
    await sharp({
      create: { width: SIZE, height: SIZE, channels: 3, background },
    })
      .composite([{ input: silhouette, gravity: "center" }])
      .png({ palette: true, compressionLevel: 9 })
      .toFile(path.join(output, `${animal}-${name}.png`));
  }
}
console.log(
  `Wrote ${animals.length * Object.keys(colors).length} avatars to ${path.relative(root, output)}`,
);
