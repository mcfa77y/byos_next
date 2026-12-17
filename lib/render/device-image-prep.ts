import sharp from "sharp";
import {
	type PaletteReductionMode,
	quantizePngChannels,
	reducePngToPalette,
} from "@/lib/render/palette-reduction";
import type { DeviceProfile } from "@/lib/trmnl/device-profile";
import {
	deviceRenderTargetNeedsReduction,
	resolveDeviceRenderTarget,
} from "@/lib/trmnl/palette-colors";
import type { ColorMetric } from "@/utils/color-dither";

export type ImageFitMode = "fill" | "inside" | "cover" | "contain";

export type PrepareImageForDeviceInput = {
	src: string | Buffer | Uint8Array;
	profile: DeviceProfile;
	width?: number;
	height?: number;
	dither?: PaletteReductionMode;
	colorMetric?: ColorMetric;
	fit?: ImageFitMode;
	filter?: string;
	preserveTextBoxes?: boolean;
};

export type PreparedDeviceImage = {
	buffer: Buffer;
	dataUrl: string;
};

function parseDataUrl(src: string): Buffer | null {
	const match = /^data:([^;,]+)?(;base64)?,(.*)$/.exec(src);
	if (!match) return null;
	const [, , base64Flag, payload = ""] = match;
	return base64Flag
		? Buffer.from(payload, "base64")
		: Buffer.from(decodeURIComponent(payload));
}

async function loadImageSource(
	src: string | Buffer | Uint8Array,
): Promise<Buffer> {
	if (Buffer.isBuffer(src)) return src;
	if (src instanceof Uint8Array) return Buffer.from(src);

	const dataUrl = parseDataUrl(src);
	if (dataUrl) return dataUrl;

	const response = await fetch(src);
	if (!response.ok) {
		throw new Error(`Failed to fetch image ${src}: ${response.status}`);
	}
	return Buffer.from(await response.arrayBuffer());
}

function normalizeDimension(value: number | undefined): number | undefined {
	if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
		return undefined;
	}
	return Math.round(value);
}

function parseFilterParam(regex: RegExp, filter: string): number | undefined {
	const match = regex.exec(filter);
	if (!match?.[1]) return undefined;
	const parsed = Number.parseFloat(match[1]);
	return Number.isFinite(parsed) ? parsed : undefined;
}

function applyImageFilter(image: sharp.Sharp, filter: string): sharp.Sharp {
	let result = image;
	if (filter.includes("grayscale")) {
		result = result.grayscale();
	}

	const contrast = parseFilterParam(/contrast\(([\d.]+)\)/, filter);
	const brightness = parseFilterParam(/brightness\(([\d.]+)\)/, filter);
	if (contrast !== undefined || brightness !== undefined) {
		const c = contrast ?? 1;
		const b = brightness ?? 1;
		result = result.linear(c, 128 * (b - c));
	}

	const gamma = parseFilterParam(/gamma\(([\d.]+)\)/, filter);
	if (gamma && gamma > 0) {
		result = result.gamma(gamma);
	}

	const saturation = parseFilterParam(/saturate\(([\d.]+)\)/, filter);
	if (saturation !== undefined && saturation >= 0) {
		result = result.modulate({ saturation });
	}

	if (filter.includes("sharpen")) {
		const sigma = parseFilterParam(/sharpen\(([\d.]+)\)/, filter);
		result = sigma ? result.sharpen({ sigma }) : result.sharpen();
	}

	return result;
}

function resolveResizeFit(fit?: ImageFitMode): "fill" | "inside" | "cover" {
	if (fit === "fill") return "fill";
	if (fit === "cover") return "cover";
	return "inside";
}

async function normalizeImageToPng({
	buffer,
	width,
	height,
	fit,
	filter,
}: {
	buffer: Buffer;
	width?: number;
	height?: number;
	fit?: ImageFitMode;
	filter?: string;
}): Promise<Buffer> {
	const targetWidth = normalizeDimension(width);
	const targetHeight = normalizeDimension(height);
	let image = sharp(buffer).rotate().flatten({ background: "#ffffff" });

	if (filter) {
		image = applyImageFilter(image, filter);
	}

	if (targetWidth || targetHeight) {
		const resizeFit = resolveResizeFit(fit);
		image = image.resize(targetWidth, targetHeight, {
			fit: resizeFit,
			withoutEnlargement: fit === "inside",
		});
	}

	return image.png().toBuffer();
}

export async function prepareImageForDevice({
	src,
	profile,
	width,
	height,
	dither = "floyd-steinberg",
	colorMetric,
	fit,
	filter,
	preserveTextBoxes = false,
}: PrepareImageForDeviceInput): Promise<PreparedDeviceImage> {
	const source = await loadImageSource(src);
	const normalized = await normalizeImageToPng({
		buffer: source,
		width,
		height,
		fit,
		filter,
	});
	const target = resolveDeviceRenderTarget(profile.palette);

	let buffer = normalized;
	if (!deviceRenderTargetNeedsReduction(target)) {
		buffer = normalized;
	} else if (target.targetPalette) {
		buffer = await reducePngToPalette(
			normalized,
			target.targetPalette,
			dither,
			preserveTextBoxes,
			colorMetric,
		);
	} else if (
		typeof target.channelBitDepth === "number" &&
		target.channelBitDepth < 8
	) {
		buffer = await quantizePngChannels(normalized, target.channelBitDepth);
	}

	return {
		buffer,
		dataUrl: `data:image/png;base64,${buffer.toString("base64")}`,
	};
}
