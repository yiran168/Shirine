import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const directory = fileURLToPath(new URL("../client/src/components/atoms/", import.meta.url));

export function checkManifest(atoms, files) {
  const components = new Set(files.map(file => file.replaceAll("\\", "/")).filter(file => /\.(astro|svelte)$/.test(file)));
  const seen = new Set();
  const names = new Set();
  const errors = [];
  for (const atom of atoms) {
    if (!atom || typeof atom.file !== "string") {
      errors.push("Manifest entry has no file");
      continue;
    }
    if (!components.has(atom.file)) errors.push(`Missing component file: ${atom.file}`);
    if (seen.has(atom.file)) errors.push(`Duplicate component file: ${atom.file}`);
    if (names.has(atom.name)) errors.push(`Duplicate component name: ${atom.name}`);
    if (!atom.name || !atom.category || !atom.source || !["A", "B", "C", "watch"].includes(atom.tier) || typeof atom.landed !== "boolean") {
      errors.push(`Incomplete component metadata: ${atom.file}`);
    }
    seen.add(atom.file);
    names.add(atom.name);
  }
  for (const file of components) if (!seen.has(file)) errors.push(`Unlisted component: ${file}`);
  return errors;
}

export function checkProjectManifest() {
  const { atoms } = JSON.parse(fs.readFileSync(path.join(directory, "manifest.json"), "utf8"));
  const errors = checkManifest(atoms, fs.readdirSync(directory, { recursive: true }));
  if (errors.length) throw new Error(errors.join("\n"));
  return atoms.length;
}

if (import.meta.main) console.log(`Verified ${checkProjectManifest()} components.`);
