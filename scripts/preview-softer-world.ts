import { exec } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import {
	getSofterWorldCachePath,
	readFromDiskCache,
	writeToDiskCache,
} from "../app/(app)/recipes/screens/softer-world/disk-cache";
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
const noOpen = args.includes("--no-open");
const preserveTextBoxes = !args.includes("--no-preserve-text");
const noCache = args.includes("--no-cache") || args.includes("--force");
const filteredArgs = args.filter((a) => !a.startsWith("--"));
const isMatrix =
	args.includes("--matrix") ||
	args.includes("--all") ||
	filteredArgs.length === 0;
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

async function loadBufferFromSrc(src: string, comicIdForCache?: number): Promise<Buffer> {
	if (src.startsWith("data:")) {
		const match = /^data:([^;,]+)?(;base64)?,(.*)$/.exec(src);
		if (match) {
			return match[2]
				? Buffer.from(match[3], "base64")
				: Buffer.from(decodeURIComponent(match[3]));
		}
	}

	if (comicIdForCache && !noCache) {
		const rawCachePath = getSofterWorldCachePath({
			comicId: comicIdForCache,
			prefix: "raw-comic",
			ext: "jpg",
		});
		const cached = await readFromDiskCache(rawCachePath);
		if (cached) {
			return cached;
		}
		const res = await fetch(src);
		const buf = Buffer.from(await res.arrayBuffer());
		await writeToDiskCache(rawCachePath, buf);
		return buf;
	}

	const res = await fetch(src);
	return Buffer.from(await res.arrayBuffer());
}

async function ditherComicImage(
	src: string,
	method: ColorDitheringMethod,
	paletteId: string,
	colorMetric: ColorMetric,
	comicIdForCache?: number,
): Promise<string> {
	if (comicIdForCache && !noCache) {
		const cachePath = getSofterWorldCachePath({
			comicId: comicIdForCache,
			algorithm: method,
			palette: paletteId,
			metric: colorMetric,
			preserveTextBoxes: false,
		});
		const cached = await readFromDiskCache(cachePath);
		if (cached) {
			return `data:image/png;base64,${cached.toString("base64")}`;
		}
	}

	const buf = await loadBufferFromSrc(src, comicIdForCache);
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

	if (comicIdForCache) {
		const cachePath = getSofterWorldCachePath({
			comicId: comicIdForCache,
			algorithm: method,
			palette: paletteId,
			metric: colorMetric,
			preserveTextBoxes: false,
		});
		await writeToDiskCache(cachePath, pngBuffer);
	}

	return `data:image/png;base64,${pngBuffer.toString("base64")}`;
}

async function applyTextBoxPreservation({
	ditheredSrc,
	originalSrc,
	paletteId,
	comicIdForCache,
	method,
	colorMetric,
}: {
	ditheredSrc: string;
	originalSrc: string;
	paletteId: string;
	comicIdForCache?: number;
	method?: string;
	colorMetric?: string;
}): Promise<string> {
	if (comicIdForCache && method && !noCache) {
		const cachePath = getSofterWorldCachePath({
			comicId: comicIdForCache,
			algorithm: method,
			palette: paletteId,
			metric: colorMetric,
			preserveTextBoxes: true,
		});
		const cached = await readFromDiskCache(cachePath);
		if (cached) {
			return `data:image/png;base64,${cached.toString("base64")}`;
		}
	}

	try {
		const [origBuf, ditherBuf] = await Promise.all([
			loadBufferFromSrc(originalSrc, comicIdForCache),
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

		if (comicIdForCache && method) {
			const cachePath = getSofterWorldCachePath({
				comicId: comicIdForCache,
				algorithm: method,
				palette: paletteId,
				metric: colorMetric,
				preserveTextBoxes: true,
			});
			await writeToDiskCache(cachePath, pngBuffer);
		}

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
				comicId,
			);
			return { ...algo, data: { ...baseData, imageUrl: ditheredUrl } };
		}),
	);

	if (preserveTextBoxes && originalImageUrl) {
		console.log(
			"[softer-world] Applying preserveTextBoxes to matrix results...",
		);
		await Promise.all(
			results.map(async (item) => {
				if (item.id !== "none") {
					const preservedUrl = await applyTextBoxPreservation({
						ditheredSrc: item.data.imageUrl,
						originalSrc: originalImageUrl,
						paletteId: targetPalette,
						comicIdForCache: comicId,
						method: item.id,
						colorMetric: targetMetric,
					});
					item.data = { ...item.data, imageUrl: preservedUrl };
				}
			}),
		);
	}

	previewCardsHtml = `
  <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 max-w-7xl w-full">
    ${results
			.map(
				(item) => `
      <div class="card-container bg-white rounded-lg shadow-xl overflow-hidden border border-neutral-700 flex flex-col justify-between text-black p-4" style="--reveal: 50%;">
        <div class="border-b border-black pb-2 mb-2 flex justify-between items-baseline">
          <span class="font-bold text-sm uppercase tracking-wider">${item.label}</span>
          <span class="text-xs text-neutral-500 font-mono">#${item.data.comicId}</span>
        </div>
        <div class="flex-1 flex items-center justify-center p-2 min-h-[220px] select-none">
          <div class="relative inline-flex items-center justify-center max-h-[240px] max-w-full">
            <img src="${item.data.imageUrl}" alt="${item.label}" class="max-h-[240px] max-w-full object-contain shadow-sm block" />
            ${
							item.id !== "none" && originalImageUrl
								? `
            <div class="overlay-original absolute inset-0 overflow-hidden flex items-center justify-center pointer-events-none">
              <img src="${originalImageUrl}" alt="Original" class="max-h-[240px] max-w-full object-contain block" />
            </div>
            <div class="split-divider absolute top-0 bottom-0 pointer-events-none" style="left: var(--reveal, 0%);">
              <div class="w-0.5 h-full bg-amber-500 shadow-[0_0_6px_rgba(245,158,11,0.9)]"></div>
            </div>
            `
								: ""
						}
          </div>
        </div>
        ${
					item.id === "none"
						? `
        <div class="px-2 py-2 bg-neutral-100/60 rounded border border-neutral-200/60 mb-2 text-center text-[11px] font-mono text-neutral-400">
          Base Reference
        </div>
        `
						: `
        <div class="px-2 py-1.5 bg-neutral-50 rounded border border-neutral-200 mb-2">
          <div class="flex justify-between items-center text-[10px] font-mono text-neutral-500 mb-1">
            <span>Dithered</span>
            <span class="font-bold text-neutral-700 font-sans text-xs reveal-indicator">50%</span>
            <span>Original</span>
          </div>
          <input
            type="range"
            min="0"
            max="100"
            value="50"
            class="card-slider w-full h-1.5 bg-neutral-200 rounded-lg appearance-none cursor-pointer accent-amber-500"
          />
        </div>
        `
				}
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
			comicId,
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
			comicIdForCache: comicId,
			method: selectedAlgo,
			colorMetric: targetMetric,
		});
		data.imageUrl = preservedUrl;
	}

	previewCardsHtml = `
  <div style="width: 800px; height: 480px;" class="card-container bg-white rounded shadow-2xl overflow-hidden border border-neutral-700" style="--reveal: 50%;">
    <div class="flex h-full w-full flex-col items-center justify-between bg-white p-4 text-black font-sans">
      <div class="flex w-full items-center justify-between border-b border-black pb-1 text-lg uppercase tracking-wider">
        <span class="font-bold">A Softer World (${selectedAlgo})</span>
        <span>#${data.comicId}</span>
      </div>

      <div class="relative flex flex-1 items-center justify-center p-2 w-full h-full select-none overflow-hidden">
        <div class="relative inline-flex items-center justify-center max-h-[80%] max-w-full">
          <img
            src="${data.imageUrl}"
            alt="A Softer World #${data.comicId}"
            class="max-h-full max-w-full object-contain block"
          />
          ${
						selectedAlgo !== "none" && originalImageUrl
							? `
          <div class="overlay-original absolute inset-0 overflow-hidden flex items-center justify-center pointer-events-none">
            <img src="${originalImageUrl}" alt="Original" class="max-h-full max-w-full object-contain block" />
          </div>
          <div class="split-divider absolute top-0 bottom-0 pointer-events-none" style="left: var(--reveal, 0%);">
            <div class="w-0.5 h-full bg-amber-500 shadow-[0_0_6px_rgba(245,158,11,0.9)]"></div>
          </div>
          `
							: ""
					}
        </div>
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
  <style>
    .mode-split .overlay-original {
      clip-path: inset(0 calc(100% - var(--reveal, 0%)) 0 0);
    }
    .mode-split .split-divider {
      display: block;
    }
    .mode-fade .overlay-original {
      opacity: var(--reveal-opacity, 0);
      clip-path: none;
    }
    .mode-fade .split-divider {
      display: none !important;
    }
  </style>
</head>
<body class="bg-neutral-900 flex flex-col items-center min-h-screen p-8 text-neutral-200 mode-split">
  <header class="mb-6 text-center max-w-xl w-full flex flex-col items-center">
    <h1 class="text-xl font-bold tracking-tight text-white mb-1">A Softer World &mdash; Dithering Comparison</h1>
    <p class="text-xs font-mono text-neutral-400 mb-4">Comic #${comicId} &bull; Target Palette: <span class="text-amber-400">${targetPalette}</span> &bull; Metric: <span class="text-amber-400">${targetMetric}</span> &bull; Text Preservation: <span class="${preserveTextBoxes ? "text-emerald-400 font-semibold" : "text-neutral-500"}">${preserveTextBoxes ? "Enabled" : "Off"}</span></p>

    <div class="bg-neutral-800 border border-neutral-700 rounded-lg p-3 w-full shadow-lg">
      <div class="flex justify-between items-center text-xs text-neutral-300 font-mono mb-1.5">
        <span class="flex items-center gap-1.5">
          <span class="w-2 h-2 rounded-full bg-amber-400"></span>
          <span>Reveal Original Image:</span>
        </span>
        <span id="master-reveal-label" class="font-bold text-amber-400">50%</span>
      </div>
      <div class="flex items-center gap-3">
        <span class="text-[11px] font-mono text-neutral-400">Dithered</span>
        <input
          id="master-slider"
          type="range"
          min="0"
          max="100"
          value="50"
          class="flex-1 h-2 bg-neutral-700 rounded-lg appearance-none cursor-pointer accent-amber-400"
        />
        <span class="text-[11px] font-mono text-neutral-400">Original</span>
      </div>
      <div class="flex justify-between items-center mt-2 pt-2 border-t border-neutral-700/60 text-[11px] text-neutral-400">
        <span>Reveal Style:</span>
        <div class="flex items-center gap-3">
          <label class="cursor-pointer flex items-center gap-1 text-neutral-300 hover:text-white">
            <input type="radio" name="reveal-mode" value="split" checked class="accent-amber-400" />
            <span>Split Wipe</span>
          </label>
          <label class="cursor-pointer flex items-center gap-1 text-neutral-300 hover:text-white">
            <input type="radio" name="reveal-mode" value="fade" class="accent-amber-400" />
            <span>Crossfade</span>
          </label>
        </div>
      </div>
      <div class="mt-2 text-center text-[10px] text-neutral-400 font-mono">
        Hold <kbd class="px-1 py-0.5 bg-neutral-700 rounded text-neutral-200">Space</kbd> or hover cards to peek 100% original
      </div>
    </div>
  </header>
  ${previewCardsHtml}

  <script>
    const modeRadios = document.querySelectorAll('input[name="reveal-mode"]');
    const masterSlider = document.getElementById('master-slider');
    const masterLabel = document.getElementById('master-reveal-label');
    const cardSliders = document.querySelectorAll('.card-slider');

    function updateCard(card, val) {
      card.style.setProperty('--reveal', val + '%');
      card.style.setProperty('--reveal-opacity', (val / 100).toString());
      const indicator = card.querySelector('.reveal-indicator');
      if (indicator) indicator.textContent = val + '%';
      const slider = card.querySelector('.card-slider');
      if (slider && slider.value !== String(val)) slider.value = val;
    }

    if (masterSlider) {
      masterSlider.addEventListener('input', (e) => {
        const val = Number(e.target.value);
        if (masterLabel) masterLabel.textContent = val + '%';
        document.querySelectorAll('.card-container').forEach(card => updateCard(card, val));
      });
    }

    cardSliders.forEach(slider => {
      slider.addEventListener('input', (e) => {
        const val = Number(e.target.value);
        const card = e.target.closest('.card-container');
        if (card) updateCard(card, val);
      });
    });

    modeRadios.forEach(radio => {
      radio.addEventListener('change', (e) => {
        document.body.classList.remove('mode-split', 'mode-fade');
        document.body.classList.add('mode-' + e.target.value);
      });
    });

    // Spacebar hold to peek 100% original
    let isPeeking = false;
    let prePeekVal = masterSlider ? Number(masterSlider.value) : 50;

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && !isPeeking && e.target.tagName !== 'INPUT') {
        e.preventDefault();
        isPeeking = true;
        prePeekVal = masterSlider ? Number(masterSlider.value) : 50;
        document.querySelectorAll('.card-container').forEach(card => updateCard(card, 100));
        if (masterLabel) masterLabel.textContent = '100% (Peeking Original)';
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space' && isPeeking) {
        e.preventDefault();
        isPeeking = false;
        document.querySelectorAll('.card-container').forEach(card => updateCard(card, prePeekVal));
        if (masterLabel) masterLabel.textContent = prePeekVal + '%';
      }
    });
  </script>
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
