import * as iq from "image-q";

export type RGBColor = [number, number, number];

export interface ColorPalette {
	id: string;
	name: string;
	description: string;
	colors: RGBColor[];
}

// Convert hex string (#RRGGBB or #RGB) to RGB tuple
export function hexToRgb(hex: string): RGBColor | null {
	const cleaned = hex.trim().replace(/^#/, "");
	if (cleaned.length === 3) {
		const r = Number.parseInt(cleaned[0] + cleaned[0], 16);
		const g = Number.parseInt(cleaned[1] + cleaned[1], 16);
		const b = Number.parseInt(cleaned[2] + cleaned[2], 16);
		if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
		return [r, g, b];
	}
	if (cleaned.length === 6) {
		const r = Number.parseInt(cleaned.slice(0, 2), 16);
		const g = Number.parseInt(cleaned.slice(2, 4), 16);
		const b = Number.parseInt(cleaned.slice(4, 6), 16);
		if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
		return [r, g, b];
	}
	return null;
}

function toHexByte(n: number): string {
	return Math.max(0, Math.min(255, Math.round(n)))
		.toString(16)
		.padStart(2, "0")
		.toUpperCase();
}

export function rgbToHex([r, g, b]: RGBColor): string {
	return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

export const PRESET_PALETTES: ColorPalette[] = [
	{
		id: "inky-7",
		name: "Inky Impression 7-Color (ACeP)",
		description:
			"7-color e-ink (Black, White, Green, Blue, Red, Yellow, Orange)",
		colors: [
			[0, 0, 0], // Black
			[255, 255, 255], // White
			[0, 255, 0], // Green
			[0, 0, 255], // Blue
			[255, 0, 0], // Red
			[255, 255, 0], // Yellow
			[255, 128, 0], // Orange
		],
	},
	{
		id: "spectra-6",
		name: "Spectra 6 e-ink",
		description: "6-color e-ink (Black, White, Yellow, Red, Blue, Green)",
		colors: [
			[0, 0, 0], // Black
			[255, 255, 255], // White
			[255, 255, 0], // Yellow
			[255, 0, 0], // Red
			[0, 0, 255], // Blue
			[0, 180, 0], // Green
		],
	},
	{
		id: "pico-8",
		name: "PICO-8",
		description: "16-color fantasy console palette",
		colors: [
			[0, 0, 0],
			[29, 43, 83],
			[126, 37, 83],
			[0, 135, 81],
			[171, 82, 54],
			[95, 87, 79],
			[194, 195, 199],
			[255, 241, 232],
			[255, 0, 77],
			[255, 163, 0],
			[255, 236, 39],
			[0, 228, 54],
			[41, 173, 255],
			[131, 118, 156],
			[255, 119, 168],
			[255, 204, 170],
		],
	},
	{
		id: "cga-mode1",
		name: "CGA Mode 1 (High)",
		description: "Classic 4-color PC CGA palette (Black, Cyan, Magenta, White)",
		colors: [
			[0, 0, 0],
			[85, 255, 255],
			[255, 85, 255],
			[255, 255, 255],
		],
	},
	{
		id: "gameboy-classic",
		name: "Game Boy Classic",
		description: "4-shade original green LCD handheld palette",
		colors: [
			[15, 56, 15],
			[48, 98, 48],
			[139, 172, 15],
			[155, 188, 15],
		],
	},
	{
		id: "c64",
		name: "Commodore 64",
		description: "16-color classic microcomputer palette",
		colors: [
			[0, 0, 0],
			[255, 255, 255],
			[136, 0, 0],
			[170, 255, 238],
			[204, 68, 204],
			[0, 204, 85],
			[0, 0, 170],
			[238, 238, 119],
			[221, 136, 85],
			[102, 68, 0],
			[255, 119, 119],
			[51, 51, 51],
			[119, 119, 119],
			[170, 255, 102],
			[0, 136, 255],
			[187, 187, 187],
		],
	},
];

// Retained for backward compatibility
export type LabColor = [number, number, number];

function labF(t: number): number {
	return t > 0.00885645 ? Math.cbrt(t) : 7.787037 * t + 16 / 116;
}

export function rgbToLab(r: number, g: number, b: number): LabColor {
	let rLinear = r / 255;
	let gLinear = g / 255;
	let bLinear = b / 255;

	rLinear =
		rLinear > 0.04045 ? ((rLinear + 0.055) / 1.055) ** 2.4 : rLinear / 12.92;
	gLinear =
		gLinear > 0.04045 ? ((gLinear + 0.055) / 1.055) ** 2.4 : gLinear / 12.92;
	bLinear =
		bLinear > 0.04045 ? ((bLinear + 0.055) / 1.055) ** 2.4 : bLinear / 12.92;

	const x = rLinear * 0.4124564 + gLinear * 0.3575761 + bLinear * 0.1804375;
	const y = rLinear * 0.2126729 + gLinear * 0.7151522 + bLinear * 0.072175;
	const z = rLinear * 0.0193339 + gLinear * 0.119192 + bLinear * 0.9503041;

	const xN = x / 0.95047;
	const yN = y / 1.0;
	const zN = z / 1.08883;

	const fx = labF(xN);
	const fy = labF(yN);
	const fz = labF(zN);

	const L = 116 * fy - 16;
	const a = 500 * (fx - fy);
	const bCoord = 200 * (fy - fz);

	return [L, a, bCoord];
}

export function deltaE(lab1: LabColor, lab2: LabColor): number {
	const dL = lab1[0] - lab2[0];
	const da = lab1[1] - lab2[1];
	const db = lab1[2] - lab2[2];
	return dL * dL + da * da + db * db;
}

export type ColorMetric =
	| "ciede2000"
	| "euclidean_bt709"
	| "cie94"
	| "manhattan"
	// Backwards-compatible aliases
	| "cielab"
	| "rgb";

const distanceCalculators: Record<
	string,
	iq.distance.AbstractDistanceCalculator
> = {
	ciede2000: new iq.distance.CIEDE2000(),
	cielab: new iq.distance.CIEDE2000(),
	euclidean_bt709: new iq.distance.EuclideanBT709(),
	euclidean: new iq.distance.EuclideanBT709(),
	rgb: new iq.distance.EuclideanBT709(),
	cie94: new iq.distance.CIE94GraphicArts(),
	manhattan: new iq.distance.Manhattan(),
};

export function getDistanceCalculator(
	metric: ColorMetric = "ciede2000",
): iq.distance.AbstractDistanceCalculator {
	return distanceCalculators[metric] ?? distanceCalculators.ciede2000;
}

export function mapColorMetricToIq(
	metric: ColorMetric = "ciede2000",
): "ciede2000" | "euclidean-bt709" | "cie94-graphic-arts" | "manhattan" {
	switch (metric) {
		case "euclidean_bt709":
		case "rgb":
			return "euclidean-bt709";
		case "cie94":
			return "cie94-graphic-arts";
		case "manhattan":
			return "manhattan";
		default:
			return "ciede2000";
	}
}

const paletteCache = new WeakMap<RGBColor[], iq.utils.Palette>();

export function getOrCreateIqPalette(palette: RGBColor[]): iq.utils.Palette {
	let iqPalette = paletteCache.get(palette);
	if (!iqPalette) {
		iqPalette = new iq.utils.Palette();
		for (const [r, g, b] of palette) {
			iqPalette.add(iq.utils.Point.createByRGBA(r, g, b, 255));
		}
		paletteCache.set(palette, iqPalette);
	}
	return iqPalette;
}

export function findNearestColor(
	r: number,
	g: number,
	b: number,
	palette: RGBColor[],
	_paletteLab?: LabColor[],
	cache?: Map<number, RGBColor>,
	colorMetric: ColorMetric = "ciede2000",
): RGBColor {
	const clampedR = Math.max(0, Math.min(255, Math.round(r)));
	const clampedG = Math.max(0, Math.min(255, Math.round(g)));
	const clampedB = Math.max(0, Math.min(255, Math.round(b)));

	const key = (clampedR << 16) | (clampedG << 8) | clampedB;
	const cached = cache?.get(key);
	if (cached) {
		return cached;
	}

	const iqPal = getOrCreateIqPalette(palette);
	const distanceCalculator = getDistanceCalculator(colorMetric);
	const targetPoint = iq.utils.Point.createByRGBA(
		clampedR,
		clampedG,
		clampedB,
		255,
	);
	const nearest = iqPal.getNearestColor(distanceCalculator, targetPoint);
	const bestColor: RGBColor = [nearest.r, nearest.g, nearest.b];

	cache?.set(key, bestColor);
	return bestColor;
}

export type ColorDitheringMethod =
	| "threshold"
	| "floydSteinberg"
	| "atkinson"
	| "stucki"
	| "sierra"
	| "burkes"
	| "bayer";

export interface ColorDitherOptions {
	width: number;
	height: number;
	palette: RGBColor[];
	method: ColorDitheringMethod;
	colorMetric?: ColorMetric; // default "ciede2000"
	diffusionStrength?: number; // 0 to 1 (default: 1)
	bayerPatternSize?: 2 | 4 | 8; // default 4
	serpentine?: boolean; // default true
}

const BAYER_MATRICES = {
	2: [
		[0, 2],
		[3, 1],
	],
	4: [
		[0, 8, 2, 10],
		[12, 4, 14, 6],
		[3, 11, 1, 9],
		[15, 7, 13, 5],
	],
	8: [
		[0, 32, 8, 40, 2, 34, 10, 42],
		[48, 16, 56, 24, 50, 18, 58, 26],
		[12, 44, 4, 36, 14, 46, 6, 38],
		[60, 28, 52, 20, 62, 30, 54, 22],
		[3, 35, 11, 43, 1, 33, 9, 41],
		[51, 19, 59, 27, 49, 17, 57, 25],
		[15, 47, 7, 39, 13, 45, 5, 37],
		[63, 31, 55, 23, 61, 29, 53, 21],
	],
};

function ditherBayer(
	rgbaData: Uint8ClampedArray | Uint8Array,
	options: ColorDitherOptions,
	cache: Map<number, RGBColor>,
): Uint8ClampedArray {
	const {
		width,
		height,
		palette,
		bayerPatternSize = 4,
		colorMetric = "ciede2000",
		diffusionStrength = 1,
	} = options;
	const output = new Uint8ClampedArray(rgbaData.length);
	const size = bayerPatternSize;
	const matrix = BAYER_MATRICES[size] ?? BAYER_MATRICES[4];
	const maxVal = size * size;
	const strengthFactor = Math.max(0, Math.min(1, diffusionStrength));

	for (let y = 0; y < height; y++) {
		const row = matrix[y % size];
		for (let x = 0; x < width; x++) {
			const offset = (y * width + x) * 4;
			const cell = row ? (row[x % size] ?? 0) : 0;
			const threshold = (cell / maxVal - 0.5) * 64 * strengthFactor;

			const r = Math.max(0, Math.min(255, (rgbaData[offset] ?? 0) + threshold));
			const g = Math.max(
				0,
				Math.min(255, (rgbaData[offset + 1] ?? 0) + threshold),
			);
			const b = Math.max(
				0,
				Math.min(255, (rgbaData[offset + 2] ?? 0) + threshold),
			);

			const match = findNearestColor(
				r,
				g,
				b,
				palette,
				undefined,
				cache,
				colorMetric,
			);
			output[offset] = match[0];
			output[offset + 1] = match[1];
			output[offset + 2] = match[2];
			output[offset + 3] = 255;
		}
	}
	return output;
}

function resolveKernel(
	method: ColorDitheringMethod,
): iq.image.ErrorDiffusionArrayKernel {
	switch (method) {
		case "atkinson":
			return iq.image.ErrorDiffusionArrayKernel.Atkinson;
		case "stucki":
			return iq.image.ErrorDiffusionArrayKernel.Stucki;
		case "sierra":
			return iq.image.ErrorDiffusionArrayKernel.SierraLite;
		case "burkes":
			return iq.image.ErrorDiffusionArrayKernel.Burkes;
		default:
			return iq.image.ErrorDiffusionArrayKernel.FloydSteinberg;
	}
}

export function extractPaletteFromImage(
	rgbaData: Uint8ClampedArray | Uint8Array,
	width: number,
	height: number,
	colors = 8,
	colorMetric: ColorMetric = "ciede2000",
): RGBColor[] {
	const uint8 =
		rgbaData instanceof Uint8Array
			? rgbaData
			: new Uint8Array(
					rgbaData.buffer,
					rgbaData.byteOffset,
					rgbaData.byteLength,
				);
	const inPoint = iq.utils.PointContainer.fromUint8Array(uint8, width, height);
	const palette = iq.buildPaletteSync([inPoint], {
		colors,
		paletteQuantization: "wuquant",
		colorDistanceFormula: mapColorMetricToIq(colorMetric),
	});

	const points = palette.getPointContainer().getPointArray();
	if (points.length === 0) {
		return [
			[0, 0, 0],
			[255, 255, 255],
		];
	}

	return points.map((p) => [p.r, p.g, p.b] as RGBColor);
}

export function processColorDithering(
	rgbaData: Uint8ClampedArray | Uint8Array,
	options: ColorDitherOptions,
): Uint8ClampedArray {
	const {
		width,
		height,
		palette,
		method,
		colorMetric = "ciede2000",
		diffusionStrength = 1,
		serpentine = true,
	} = options;

	if (method === "bayer") {
		const cache = new Map<number, RGBColor>();
		return ditherBayer(rgbaData, options, cache);
	}

	const uint8 =
		rgbaData instanceof Uint8Array
			? rgbaData
			: new Uint8Array(
					rgbaData.buffer,
					rgbaData.byteOffset,
					rgbaData.byteLength,
				);

	const inPoint = iq.utils.PointContainer.fromUint8Array(uint8, width, height);
	const iqPalette = getOrCreateIqPalette(palette);
	const distanceCalculator = getDistanceCalculator(colorMetric);

	if (method === "threshold") {
		const nearestQuantizer = new iq.image.NearestColor(distanceCalculator);
		const outPoint = nearestQuantizer.quantizeSync(inPoint, iqPalette);
		const outBytes = outPoint.toUint8Array();
		return new Uint8ClampedArray(
			outBytes.buffer,
			outBytes.byteOffset,
			outBytes.byteLength,
		);
	}

	const kernel = resolveKernel(method);
	const ditherer = new iq.image.ErrorDiffusionArray(
		distanceCalculator,
		kernel,
		serpentine,
	);
	if (diffusionStrength !== 1) {
		const clampedStrength = Math.max(0, Math.min(1, diffusionStrength));
		// image-q stores error diffusion coefficients in private _kernel tuple array [weight, dx, dy]
		const kernelHolder: { _kernel?: number[][] } = ditherer as unknown as {
			_kernel?: number[][];
		};
		const kernelArr = kernelHolder._kernel;
		if (Array.isArray(kernelArr)) {
			for (const entry of kernelArr) {
				if (Array.isArray(entry) && typeof entry[0] === "number") {
					entry[0] *= clampedStrength;
				}
			}
		}
	}
	const outPoint = ditherer.quantizeSync(inPoint, iqPalette);
	const outBytes = outPoint.toUint8Array();
	return new Uint8ClampedArray(
		outBytes.buffer,
		outBytes.byteOffset,
		outBytes.byteLength,
	);
}

// 24-bit uncompressed RGB BMP Encoder (bottom-up, BGR byte order)
export function encode24BitBmp(
	rgba: Uint8ClampedArray | Uint8Array,
	width: number,
	height: number,
): Uint8Array {
	const fileHeaderSize = 14;
	const infoHeaderSize = 40;
	// Row size padded to multiple of 4 bytes
	const rowSize = Math.floor((width * 3 + 3) / 4) * 4;
	const pixelDataSize = rowSize * height;
	const fileSize = fileHeaderSize + infoHeaderSize + pixelDataSize;

	const buffer = new Uint8Array(fileSize);
	const view = new DataView(buffer.buffer);

	// Bitmap File Header
	buffer[0] = 0x42; // 'B'
	buffer[1] = 0x4d; // 'M'
	view.setUint32(2, fileSize, true);
	view.setUint16(6, 0, true);
	view.setUint16(8, 0, true);
	view.setUint32(10, fileHeaderSize + infoHeaderSize, true); // Offset to image data

	// DIB Header (BITMAPINFOHEADER)
	view.setUint32(14, infoHeaderSize, true);
	view.setInt32(18, width, true);
	view.setInt32(22, height, true); // Positive height = bottom-up
	view.setUint16(26, 1, true); // Planes = 1
	view.setUint16(28, 24, true); // Bits per pixel = 24
	view.setUint32(30, 0, true); // Compression = BI_RGB (uncompressed)
	view.setUint32(34, pixelDataSize, true);
	view.setInt32(38, 2835, true); // Horizontal resolution ~72 DPI
	view.setInt32(42, 2835, true); // Vertical resolution ~72 DPI
	view.setUint32(46, 0, true); // Colors in palette
	view.setUint32(50, 0, true); // Important colors

	// Write pixel data (bottom-up, BGR order)
	let dataOffset = fileHeaderSize + infoHeaderSize;
	for (let y = height - 1; y >= 0; y--) {
		const rowStart = dataOffset;
		for (let x = 0; x < width; x++) {
			const srcOffset = (y * width + x) * 4;
			const r = rgba[srcOffset] ?? 0;
			const g = rgba[srcOffset + 1] ?? 0;
			const b = rgba[srcOffset + 2] ?? 0;

			buffer[dataOffset++] = b;
			buffer[dataOffset++] = g;
			buffer[dataOffset++] = r;
		}
		// Pad row to 4-byte boundary
		const bytesWritten = dataOffset - rowStart;
		const padding = rowSize - bytesWritten;
		for (let p = 0; p < padding; p++) {
			buffer[dataOffset++] = 0;
		}
	}

	return buffer;
}

export interface QualityScores {
	ssim: number; // 0.0 to 1.0 (higher = closer structural match)
	psnr: number; // in dB (higher = lower raw color noise)
}

export interface AlgorithmScore {
	method: ColorDitheringMethod;
	name: string;
	ssim: number;
	psnr: number;
}

export const DITHERING_METHOD_LABELS: Record<ColorDitheringMethod, string> = {
	floydSteinberg: "Floyd-Steinberg",
	atkinson: "Atkinson",
	stucki: "Stucki",
	sierra: "Sierra Lite",
	burkes: "Burkes",
	bayer: "Ordered (Bayer)",
	threshold: "Nearest Color",
};

export function calculateQualityScores(
	originalData: Uint8ClampedArray | Uint8Array,
	ditheredData: Uint8ClampedArray | Uint8Array,
	width: number,
	height: number,
): QualityScores {
	const origU8 =
		originalData instanceof Uint8Array
			? originalData
			: new Uint8Array(
					originalData.buffer,
					originalData.byteOffset,
					originalData.byteLength,
				);
	const dithU8 =
		ditheredData instanceof Uint8Array
			? ditheredData
			: new Uint8Array(
					ditheredData.buffer,
					ditheredData.byteOffset,
					ditheredData.byteLength,
				);

	let ssim = 0;
	try {
		const pt1 = iq.utils.PointContainer.fromUint8Array(origU8, width, height);
		const pt2 = iq.utils.PointContainer.fromUint8Array(dithU8, width, height);
		ssim = Math.max(0, Math.min(1, iq.quality.ssim(pt1, pt2)));
	} catch {
		ssim = 0;
	}

	let mse = 0;
	const total = width * height;
	for (let i = 0; i < total; i++) {
		const idx = i * 4;
		const dr = (origU8[idx] ?? 0) - (dithU8[idx] ?? 0);
		const dg = (origU8[idx + 1] ?? 0) - (dithU8[idx + 1] ?? 0);
		const db = (origU8[idx + 2] ?? 0) - (dithU8[idx + 2] ?? 0);
		mse += (dr * dr + dg * dg + db * db) / 3;
	}
	mse /= Math.max(1, total);
	const psnr = mse > 0 ? 20 * Math.log10(255 / Math.sqrt(mse)) : 100;

	return {
		ssim,
		psnr: Math.round(psnr * 10) / 10,
	};
}

export const ALL_DITHERING_METHODS: ColorDitheringMethod[] = [
	"floydSteinberg",
	"atkinson",
	"stucki",
	"sierra",
	"burkes",
	"bayer",
	"threshold",
];

export interface DitheredComparisonItem {
	id: string;
	method?: ColorDitheringMethod;
	name: string;
	isOriginal: boolean;
	data: Uint8ClampedArray;
	scores?: QualityScores;
}

export function generateAllDitheredVariations(
	originalData: Uint8ClampedArray | Uint8Array,
	options: Omit<ColorDitherOptions, "method">,
): DitheredComparisonItem[] {
	const originalClamped =
		originalData instanceof Uint8ClampedArray
			? originalData
			: new Uint8ClampedArray(
					originalData.buffer,
					originalData.byteOffset,
					originalData.byteLength,
				);

	const items: DitheredComparisonItem[] = [
		{
			id: "original",
			name: "Original Reference",
			isOriginal: true,
			data: originalClamped,
			scores: { ssim: 1, psnr: 100 },
		},
	];

	for (const method of ALL_DITHERING_METHODS) {
		const dithered = processColorDithering(originalData, {
			...options,
			method,
		});
		const scores = calculateQualityScores(
			originalData,
			dithered,
			options.width,
			options.height,
		);
		items.push({
			id: method,
			method,
			name: DITHERING_METHOD_LABELS[method],
			isOriginal: false,
			data: dithered,
			scores,
		});
	}

	return items;
}

export function rankDitheringAlgorithms(
	originalData: Uint8ClampedArray | Uint8Array,
	options: Omit<ColorDitherOptions, "method">,
): AlgorithmScore[] {
	return ALL_DITHERING_METHODS.map((method) => {
		const dithered = processColorDithering(originalData, {
			...options,
			method,
		});
		const scores = calculateQualityScores(
			originalData,
			dithered,
			options.width,
			options.height,
		);
		return {
			method,
			name: DITHERING_METHOD_LABELS[method],
			ssim: scores.ssim,
			psnr: scores.psnr,
		};
	}).sort((a, b) => b.ssim - a.ssim);
}
