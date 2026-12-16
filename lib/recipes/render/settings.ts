import type { RecipeRenderSettings } from "@/lib/recipes/types";

export const SUPERSAMPLE_SCALE = 2;

export function getRenderScale(
	settings: RecipeRenderSettings | null | undefined,
): number {
	return settings?.supersample ? SUPERSAMPLE_SCALE : 1;
}

export function getRendererType(): "takumi" | "satori" | "browser" {
	const renderer = process.env.REACT_RENDERER?.toLowerCase();
	if (renderer === "satori") return "satori";
	if (renderer === "browser") return "browser";
	return "takumi";
}
