import { exec } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { getSofterWorldData } from "../app/(app)/recipes/screens/softer-world/getData";

const arg = process.argv[2];
const comicId = arg && !Number.isNaN(Number(arg)) ? Number(arg) : 1248;

const data = await getSofterWorldData({ comicId });

console.log(`[softer-world] Comic #${data.comicId}`);
console.log(`[softer-world] Image: ${data.imageUrl}`);
console.log(`[softer-world] Hover: "${data.hoverText}"`);

const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>A Softer World #${data.comicId}</title>
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-neutral-900 flex flex-col items-center justify-center min-h-screen p-6 text-neutral-200">
  <h1 class="text-sm font-mono text-neutral-400 mb-4">Recipe Preview: softer-world #${data.comicId} (800 &times; 480 TRMNL e-paper canvas)</h1>
  <div style="width: 800px; height: 480px;" class="bg-white rounded shadow-2xl overflow-hidden border border-neutral-700">
    <div class="flex h-full w-full flex-col items-center justify-between bg-white p-4 text-black font-sans">
      <div class="flex w-full items-center justify-between border-b border-black pb-1 text-lg uppercase tracking-wider">
        <span class="font-bold">A Softer World</span>
        <span>#${data.comicId}</span>
      </div>

      <div class="flex flex-1 items-center justify-center p-2">
        <img
          src="${data.imageUrl}"
          alt="A Softer World #${data.comicId}"
          class="max-h-[80%] max-w-full object-contain"
        />
      </div>

      ${data.hoverText
    ? `<div class="w-full border-t border-black pt-1 text-center text-lg italic">&ldquo;${data.hoverText}&rdquo;</div>`
    : ""
  }
    </div>
  </div>
</body>
</html>
`;

const outputPath = join(process.cwd(), "preview-softer-world.html");
writeFileSync(outputPath, html, "utf-8");
console.log(`[softer-world] HTML saved to ${outputPath}`);

function getOpenCommand(): string {
  if (process.platform === "darwin") return "open";
  if (process.platform === "win32") return "start";
  return "xdg-open";
}

if (!process.argv.includes("--no-open")) {
  const openCmd = getOpenCommand();
  exec(`${openCmd} "${outputPath}"`);
}
