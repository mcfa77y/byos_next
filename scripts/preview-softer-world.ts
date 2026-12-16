import { exec } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { getSofterWorldData } from "../app/(app)/recipes/screens/softer-world/getData";
import { paramsSchema } from "../app/(app)/recipes/screens/softer-world/schema";

const args = process.argv.slice(2);
const isMatrix =
	args.includes("--matrix") || args.includes("--all") || args.length === 0;
const noOpen = args.includes("--no-open");

const filteredArgs = args.filter((a) => !a.startsWith("--"));
const comicId =
	filteredArgs[0] && !Number.isNaN(Number(filteredArgs[0]))
		? Number(filteredArgs[0])
		: 1248;
const targetPalette = filteredArgs[2] || "inky-7";
const targetMetric = filteredArgs[3] || "ciede2000";

const ALGORITHMS = [
	{ id: "none", label: "Original (No Dither)" },
	{ id: "floydSteinberg", label: "Floyd-Steinberg (Error Diffusion)" },
	{ id: "atkinson", label: "Atkinson (Retro Classic)" },
	{ id: "stucki", label: "Stucki (Crisp Edges)" },
	{ id: "sierra", label: "Sierra Lite (Balanced)" },
	{ id: "burkes", label: "Burkes (Smooth Diffusion)" },
	{ id: "bayer", label: "Bayer Matrix (Ordered)" },
	{ id: "threshold", label: "Nearest (Threshold)" },
] as const;

let previewCardsHtml = "";

if (isMatrix) {
	console.log(
		`[softer-world] Generating comparison matrix for Comic #${comicId} (Palette: ${targetPalette}, Metric: ${targetMetric})...`,
	);

	const results = await Promise.all(
		ALGORITHMS.map(async (algo) => {
			const parsed = paramsSchema.parse({
				comicId,
				ditherAlgorithm: algo.id,
				palette: algo.id === "none" ? "none" : targetPalette,
				colorMetric: targetMetric,
			});
			const data = await getSofterWorldData(parsed);
			return { ...algo, data };
		}),
	);

	previewCardsHtml = `
  <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 max-w-7xl w-full">
    ${results
			.map(
				(item) => `
      <div class="bg-white rounded-lg shadow-xl overflow-hidden border border-neutral-700 flex flex-col justify-between text-black p-4">
        <div class="border-b border-black pb-2 mb-2 flex justify-between items-baseline">
          <span class="font-bold text-sm uppercase tracking-wider">${item.label}</span>
          <span class="text-xs text-neutral-500 font-mono">#${item.data.comicId}</span>
        </div>
        <div class="flex-1 flex items-center justify-center p-2 min-h-[220px]">
          <img src="${item.data.imageUrl}" alt="${item.label}" class="max-h-[240px] max-w-full object-contain shadow-sm" />
        </div>
        <div class="border-t border-neutral-200 pt-2 text-xs italic text-center text-neutral-700">
          &ldquo;${item.data.hoverText}&rdquo;
        </div>
      </div>
    `,
			)
			.join("")}
  </div>
  `;
} else {
	const selectedAlgo = filteredArgs[1] || "floydSteinberg";
	console.log(
		`[softer-world] Generating preview for Comic #${comicId} using ${selectedAlgo} (${targetPalette})...`,
	);

	const parsed = paramsSchema.parse({
		comicId,
		ditherAlgorithm: selectedAlgo,
		palette: selectedAlgo === "none" ? "none" : targetPalette,
		colorMetric: targetMetric,
	});
	const data = await getSofterWorldData(parsed);

	previewCardsHtml = `
  <div style="width: 800px; height: 480px;" class="bg-white rounded shadow-2xl overflow-hidden border border-neutral-700">
    <div class="flex h-full w-full flex-col items-center justify-between bg-white p-4 text-black font-sans">
      <div class="flex w-full items-center justify-between border-b border-black pb-1 text-lg uppercase tracking-wider">
        <span class="font-bold">A Softer World (${selectedAlgo})</span>
        <span>#${data.comicId}</span>
      </div>

      <div class="flex flex-1 items-center justify-center p-2">
        <img
          src="${data.imageUrl}"
          alt="A Softer World #${data.comicId}"
          class="max-h-[80%] max-w-full object-contain"
        />
      </div>

      ${
				data.hoverText
					? `<div class="w-full border-t border-black pt-1 text-center text-lg italic">&ldquo;${data.hoverText}&rdquo;</div>`
					: ""
			}
    </div>
  </div>
  `;
}

const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>A Softer World Dithering Comparison #${comicId}</title>
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-neutral-900 flex flex-col items-center min-h-screen p-8 text-neutral-200">
  <header class="mb-6 text-center">
    <h1 class="text-xl font-bold tracking-tight text-white mb-1">A Softer World &mdash; Dithering Comparison Matrix</h1>
    <p class="text-xs font-mono text-neutral-400">Comic #${comicId} &bull; Target Palette: <span class="text-amber-400">${targetPalette}</span> &bull; Metric: <span class="text-amber-400">${targetMetric}</span></p>
  </header>
  ${previewCardsHtml}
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

if (!noOpen) {
	const openCmd = getOpenCommand();
	exec(`${openCmd} "${outputPath}"`);
}
