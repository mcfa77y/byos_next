import type { Page } from "puppeteer-core";
import React from "react";
import {
	getSofterWorldCachePath,
	readFromDiskCache,
	writeToDiskCache,
} from "@/app/(app)/recipes/screens/softer-world/disk-cache";
import {
	type ImageFitMode,
	prepareImageForDevice,
} from "@/lib/render/device-image-prep";
import type { PaletteReductionMode } from "@/lib/render/palette-reduction";
import type { ColorMetric } from "@/utils/color-dither";
import { logger } from "../logger";
import type { ImageDitherPolicy } from "./image-dither-policy";

type ImageProps = {
	children?: React.ReactNode;
	height?: unknown;
	src?: unknown;
	srcSet?: unknown;
	style?: React.CSSProperties;
	width?: unknown;
	[key: string]: unknown;
};

type FunctionComponent = (props: Record<string, unknown>) => React.ReactNode;

function isSkippableImageSrc(src: string): boolean {
	const trimmed = src.trim();
	return (
		trimmed.length === 0 ||
		trimmed.startsWith("data:") ||
		trimmed.startsWith("blob:") ||
		trimmed.startsWith("#")
	);
}

function numericDimension(value: unknown): number | undefined {
	if (typeof value === "number" && Number.isFinite(value) && value > 0) {
		return value;
	}
	if (typeof value !== "string") return undefined;
	const match = /^(\d+(?:\.\d+)?)(?:px)?$/.exec(value.trim());
	return match ? Number.parseFloat(match[1]) : undefined;
}

function resolveFitFromClassName(className: unknown): ImageFitMode | undefined {
	if (typeof className !== "string") return undefined;
	if (className.includes("object-contain")) return "inside";
	if (className.includes("object-cover")) return "cover";
	if (className.includes("object-fill")) return "fill";
	return undefined;
}

function normalizeFit(fit: unknown): ImageFitMode | undefined {
	if (fit === "contain" || fit === "inside") return "inside";
	if (fit === "cover") return "cover";
	if (fit === "fill") return "fill";
	return undefined;
}

function resolveImageFit(props: ImageProps): ImageFitMode | undefined {
	const styleFit = normalizeFit(props.style?.objectFit);
	if (styleFit) return styleFit;
	return resolveFitFromClassName(props.className);
}

type ImageStyles = {
	width?: number;
	height?: number;
	fit?: ImageFitMode;
	filter?: string;
};

function getImageStyles(props: ImageProps): ImageStyles {
	return {
		width:
			numericDimension(props.width) ?? numericDimension(props.style?.width),
		height:
			numericDimension(props.height) ?? numericDimension(props.style?.height),
		fit: resolveImageFit(props),
		filter:
			typeof props.style?.filter === "string" ? props.style.filter : undefined,
	};
}

async function prepareSrc({
	src,
	policy,
	width,
	height,
	fit,
	filter,
	ditherOverride,
	metricOverride,
	cache,
}: {
	src: string;
	policy: ImageDitherPolicy;
	width?: number;
	height?: number;
	fit?: ImageFitMode;
	filter?: string;
	ditherOverride?: string;
	metricOverride?: string;
	cache: Map<string, Promise<string>>;
}): Promise<string> {
	if (policy.mode === "off" || isSkippableImageSrc(src)) return src;

	const ditherMode = (ditherOverride ??
		policy.ditherAlgorithm ??
		"floyd-steinberg") as PaletteReductionMode;
	const colorMetric = metricOverride as ColorMetric | undefined;
	const preserveTextBoxes = policy.preserveTextBoxes ?? false;

	const key = `${src}|${width ?? ""}|${height ?? ""}|${fit ?? ""}|${filter ?? ""}|${ditherMode}|${preserveTextBoxes}|${colorMetric ?? ""}`;
	const cached = cache.get(key);
	if (cached) return cached;

	const diskPath = getSofterWorldCachePath({
		key: `${policy.profile.model.name}|${policy.profile.palette?.id ?? ""}|${key}`,
		prefix: src.includes("asofterworld.com")
			? "softer-world-recipe"
			: "recipe-img",
	});

	const prepared = (async () => {
		const cachedBuffer = await readFromDiskCache(diskPath);
		if (cachedBuffer) {
			return `data:image/png;base64,${cachedBuffer.toString("base64")}`;
		}

		const image = await prepareImageForDevice({
			src,
			profile: policy.profile,
			width,
			height,
			fit,
			filter,
			dither: ditherMode,
			colorMetric,
			preserveTextBoxes,
		});

		await writeToDiskCache(diskPath, image.buffer);
		return image.dataUrl;
	})().catch((error) => {
		logger.warn(`Failed to prepare image for device: ${src}`, error);
		return src;
	});

	cache.set(key, prepared);
	return prepared;
}

async function rewriteSrcSet({
	srcSet,
	policy,
	width,
	height,
	fit,
	filter,
	cache,
}: {
	srcSet: string;
	policy: ImageDitherPolicy;
	width?: number;
	height?: number;
	fit?: ImageFitMode;
	filter?: string;
	cache: Map<string, Promise<string>>;
}): Promise<string> {
	const candidates = srcSet
		.split(",")
		.map((candidate) => candidate.trim())
		.filter(Boolean);
	const rewritten = await Promise.all(
		candidates.map(async (candidate) => {
			const [src, ...descriptors] = candidate.split(/\s+/);
			if (!src) return candidate;
			const nextSrc = await prepareSrc({
				src,
				policy,
				width,
				height,
				fit,
				filter,
				cache,
			});
			return [nextSrc, ...descriptors].join(" ");
		}),
	);
	return rewritten.join(", ");
}

function isClassComponent(type: unknown): boolean {
	return Boolean(
		typeof type === "function" &&
			(type as { prototype?: { render?: unknown } }).prototype?.render,
	);
}

function cleanFilterStyle(nextProps: ImageProps, changed: boolean) {
	if (
		changed &&
		nextProps.style &&
		typeof nextProps.style === "object" &&
		"filter" in nextProps.style
	) {
		const { filter: _filter, ...restStyle } = nextProps.style;
		nextProps.style = restStyle;
	}
}

async function rewriteImgElement({
	props,
	nextProps,
	policy,
	styles,
	cache,
	src,
}: {
	props: ImageProps;
	nextProps: ImageProps;
	policy: ImageDitherPolicy;
	styles: ImageStyles;
	cache: Map<string, Promise<string>>;
	src: string;
}) {
	const ditherOverride =
		typeof props["data-dither-algorithm"] === "string"
			? props["data-dither-algorithm"]
			: undefined;
	const metricOverride =
		typeof props["data-color-metric"] === "string"
			? props["data-color-metric"]
			: undefined;

	nextProps["data-dither-algorithm"] = undefined;
	nextProps["data-color-metric"] = undefined;

	nextProps.src = await prepareSrc({
		src,
		policy,
		ditherOverride,
		metricOverride,
		...styles,
		cache,
	});
	cleanFilterStyle(nextProps, nextProps.src !== props.src);
}

async function rewriteNode(
	node: React.ReactNode,
	policy: ImageDitherPolicy,
	cache: Map<string, Promise<string>>,
): Promise<React.ReactNode> {
	if (!React.isValidElement(node)) return node;

	const props = node.props as ImageProps;
	const type = node.type;

	if (typeof type === "function" && !isClassComponent(type)) {
		const rendered = await Promise.resolve(
			(type as FunctionComponent)(props as Record<string, unknown>),
		);
		return rewriteNode(rendered, policy, cache);
	}

	const nextProps: ImageProps = { ...props };
	const styles = getImageStyles(props);

	if (type === "img" && typeof props.src === "string") {
		await rewriteImgElement({
			props,
			nextProps,
			policy,
			styles,
			cache,
			src: props.src,
		});
	}

	if (
		(type === "img" || type === "source") &&
		typeof props.srcSet === "string"
	) {
		nextProps.srcSet = await rewriteSrcSet({
			srcSet: props.srcSet,
			policy,
			...styles,
			cache,
		});
		cleanFilterStyle(nextProps, nextProps.srcSet !== props.srcSet);
	}

	if (props.children) {
		const children = await Promise.all(
			React.Children.toArray(props.children).map((child) =>
				rewriteNode(child, policy, cache),
			),
		);
		nextProps.children = children;
	}

	return React.cloneElement(node, nextProps);
}

export async function rewriteReactImagesForDevice(
	node: React.ReactElement,
	policy: ImageDitherPolicy,
): Promise<React.ReactElement> {
	if (policy.mode === "off") return node;
	const rewritten = await rewriteNode(node, policy, new Map());
	return React.isValidElement(rewritten) ? rewritten : node;
}

export async function rewritePageImagesForDevice(
	page: Page,
	policy: ImageDitherPolicy,
): Promise<void> {
	if (policy.mode === "off") return;

	const images = await page.evaluate(() =>
		Array.from(document.images)
			.map((image, index) => {
				const rect = image.getBoundingClientRect();
				const computed = window.getComputedStyle(image);
				const id = `byos-device-image-${index}`;
				image.dataset.byosDeviceImageId = id;
				const objectFit = computed.objectFit;
				let fit: "inside" | "cover" | "fill" | undefined;
				if (objectFit === "contain") {
					fit = "inside";
				} else if (objectFit === "cover") {
					fit = "cover";
				} else if (objectFit === "fill") {
					fit = "fill";
				}
				const filter = computed.filter === "none" ? undefined : computed.filter;
				return {
					id,
					src: image.currentSrc || image.src,
					width: Math.round(rect.width),
					height: Math.round(rect.height),
					fit,
					filter,
				};
			})
			.filter((image) => image.src),
	);

	const cache = new Map<string, Promise<string>>();
	const replacements = await Promise.all(
		images.map(async (image) => ({
			id: image.id,
			src: await prepareSrc({
				src: image.src,
				policy,
				width: image.width,
				height: image.height,
				fit: image.fit,
				filter: image.filter,
				cache,
			}),
		})),
	);

	await page.evaluate((nextImages) => {
		for (const image of nextImages) {
			const node = document.querySelector<HTMLImageElement>(
				`img[data-byos-device-image-id="${image.id}"]`,
			);
			if (!node || node.src === image.src) continue;
			node.src = image.src;
			node.removeAttribute("srcset");
			const picture = node.closest("picture");
			for (const source of Array.from(
				picture?.querySelectorAll("source") ?? [],
			)) {
				source.removeAttribute("srcset");
			}
		}
	}, replacements);
}
