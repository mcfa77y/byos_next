import { randomInt } from "node:crypto";
import type { z } from "zod";
import { LATEST_COMIC_ID } from "./constants";
import { type dataSchema, paramsSchema } from "./schema";

export { LATEST_COMIC_ID } from "./constants";

		// Lazy-import sharp to prevent Next.js webpack/edge bundler from attempting to package
		// native C++ binaries during instrumentation/client recipe synchronization.
		const { default: sharp } = await import("sharp");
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
			const imageUrl = isFirstSrc ? match[1] : match[2];
			const hoverText = isFirstSrc ? match[2] : match[1];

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
