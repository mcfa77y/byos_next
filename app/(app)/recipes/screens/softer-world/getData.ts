import { randomInt } from "node:crypto";
import type { z } from "zod";
import {
	type ColorDitheringMethod,
	type ColorMetric,
	PRESET_PALETTES,
	processColorDithering,
	type RGBColor,
} from "@/utils/color-dither";
import { LATEST_COMIC_ID } from "./constants";
import { type dataSchema, paramsSchema } from "./schema";

export { LATEST_COMIC_ID } from "./constants";

async function applyComicDithering(
	imageUrl: string,
	method: ColorDitheringMethod,
	paletteId: string,
	colorMetric: ColorMetric,
): Promise<string> {
	try {
		const imgRes = await fetch(imageUrl);
		if (!imgRes.ok) return imageUrl;

		// Lazy-import sharp to prevent Next.js webpack/edge bundler from attempting to package
		// native C++ binaries during instrumentation/client recipe synchronization.
		const { default: sharp } = await import("sharp");
		const arrayBuffer = await imgRes.arrayBuffer();
		const buffer = Buffer.from(arrayBuffer);
		const { data: rawData, info } = await sharp(buffer)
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
	} catch (error) {
		console.warn(
			"[softer-world] Failed to dither comic image, falling back to original:",
			error,
		);
		return imageUrl;
	}
}

export const DEFAULT_SOFTER_WORLD_DATA = {
	comicId: 1248,
	imageUrl: "https://www.asofterworld.com/clean/ruby.jpg",
	hoverText: "How do you say goodbye to someone who was never there?",
};

export async function getSofterWorldData(
	rawParams?: Partial<z.infer<typeof paramsSchema>>,
): Promise<z.infer<typeof dataSchema>> {
	const params = paramsSchema.parse(rawParams ?? {});
	let comicId = params.comicId;
	if (!comicId || comicId < 1 || comicId > LATEST_COMIC_ID) {
		comicId = randomInt(1, LATEST_COMIC_ID + 1);
	}

	try {
		const res = await fetch(
			`https://www.asofterworld.com/index.php?id=${comicId}`,
			{
				headers: { "User-Agent": "BYOS-TRMNL/1.0" },
				next: { revalidate: 3600 },
			},
		);
		if (!res.ok) {
			return { ...DEFAULT_SOFTER_WORLD_DATA, comicId };
		}
		const html = await res.text();

		const match =
			/<div id="comicimg"[^>]*>[\s\S]*?<img[^>]+src=["']([^"']+)["'][^>]+title=["']([^"']*)["']/.exec(
				html,
			) ??
			/<div id="comicimg"[^>]*>[\s\S]*?<img[^>]+title=["']([^"']*)["'][^>]+src=["']([^"']+)["']/.exec(
				html,
			);

		if (match) {
			const isFirstSrc = match[1].startsWith("http");
			let imageUrl = isFirstSrc ? match[1] : match[2];
			const hoverText = isFirstSrc ? match[2] : match[1];

			if (
				params?.ditherAlgorithm &&
				params.ditherAlgorithm !== "none" &&
				params?.palette &&
				params.palette !== "none"
			) {
				imageUrl = await applyComicDithering(
					imageUrl,
					params.ditherAlgorithm as ColorDitheringMethod,
					params.palette,
					(params.colorMetric ?? "ciede2000") as ColorMetric,
				);
			}

			return {
				comicId,
				imageUrl,
				hoverText: hoverText || DEFAULT_SOFTER_WORLD_DATA.hoverText,
			};
		}
	} catch (error) {
		console.warn(
			"[softer-world] Failed to fetch comic, using fallback:",
			error,
		);
	}

	return { ...DEFAULT_SOFTER_WORLD_DATA, comicId };
}
