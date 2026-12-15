/// <reference types="jest" />

import {
	calculateQualityScores,
	encode24BitBmp,
	extractPaletteFromImage,
	findNearestColor,
	hexToRgb,
	PRESET_PALETTES,
	processColorDithering,
	rankDitheringAlgorithms,
	type RGBColor,
	rgbToHex,
} from "./color-dither";

describe("color-dither utilities (image-q powered)", () => {
	test("hexToRgb parses standard 6-digit and 3-digit hex strings", () => {
		expect(hexToRgb("#FF0000")).toEqual([255, 0, 0]);
		expect(hexToRgb("00FF00")).toEqual([0, 255, 0]);
		expect(hexToRgb("#00f")).toEqual([0, 0, 255]);
		expect(hexToRgb("invalid")).toBeNull();
	});

	test("rgbToHex formats RGB values as uppercase hex string", () => {
		expect(rgbToHex([255, 0, 128])).toBe("#FF0080");
		expect(rgbToHex([0, 0, 0])).toBe("#000000");
		expect(rgbToHex([255, 255, 255])).toBe("#FFFFFF");
	});

	test("findNearestColor matches closest color across distance metrics", () => {
		const inky = PRESET_PALETTES.find((p) => p.id === "inky-7");
		expect(inky).toBeDefined();
		const palette = inky?.colors ?? [];

		// Pure red
		expect(
			findNearestColor(240, 15, 10, palette, undefined, undefined, "ciede2000"),
		).toEqual([255, 0, 0]);
		expect(
			findNearestColor(
				240,
				15,
				10,
				palette,
				undefined,
				undefined,
				"euclidean_bt709",
			),
		).toEqual([255, 0, 0]);
		expect(
			findNearestColor(240, 15, 10, palette, undefined, undefined, "cie94"),
		).toEqual([255, 0, 0]);
		expect(
			findNearestColor(240, 15, 10, palette, undefined, undefined, "manhattan"),
		).toEqual([255, 0, 0]);

		// Dark tone maps to black
		expect(
			findNearestColor(10, 12, 10, palette, undefined, undefined, "ciede2000"),
		).toEqual([0, 0, 0]);

		// Light tone maps to white
		expect(
			findNearestColor(
				245,
				248,
				250,
				palette,
				undefined,
				undefined,
				"ciede2000",
			),
		).toEqual([255, 255, 255]);
	});

	test("processColorDithering handles all supported dithering methods", () => {
		const width = 4;
		const height = 4;
		const rgba = new Uint8ClampedArray(width * height * 4);

		// Gradient fill
		for (let i = 0; i < width * height; i++) {
			rgba[i * 4] = i * 15;
			rgba[i * 4 + 1] = 255 - i * 15;
			rgba[i * 4 + 2] = 128;
			rgba[i * 4 + 3] = 255;
		}

		const palette: RGBColor[] = [
			[0, 0, 0],
			[255, 255, 255],
			[255, 0, 0],
		];

		const methods = [
			"threshold",
			"bayer",
			"floydSteinberg",
			"atkinson",
			"stucki",
			"sierra",
			"burkes",
		] as const;

		for (const method of methods) {
			const dithered = processColorDithering(rgba, {
				width,
				height,
				palette,
				method,
				colorMetric: "ciede2000",
			});

			expect(dithered).toHaveLength(rgba.length);

			// Verify all output pixels are members of the palette
			for (let i = 0; i < width * height; i++) {
				const r = dithered[i * 4];
				const g = dithered[i * 4 + 1];
				const b = dithered[i * 4 + 2];
				const alpha = dithered[i * 4 + 3];

				expect(alpha).toBe(255);
				const inPalette = palette.some(
					([pr, pg, pb]) => pr === r && pg === g && pb === b,
				);
				expect(inPalette).toBe(true);
			}
		}
	});

	test("extractPaletteFromImage extracts dominant colors using WuQuant", () => {
		const width = 2;
		const height = 2;
		const rgba = new Uint8ClampedArray([
			255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 0, 255,
		]);

		const extracted = extractPaletteFromImage(rgba, width, height, 4);
		expect(extracted.length).toBeGreaterThanOrEqual(1);
		expect(extracted.length).toBeLessThanOrEqual(4);
		for (const color of extracted) {
			expect(color).toHaveLength(3);
			expect(color[0]).toBeGreaterThanOrEqual(0);
			expect(color[0]).toBeLessThanOrEqual(255);
		}
	});

	test("encode24BitBmp outputs valid 24-bit Windows BMP buffer", () => {
		const width = 2;
		const height = 2;
		const rgba = new Uint8ClampedArray([
			255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255,
		]);

		const bmpBuffer = encode24BitBmp(rgba, width, height);

		// BMP header magic 'BM'
		expect(bmpBuffer[0]).toBe(0x42);
		expect(bmpBuffer[1]).toBe(0x4d);

		const view = new DataView(bmpBuffer.buffer);
		const fileSize = view.getUint32(2, true);
		expect(fileSize).toBe(bmpBuffer.length);

		// Bits per pixel = 24
		const bpp = view.getUint16(28, true);
		expect(bpp).toBe(24);

		// Compression = 0 (BI_RGB uncompressed)
		const compression = view.getUint32(30, true);
		expect(compression).toBe(0);
	});

	test("calculateQualityScores computes SSIM and PSNR fidelity scores", () => {
		const width = 4;
		const height = 4;
		const identicalA = new Uint8ClampedArray(width * height * 4).fill(128);
		const identicalB = new Uint8ClampedArray(width * height * 4).fill(128);

		const perfect = calculateQualityScores(
			identicalA,
			identicalB,
			width,
			height,
		);
		expect(perfect.ssim).toBeCloseTo(1, 4);
		expect(perfect.psnr).toBe(100);

		// Slightly altered image
		const altered = new Uint8ClampedArray(identicalA);
		altered[0] = 200;
		const scored = calculateQualityScores(identicalA, altered, width, height);
		expect(scored.ssim).toBeGreaterThan(0);
		expect(scored.ssim).toBeLessThanOrEqual(1);
		expect(scored.psnr).toBeGreaterThan(0);
	});

	test("rankDitheringAlgorithms returns sorted algorithm leaderboard", () => {
		const width = 10;
		const height = 10;
		const rgba = new Uint8ClampedArray(width * height * 4);
		for (let i = 0; i < rgba.length; i += 4) {
			rgba[i] = (i * 7) % 256;
			rgba[i + 1] = (i * 13) % 256;
			rgba[i + 2] = (i * 19) % 256;
			rgba[i + 3] = 255;
		}

		const inky = PRESET_PALETTES.find((p) => p.id === "inky-7");
		expect(inky).toBeDefined();
		const palette = inky?.colors ?? [];

		const ranked = rankDitheringAlgorithms(rgba, {
			width,
			height,
			palette,
			colorMetric: "ciede2000",
		});

		expect(ranked).toHaveLength(7);
		// Verify descending order by SSIM
		for (let i = 0; i < ranked.length - 1; i++) {
			expect(ranked[i].ssim).toBeGreaterThanOrEqual(ranked[i + 1].ssim);
		}
		expect(ranked[0].method).toBeDefined();
		expect(ranked[0].name).toBeDefined();
		expect(ranked[0].psnr).toBeGreaterThan(0);
	});
});
