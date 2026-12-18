import sharp from "sharp";
import { getDeviceProfile } from "@/lib/trmnl/device-profile";
import { prepareImageForDevice } from "./device-image-prep";
import {
	compositePreservedTextBoxes,
	detectTextBoxes,
} from "./image-text-mask";

describe("image-text-mask", () => {
	it("detects rectangular white text labels with dark text inside", async () => {
		const width = 200;
		const height = 100;

		// Create a photographic gray background with one white text label
		// Label located at x: 40..120, y: 30..60 (width 81, height 31)
		const rgb = new Uint8Array(width * height * 3);
		// Fill with mid-gray (100, 100, 100)
		rgb.fill(100);

		// Paint white box
		for (let y = 30; y <= 60; y++) {
			for (let x = 40; x <= 120; x++) {
				const idx = (y * width + x) * 3;
				rgb[idx] = 250;
				rgb[idx + 1] = 250;
				rgb[idx + 2] = 250;
			}
		}

		// Paint some dark text pixels inside the white box (e.g. letters)
		for (let y = 40; y <= 50; y++) {
			for (let x = 50; x <= 110; x += 3) {
				const idx = (y * width + x) * 3;
				rgb[idx] = 20;
				rgb[idx + 1] = 20;
				rgb[idx + 2] = 20;
			}
		}

		const start = performance.now();
		const boxes = detectTextBoxes(rgb, width, height);
		const duration = performance.now() - start;

		expect(boxes).toHaveLength(1);
		expect(boxes[0]?.x).toBe(40);
		expect(boxes[0]?.y).toBe(30);
		expect(boxes[0]?.width).toBe(81);
		expect(boxes[0]?.height).toBe(31);
		expect(duration).toBeLessThan(50); // Fast execution check
	});

	it("ignores solid white areas without text", () => {
		const width = 100;
		const height = 100;
		const rgb = new Uint8Array(width * height * 3);
		rgb.fill(80);

		// Paint pure white box with NO text
		for (let y = 20; y <= 50; y++) {
			for (let x = 20; x <= 80; x++) {
				const idx = (y * width + x) * 3;
				rgb[idx] = 255;
				rgb[idx + 1] = 255;
				rgb[idx + 2] = 255;
			}
		}

		const boxes = detectTextBoxes(rgb, width, height);
		expect(boxes).toHaveLength(0);
	});

	it("composites snapped text boxes onto dithered data without diffusing error into text", () => {
		const width = 100;
		const height = 50;
		const original = new Uint8Array(width * height * 3);
		original.fill(128); // Background

		// Add white text box with black letter
		for (let y = 10; y < 30; y++) {
			for (let x = 10; x < 50; x++) {
				const idx = (y * width + x) * 3;
				original[idx] = 255;
				original[idx + 1] = 255;
				original[idx + 2] = 255;
			}
		}
		// Single black pixel inside
		const letterIdx = (20 * width + 25) * 3;
		original[letterIdx] = 0;
		original[letterIdx + 1] = 0;
		original[letterIdx + 2] = 0;

		// Simulated noisy dithered output (with speckles inside the text box)
		const dithered = new Uint8Array(original);
		const noisyIdx = (15 * width + 20) * 3;
		dithered[noisyIdx] = 0; // stray dither dot

		const palette = [
			{ r: 0, g: 0, b: 0 },
			{ r: 255, g: 255, b: 255 },
		];

		const boxes = [{ x: 10, y: 10, width: 40, height: 20 }];
		const result = compositePreservedTextBoxes({
			ditheredData: dithered,
			originalData: original,
			width,
			boxes,
			paletteColors: palette,
		});

		// The stray dither noise should be replaced by pure white
		expect(result[noisyIdx]).toBe(255);
		// The black letter is preserved
		expect(result[letterIdx]).toBe(0);
	});

	it("integrates with prepareImageForDevice with preserveTextBoxes: true", async () => {
		const width = 120;
		const height = 60;

		// Build an SVG image with a photographic rectangle and a text caption box
		const svg = `
			<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
				<rect width="${width}" height="${height}" fill="#888888"/>
				<rect x="20" y="20" width="80" height="25" fill="#ffffff"/>
				<text x="25" y="38" font-family="monospace" font-size="14" fill="#000000">some text</text>
			</svg>
		`;

		const png = await sharp(Buffer.from(svg)).png().toBuffer();
		const profile = await getDeviceProfile("trmnl-og", "bw-1bit");

		const result = await prepareImageForDevice({
			src: png,
			profile,
			width,
			height,
			fit: "inside",
			dither: "floyd-steinberg",
			preserveTextBoxes: true,
		});

		expect(result.buffer).toBeInstanceOf(Buffer);
		expect(result.dataUrl.startsWith("data:image/png;base64,")).toBe(true);

		const meta = await sharp(result.buffer).metadata();
		expect(meta.width).toBe(width);
		expect(meta.height).toBe(height);
	});
});
