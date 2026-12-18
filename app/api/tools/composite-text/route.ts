import { type NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import {
	type BoundingBox,
	compositePreservedTextBoxes,
	detectTextBoxes,
} from "@/lib/render/image-text-mask";
import type { RGB } from "@/lib/trmnl/palette-colors";
import {
	ALL_DITHERING_METHODS,
	type ColorDitheringMethod,
	type ColorMetric,
	calculateQualityScores,
	DITHERING_METHOD_LABELS,
	processColorDithering,
} from "@/utils/color-dither";

type BatchOptions = {
	formData: FormData;
	width: number;
	height: number;
	origRgb: Buffer;
	origBuffer: Buffer;
	boxes: BoundingBox[];
	rawPalette: [number, number, number][];
	paletteColors: RGB[];
};

async function handleBatchDithering({
	formData,
	width,
	height,
	origRgb,
	origBuffer,
	boxes,
	rawPalette,
	paletteColors,
}: BatchOptions) {
	const colorMetric =
		(formData.get("colorMetric") as ColorMetric) || "euclidean_bt709";
	const diffusionStrength = Number(formData.get("diffusionStrength") || 1);
	const bayerPatternSize = (Number(formData.get("bayerPatternSize")) || 4) as
		| 2
		| 4
		| 8;
	const serpentine = formData.get("serpentine") !== "false";

	const totalPixels = width * height;
	const origRgba = new Uint8Array(totalPixels * 4);
	for (let p = 0, i = 0, j = 0; p < totalPixels; p++, i += 3, j += 4) {
		origRgba[j] = origRgb[i] ?? 0;
		origRgba[j + 1] = origRgb[i + 1] ?? 0;
		origRgba[j + 2] = origRgb[i + 2] ?? 0;
		origRgba[j + 3] = 255;
	}

	const origPng = await sharp(origBuffer).png().toBuffer();
	const items = [
		{
			id: "original",
			name: "Original Reference",
			isOriginal: true,
			dataUrl: `data:image/png;base64,${origPng.toString("base64")}`,
			scores: { ssim: 1, psnr: 100 },
		},
	];

	for (const method of ALL_DITHERING_METHODS) {
		const ditheredRgba = processColorDithering(origRgba, {
			width,
			height,
			palette: rawPalette,
			method: method as ColorDitheringMethod,
			colorMetric,
			diffusionStrength,
			bayerPatternSize,
			serpentine,
		});

		let finalRgb: Uint8Array = new Uint8Array(totalPixels * 3);
		for (let p = 0, i = 0, j = 0; p < totalPixels; p++, i += 3, j += 4) {
			finalRgb[i] = ditheredRgba[j] ?? 0;
			finalRgb[i + 1] = ditheredRgba[j + 1] ?? 0;
			finalRgb[i + 2] = ditheredRgba[j + 2] ?? 0;
		}

		if (boxes.length > 0) {
			finalRgb = compositePreservedTextBoxes({
				ditheredData: finalRgb,
				originalData: origRgb,
				width,
				boxes,
				paletteColors,
			});
		}

		const finalRgba = new Uint8ClampedArray(totalPixels * 4);
		for (let p = 0, i = 0, j = 0; p < totalPixels; p++, i += 3, j += 4) {
			finalRgba[j] = finalRgb[i] ?? 0;
			finalRgba[j + 1] = finalRgb[i + 1] ?? 0;
			finalRgba[j + 2] = finalRgb[i + 2] ?? 0;
			finalRgba[j + 3] = 255;
		}

		const scores = calculateQualityScores(origRgba, finalRgba, width, height);
		const png = await sharp(finalRgb, {
			raw: { width, height, channels: 3 },
		})
			.png()
			.toBuffer();

		items.push({
			id: method,
			name: DITHERING_METHOD_LABELS[method],
			isOriginal: false,
			dataUrl: `data:image/png;base64,${png.toString("base64")}`,
			scores,
		});
	}

	return NextResponse.json({ items, boxes });
}

async function handleSingleComposite({
	formData,
	width,
	height,
	origRgb,
	boxes,
	paletteColors,
}: {
	formData: FormData;
	width: number;
	height: number;
	origRgb: Buffer;
	boxes: BoundingBox[];
	paletteColors: RGB[];
}) {
	const ditheredFile = formData.get("dithered") as File | null;
	if (!ditheredFile) {
		return NextResponse.json(
			{ error: "Missing required 'dithered' image file." },
			{ status: 400 },
		);
	}

	if (boxes.length === 0) {
		return NextResponse.json({ composited: null, boxes: [] });
	}

	const dithBuffer = Buffer.from(await ditheredFile.arrayBuffer());
	const dithRgb = await sharp(dithBuffer).removeAlpha().raw().toBuffer();

	const outputRgb = compositePreservedTextBoxes({
		ditheredData: dithRgb,
		originalData: origRgb,
		width,
		boxes,
		paletteColors,
	});

	const pngBuffer = await sharp(outputRgb, {
		raw: { width, height, channels: 3 },
	})
		.png()
		.toBuffer();

	return NextResponse.json({
		composited: `data:image/png;base64,${pngBuffer.toString("base64")}`,
		boxes,
	});
}

export async function POST(request: NextRequest) {
	try {
		const formData = await request.formData();
		const originalFile = formData.get("original") as File | null;
		const paletteStr = formData.get("palette") as string | null;
		const isBatch = formData.get("batch") === "true";

		if (!originalFile || !paletteStr) {
			return NextResponse.json(
				{ error: "Missing required 'original' image or 'palette' field." },
				{ status: 400 },
			);
		}

		let rawPalette: [number, number, number][];
		try {
			rawPalette = JSON.parse(paletteStr);
			if (!Array.isArray(rawPalette) || rawPalette.length === 0) {
				throw new Error("Empty palette array");
			}
		} catch {
			return NextResponse.json(
				{ error: "Invalid palette JSON; expected array of [r, g, b] tuples." },
				{ status: 400 },
			);
		}

		const paletteColors: RGB[] = rawPalette.map(([r, g, b]) => ({ r, g, b }));

		const origBuffer = Buffer.from(await originalFile.arrayBuffer());
		const origInfo = await sharp(origBuffer)
			.removeAlpha()
			.raw()
			.toBuffer({ resolveWithObject: true });
		const { width, height } = origInfo.info;
		const origRgb = origInfo.data;

		// Detect white text boxes using Connected-Component Labeling (CCL)
		const boxes: BoundingBox[] = detectTextBoxes(origRgb, width, height);

		if (isBatch) {
			return await handleBatchDithering({
				formData,
				width,
				height,
				origRgb,
				origBuffer,
				boxes,
				rawPalette,
				paletteColors,
			});
		}

		return await handleSingleComposite({
			formData,
			width,
			height,
			origRgb,
			boxes,
			paletteColors,
		});
	} catch (error) {
		console.error("[composite-text] Server error:", error);
		return NextResponse.json(
			{ error: error instanceof Error ? error.message : "Internal error" },
			{ status: 500 },
		);
	}
}
