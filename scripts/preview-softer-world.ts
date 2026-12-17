import { exec } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { getSofterWorldData } from "../app/(app)/recipes/screens/softer-world/getData";
import {
	compositePreservedTextBoxes,
	detectTextBoxes,
} from "../lib/render/image-text-mask";
import type { RGB } from "../lib/trmnl/palette-colors";
import {
	type ColorDitheringMethod,
	type ColorMetric,
	PRESET_PALETTES,
	processColorDithering,
	type RGBColor,
} from "../utils/color-dither";

const args = process.argv.slice(2);
const isMatrix =
	args.includes("--matrix") || args.includes("--all") || args.length === 0;
const noOpen = args.includes("--no-open");

const preserveTextBoxes = !args.includes("--no-preserve-text");
const filteredArgs = args.filter((a) => !a.startsWith("--"));
const comicId =
	filteredArgs[0] && !Number.isNaN(Number(filteredArgs[0]))
		? Number(filteredArgs[0])
		: 1248;
const targetPalette = filteredArgs[2] || "inky-7";
const targetMetric = filteredArgs[3] || "ciede2000";

function resolveRgbPalette(paletteId: string): RGB[] {
	if (paletteId === "monochrome") {
		return [
			{ r: 0, g: 0, b: 0 },
			{ r: 255, g: 255, b: 255 },
		];
	}
	if (paletteId === "grayscale-4") {
		return [
			{ r: 0, g: 0, b: 0 },
			{ r: 85, g: 85, b: 85 },
			{ r: 170, g: 170, b: 170 },
			{ r: 255, g: 255, b: 255 },
		];
	}
	const preset =
		PRESET_PALETTES.find((p) => p.id === paletteId) ?? PRESET_PALETTES[0];
	return preset.colors.map(([r, g, b]) => ({ r, g, b }));
}

async function loadBufferFromSrc(src: string): Promise<Buffer> {
	if (src.startsWith("data:")) {
		const match = /^data:([^;,]+)?(;base64)?,(.*)$/.exec(src);
		if (match) {
			return match[2]
				? Buffer.from(match[3], "base64")
				: Buffer.from(decodeURIComponent(match[3]));
		}
	}
	const res = await fetch(src);
	return Buffer.from(await res.arrayBuffer());
}

async function ditherComicImage(
	src: string,
	method: ColorDitheringMethod,
	paletteId: string,
	colorMetric: ColorMetric,
): Promise<string> {
	const buf = await loadBufferFromSrc(src);
	const { data: rawData, info } = await sharp(buf)
		.ensureAlpha()
		.raw()
		.toBuffer({ resolveWithObject: true });

	let paletteColors: RGBColor[];
	if (paletteId === "monochrome") {
		paletteColors = [
			[0, 0, 0],
			[255, 255, 255],
		];
	} else if (paletteId === "grayscale-4") {
		paletteColors = [
			[0, 0, 0],
			[85, 85, 85],
			[170, 170, 170],
			[255, 255, 255],
		];
	} else {
		paletteColors =
			PRESET_PALETTES.find((p) => p.id === paletteId)?.colors ??
			PRESET_PALETTES[0].colors;
	}

	const dithered = processColorDithering(rawData, {
		width: info.width,
		height: info.height,
		palette: paletteColors,
		method,
		colorMetric,
	});

	const pngBuffer = await sharp(dithered, {
		raw: { width: info.width, height: info.height, channels: 4 },
	})
		.png()
		.toBuffer();

	return `data:image/png;base64,${pngBuffer.toString("base64")}`;
}

async function applyTextBoxPreservation({
	ditheredSrc,
	originalSrc,
	paletteId,
}: {
	ditheredSrc: string;
	originalSrc: string;
	paletteId: string;
}): Promise<string> {
	try {
		const [origBuf, ditherBuf] = await Promise.all([
			loadBufferFromSrc(originalSrc),
			loadBufferFromSrc(ditheredSrc),
		]);

		const { data: rawOrig, info } = await sharp(origBuf)
			.removeAlpha()
			.raw()
			.toBuffer({ resolveWithObject: true });

		const boxes = detectTextBoxes(rawOrig, info.width, info.height);
		if (boxes.length === 0) return ditheredSrc;

		const rawDithered = await sharp(ditherBuf).removeAlpha().raw().toBuffer();
		const paletteColors = resolveRgbPalette(paletteId);

		const composited = compositePreservedTextBoxes({
			ditheredData: rawDithered,
			originalData: rawOrig,
			width: info.width,
			boxes,
			paletteColors,
		});

		const pngBuffer = await sharp(composited, {
			raw: { width: info.width, height: info.height, channels: 3 },
		})
			.png()
			.toBuffer();

		return `data:image/png;base64,${pngBuffer.toString("base64")}`;
	} catch (err) {
		console.warn("[softer-world] Failed to apply preserveTextBoxes:", err);
		return ditheredSrc;
	}
}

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

	const baseData = await getSofterWorldData({ comicId });
	const originalImageUrl = baseData.imageUrl;

	const results = await Promise.all(
		ALGORITHMS.map(async (algo) => {
			if (algo.id === "none") {
				return { ...algo, data: { ...baseData } };
			}
			const ditheredUrl = await ditherComicImage(
				originalImageUrl,
				algo.id as ColorDitheringMethod,
				targetPalette,
				targetMetric as ColorMetric,
			);
			return { ...algo, data: { ...baseData, imageUrl: ditheredUrl } };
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

	const baseData = await getSofterWorldData({ comicId });
	const data = { ...baseData };
	if (selectedAlgo !== "none") {
		data.imageUrl = await ditherComicImage(
			baseData.imageUrl,
			selectedAlgo as ColorDitheringMethod,
			targetPalette,
			targetMetric as ColorMetric,
		);
	}
	const originalImageUrl = baseData.imageUrl;

	if (preserveTextBoxes && selectedAlgo !== "none" && originalImageUrl) {
		console.log(
			`[softer-world] Applying preserveTextBoxes to ${selectedAlgo} preview...`,
		);
		const preservedUrl = await applyTextBoxPreservation({
			ditheredSrc: data.imageUrl,
			originalSrc: originalImageUrl,
			paletteId: targetPalette,
		});
		data.imageUrl = preservedUrl;
	}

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
