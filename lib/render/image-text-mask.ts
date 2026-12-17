import { snapRgbToPalette } from "@/lib/render/palette-reduction";
import type { RGB } from "@/lib/trmnl/palette-colors";

export type BoundingBox = {
	x: number;
	y: number;
	width: number;
	height: number;
};

export type DetectTextBoxOptions = {
	/** Luminance or RGB threshold above which a pixel is considered white background (0-255). Default: 235 */
	whiteThreshold?: number;
	/** Minimum width in pixels for a valid text box. Default: 24 */
	minWidth?: number;
	/** Minimum height in pixels for a valid text box. Default: 12 */
	minHeight?: number;
	/** Maximum fraction of the entire image a single box can occupy. Default: 0.4 */
	maxAreaFraction?: number;
	/** Minimum fill ratio (white pixels / bounding box area) to qualify as a solid rectangle. Default: 0.50 */
	minFillRatio?: number;
	/** Minimum percentage of dark text pixels inside the box (0-1). Default: 0.02 (2%) */
	minDarkPixelFraction?: number;
	/** Maximum percentage of dark text pixels inside the box (0-1). Default: 0.45 (45%) */
	maxDarkPixelFraction?: number;
	/** Dark pixel threshold below which a pixel is considered text (0-255). Default: 120 */
	darkTextThreshold?: number;
};

/**
 * Detects rectangular high-contrast white text labels (such as typewriter comic captions)
 * from a raw RGB buffer using Connected-Component Labeling (CCL).
 */
export function detectTextBoxes(
	rgbData: Uint8Array | Buffer,
	width: number,
	height: number,
	options: DetectTextBoxOptions = {},
): BoundingBox[] {
	const whiteThreshold = options.whiteThreshold ?? 235;
	const minWidth = options.minWidth ?? 24;
	const minHeight = options.minHeight ?? 12;
	const maxAreaFraction = options.maxAreaFraction ?? 0.4;
	const minFillRatio = options.minFillRatio ?? 0.5;
	const minDarkPixelFraction = options.minDarkPixelFraction ?? 0.02;
	const maxDarkPixelFraction = options.maxDarkPixelFraction ?? 0.45;
	const darkTextThreshold = options.darkTextThreshold ?? 120;

	const totalPixels = width * height;
	const maxAllowedBoxArea = totalPixels * maxAreaFraction;

	// Step 1: Create a binary grid marking white pixels (background of label boxes)
	const isWhite = new Uint8Array(totalPixels);
	for (let i = 0, p = 0; p < totalPixels; p++, i += 3) {
		const r = rgbData[i] ?? 0;
		const g = rgbData[i + 1] ?? 0;
		const b = rgbData[i + 2] ?? 0;
		const lum = 0.299 * r + 0.587 * g + 0.114 * b;
		if (lum >= whiteThreshold) {
			isWhite[p] = 1;
		}
	}

	// Step 2: Connected Component Labeling using Disjoint Set Union (DSU)
	const parent = new Int32Array(totalPixels);
	for (let i = 0; i < totalPixels; i++) {
		parent[i] = i;
	}

	function find(i: number): number {
		let root = i;
		while (root !== parent[root] && parent[root] !== undefined) {
			root = parent[root];
		}
		let curr = i;
		while (curr !== root && parent[curr] !== undefined) {
			const nxt = parent[curr];
			parent[curr] = root;
			curr = nxt;
		}
		return root;
	}

	function union(i: number, j: number) {
		const rootI = find(i);
		const rootJ = find(j);
		if (rootI !== rootJ) {
			parent[rootI] = rootJ;
		}
	}

	// 4-connectivity union of adjacent white pixels
	for (let y = 0; y < height; y++) {
		const rowOffset = y * width;
		for (let x = 0; x < width; x++) {
			const idx = rowOffset + x;
			if (isWhite[idx] === 0) continue;

			// Check left
			if (x > 0 && isWhite[idx - 1] === 1) {
				union(idx, idx - 1);
			}
			// Check up
			if (y > 0 && isWhite[idx - width] === 1) {
				union(idx, idx - width);
			}
		}
	}

	// Step 3: Compute bounding boxes and pixel counts for each component
	type ComponentStats = {
		minX: number;
		maxX: number;
		minY: number;
		maxY: number;
		pixelCount: number;
	};

	const components = new Map<number, ComponentStats>();

	for (let y = 0; y < height; y++) {
		const rowOffset = y * width;
		for (let x = 0; x < width; x++) {
			const idx = rowOffset + x;
			if (isWhite[idx] === 0) continue;

			const root = find(idx);
			let stats = components.get(root);
			if (!stats) {
				stats = {
					minX: x,
					maxX: x,
					minY: y,
					maxY: y,
					pixelCount: 0,
				};
				components.set(root, stats);
			} else {
				if (x < stats.minX) stats.minX = x;
				if (x > stats.maxX) stats.maxX = x;
				if (y < stats.minY) stats.minY = y;
				if (y > stats.maxY) stats.maxY = y;
			}
			stats.pixelCount++;
		}
	}

	// Step 4: Filter components by geometric and text density criteria
	const validBoxes: BoundingBox[] = [];

	for (const stats of components.values()) {
		const boxWidth = stats.maxX - stats.minX + 1;
		const boxHeight = stats.maxY - stats.minY + 1;
		const boxArea = boxWidth * boxHeight;

		if (boxWidth < minWidth || boxHeight < minHeight) continue;
		if (boxArea > maxAllowedBoxArea) continue;

		// Rectangularity: ratio of white pixels in component to bounding box area
		const fillRatio = stats.pixelCount / boxArea;
		if (fillRatio < minFillRatio) continue;

		// Aspect ratio check: labels are usually horizontal strips or rectangles
		const aspectRatio = boxWidth / boxHeight;
		if (aspectRatio < 0.8 || aspectRatio > 25) continue;

		// Text presence: scan original pixels inside the bounding box for dark text
		let darkPixelCount = 0;
		for (let by = stats.minY; by <= stats.maxY; by++) {
			const bRowOffset = by * width;
			for (let bx = stats.minX; bx <= stats.maxX; bx++) {
				const pIdx = (bRowOffset + bx) * 3;
				const r = rgbData[pIdx] ?? 0;
				const g = rgbData[pIdx + 1] ?? 0;
				const b = rgbData[pIdx + 2] ?? 0;
				const lum = 0.299 * r + 0.587 * g + 0.114 * b;
				if (lum <= darkTextThreshold) {
					darkPixelCount++;
				}
			}
		}

		const darkRatio = darkPixelCount / boxArea;
		if (
			darkRatio >= minDarkPixelFraction &&
			darkRatio <= maxDarkPixelFraction
		) {
			validBoxes.push({
				x: stats.minX,
				y: stats.minY,
				width: boxWidth,
				height: boxHeight,
			});
		}
	}

	return validBoxes;
}

/**
 * Composites snapped (undithered) text box regions from the original image
 * over a dithered base image buffer, eliminating error-diffusion speckling
 * across white label backgrounds and sharp typewriter text.
 */
export function compositePreservedTextBoxes({
	ditheredData,
	originalData,
	width,
	boxes,
	paletteColors,
}: {
	ditheredData: Uint8Array;
	originalData: Uint8Array | Buffer;
	width: number;
	boxes: BoundingBox[];
	paletteColors: RGB[];
}): Uint8Array {
	if (boxes.length === 0) {
		return ditheredData;
	}

	const output = new Uint8Array(ditheredData);

	for (const box of boxes) {
		const boxPixelCount = box.width * box.height;
		const boxOriginalRgb = new Uint8Array(boxPixelCount * 3);

		// Extract box pixels from original image
		let destIdx = 0;
		for (let y = box.y; y < box.y + box.height; y++) {
			const rowStart = (y * width + box.x) * 3;
			for (let x = 0; x < box.width; x++) {
				const srcIdx = rowStart + x * 3;
				boxOriginalRgb[destIdx++] = originalData[srcIdx] ?? 0;
				boxOriginalRgb[destIdx++] = originalData[srcIdx + 1] ?? 0;
				boxOriginalRgb[destIdx++] = originalData[srcIdx + 2] ?? 0;
			}
		}

		// Snap text box to nearest palette color without error diffusion
		const snappedBoxRgb = snapRgbToPalette(boxOriginalRgb, paletteColors);

		// Paste snapped box over the dithered image
		let snappedIdx = 0;
		for (let y = box.y; y < box.y + box.height; y++) {
			const rowStart = (y * width + box.x) * 3;
			for (let x = 0; x < box.width; x++) {
				const outIdx = rowStart + x * 3;
				output[outIdx] = snappedBoxRgb[snappedIdx++] ?? 0;
				output[outIdx + 1] = snappedBoxRgb[snappedIdx++] ?? 0;
				output[outIdx + 2] = snappedBoxRgb[snappedIdx++] ?? 0;
			}
		}
	}

	return output;
}
