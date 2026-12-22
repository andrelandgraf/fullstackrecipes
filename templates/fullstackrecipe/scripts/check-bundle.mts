// Fails when Effect ends up in the browser bundle. That happens when browser
// code imports a value, instead of a type, from shared/ or server/.
import { readdir, readFile } from "node:fs/promises";

const root = ".next/static";
const leaks: string[] = [];
for (const file of await readdir(root, { recursive: true })) {
  if (!file.endsWith(".js")) continue;
  if ((await readFile(`${root}/${file}`, "utf8")).includes("~effect/")) {
    leaks.push(file);
  }
}
if (leaks.length > 0) {
  console.error("Effect is in the browser bundle:", leaks.join(", "));
  process.exit(1);
}
console.log("The browser bundle has no Effect in it.");
