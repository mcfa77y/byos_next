import { z } from "zod";
import {
	DEFAULT_IMAGE_HEIGHT,
	DEFAULT_IMAGE_WIDTH,
} from "@/lib/recipes/constants";
import type { RecipeDefinition } from "@/lib/recipes/types";
import {
	createScreenProfile,
	type ScreenProfile,
} from "@/lib/trmnl/screen-profile";
import { PreSatori } from "@/utils/pre-satori";
import { getSofterWorldData, LATEST_COMIC_ID } from "./getData";

export const paramsSchema = z.object({
	comicId: z
		.number()
		.default(0)
		.describe(`Comic number (1-${LATEST_COMIC_ID}, or 0 for random)`)
		.meta({ title: "Comic ID", placeholder: "0 for random" }),
});

export const dataSchema = z.object({
	comicId: z.number().default(1248),
	imageUrl: z.string().default("https://www.asofterworld.com/clean/ruby.jpg"),
	hoverText: z
		.string()
		.default("How do you say goodbye to someone who was never there?"),
});

export default function SofterWorld({
	width = DEFAULT_IMAGE_WIDTH,
	height = DEFAULT_IMAGE_HEIGHT,
	screen,
	data,
}: Readonly<{
	width?: number;
	height?: number;
	screen?: ScreenProfile;
	data: z.infer<typeof dataSchema>;
}>) {
	const screenProfile = screen ?? createScreenProfile({ width, height });
	const maxImgWidth = Math.round(screenProfile.logicalWidth - 32);
	const maxImgHeight = Math.round(screenProfile.logicalHeight - 120);

	return (
		<PreSatori
			width={screenProfile.logicalWidth}
			height={screenProfile.logicalHeight}
		>
			<div className="flex h-full w-full flex-col items-center justify-between bg-white p-4 text-black">
				<div className="flex w-full items-center justify-between border-b-2 border-black pb-1 text-lg uppercase tracking-wider font-bold">
					<span>A Softer World</span>
					<span>#{data.comicId}</span>
				</div>

				<div className="flex flex-1 items-center justify-center p-2">
					{/* eslint-disable-next-line @next/next/no-img-element */}
					<img
						src={data.imageUrl}
						alt={`A Softer World #${data.comicId}`}
						width={maxImgWidth}
						height={maxImgHeight}
						style={{
							objectFit: "contain",
							filter:
								"contrast(1.35) brightness(1.15) saturate(1.1) sharpen(1)",
						}}
						className="max-h-[80%] max-w-full object-contain"
					/>
				</div>

				{data.hoverText ? (
					<div className="w-full border-t-2 border-black pt-1 text-center text-xl font-semibold italic">
						&ldquo;{data.hoverText}&rdquo;
					</div>
				) : null}
			</div>
		</PreSatori>
	);
}

export const definition: RecipeDefinition<
	typeof paramsSchema,
	typeof dataSchema
> = {
	meta: {
		slug: "softer-world",
		title: "A Softer World",
		description: "Daily or random strips from the webcomic 'A Softer World'.",
		published: true,
		tags: ["comic", "webcomic", "humor"],
		category: "display-components",
		version: "0.1.0",
		renderSettings: {
			imageDither: "floyd-steinberg",
		},
	},
	paramsSchema,
	dataSchema,
	getData: async (params) => {
		return await getSofterWorldData(params);
	},
	Component: ({ width, height, screen, data }) => (
		<SofterWorld width={width} height={height} screen={screen} data={data} />
	),
};
