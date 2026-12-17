import { z } from "zod";
import { LATEST_COMIC_ID } from "./constants";

export const paramsSchema = z.object({
	comicId: z
		.number()
		.default(0)
		.describe(`Comic number (1-${LATEST_COMIC_ID}, or 0 for random)`)
		.meta({ title: "Comic ID", placeholder: "0 for random" }),
	ditherAlgorithm: z
		.enum([
			"none",
			"floydSteinberg",
			"atkinson",
			"stucki",
			"sierra",
			"burkes",
			"bayer",
			"threshold",
		])
		.default("none")
		.describe(
			"Dithering algorithm: floydSteinberg, atkinson, stucki, sierra, burkes, bayer, threshold, or none",
		)
		.meta({ title: "Dithering Algorithm" }),
	colorMetric: z
		.enum(["euclidean_bt709", "ciede2000", "cie94", "manhattan"])
		.default("euclidean_bt709")
		.describe(
			"Color distance metric: euclidean_bt709, ciede2000, cie94, or manhattan",
		)
		.meta({ title: "Color Metric" }),
});

export const dataSchema = z.object({
	comicId: z.number().default(1248),
	imageUrl: z.string().default("https://www.asofterworld.com/clean/ruby.jpg"),
	hoverText: z
		.string()
		.default("How do you say goodbye to someone who was never there?"),
});
