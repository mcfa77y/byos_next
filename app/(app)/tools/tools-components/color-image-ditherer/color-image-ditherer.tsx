"use client";

import {
	Check,
	Columns2,
	Copy,
	Download,
	LayoutGrid,
	Loader2,
	Palette,
	RotateCcw,
	Sliders,
	Upload,
	ZoomIn,
	ZoomOut,
} from "lucide-react";
import React, {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import type { BoundingBox } from "@/lib/render/image-text-mask";
import { cn } from "@/lib/utils";
import {
	type AlgorithmScore,
	type ColorDitheringMethod,
	type ColorMetric,
	calculateQualityScores,
	type DitheredComparisonItem,
	encode24BitBmp,
	extractPaletteFromImage,
	generateAllDitheredVariations,
	hexToRgb,
	PRESET_PALETTES,
	processColorDithering,
	type QualityScores,
	type RGBColor,
	rankDitheringAlgorithms,
	rgbToHex,
} from "@/utils/color-dither";

function resolveBayerSize(size: number): 2 | 4 | 8 {
	if (size <= 2) return 2;
	if (size <= 4) return 4;
	return 8;
}

function formatRankPrefix(idx: number): string {
	if (idx === 0) return "🥇 ";
	if (idx === 1) return "🥈 ";
	if (idx === 2) return "🥉 ";
	return `${idx + 1}. `;
}

function drawHighlightBoxes(
	ctx: CanvasRenderingContext2D,
	boxes: BoundingBox[],
): void {
	ctx.save();
	ctx.lineWidth = 2;
	ctx.strokeStyle = "rgba(239, 68, 68, 0.9)";
	ctx.fillStyle = "rgba(239, 68, 68, 0.15)";
	for (const box of boxes) {
		ctx.strokeRect(box.x, box.y, box.width, box.height);
		ctx.fillRect(box.x, box.y, box.width, box.height);
	}
	ctx.restore();
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
	const { promise, resolve } = Promise.withResolvers<Blob | null>();
	canvas.toBlob(resolve, "image/png");
	return promise;
}

function renderCardBadge(item: DitheredComparisonItem) {
	if (item.isOriginal) {
		return (
			<span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
				Reference
			</span>
		);
	}
	if (!item.scores) return null;
	return (
		<div className="flex items-center gap-1">
			<span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
				{(item.scores.ssim * 100).toFixed(1)}% SSIM
			</span>
			<span className="font-mono text-[10px] text-muted-foreground">
				{item.scores.psnr} dB
			</span>
		</div>
	);
}

function renderCardActiveStatus(
	item: DitheredComparisonItem,
	currentMethod: ColorDitheringMethod,
	onSelect: (m: ColorDitheringMethod) => void,
) {
	if (item.isOriginal || !item.method) {
		return (
			<span className="text-[11px] text-muted-foreground">
				Original Pre-filtered
			</span>
		);
	}
	if (item.method === currentMethod) {
		return (
			<span className="inline-flex items-center gap-1 text-[11px] font-medium text-primary">
				<Check className="h-3.5 w-3.5" />
				Active
			</span>
		);
	}
	return (
		<Button
			type="button"
			variant="outline"
			size="sm"
			onClick={() => onSelect(item.method as ColorDitheringMethod)}
			className="h-6 px-2 text-[11px]"
		>
			Select as Active
		</Button>
	);
}

function applyColorAdjustments(
	data: Uint8ClampedArray,
	brightness: number,
	contrast: number,
	saturation: number,
): void {
	const s = saturation / 100;
	const contrastFactor = (259 * (contrast + 255)) / (255 * (259 - contrast));

	for (let i = 0; i < data.length; i += 4) {
		let r = (data[i] ?? 0) + brightness;
		let g = (data[i + 1] ?? 0) + brightness;
		let bl = (data[i + 2] ?? 0) + brightness;

		r = contrastFactor * (r - 128) + 128;
		g = contrastFactor * (g - 128) + 128;
		bl = contrastFactor * (bl - 128) + 128;

		if (s !== 1) {
			const gray = 0.299 * r + 0.587 * g + 0.114 * bl;
			r = gray + (r - gray) * s;
			g = gray + (g - gray) * s;
			bl = gray + (bl - gray) * s;
		}

		data[i] = Math.max(0, Math.min(255, r));
		data[i + 1] = Math.max(0, Math.min(255, g));
		data[i + 2] = Math.max(0, Math.min(255, bl));
	}
}

interface ComparisonCardProps {
	readonly item: DitheredComparisonItem & { dataUrl: string };
	readonly currentMethod: ColorDitheringMethod;
	readonly onSelectMethod: (method: ColorDitheringMethod) => void;
	readonly onDownloadPng: (
		item: DitheredComparisonItem & { dataUrl: string },
	) => void;
	readonly onDownloadBmp: (item: DitheredComparisonItem) => void;
}

function parseCustomHexColors(input: string): RGBColor[] {
	const tokens = input.split(/[\s,;]+/);
	const colors: RGBColor[] = [];
	for (const token of tokens) {
		const rgb = hexToRgb(token);
		if (rgb) colors.push(rgb);
	}
	if (colors.length > 0) return colors;
	return [
		[0, 0, 0],
		[255, 255, 255],
	];
}

function renderVariationsToDataUrls(
	variations: DitheredComparisonItem[],
	width: number,
	height: number,
): Array<DitheredComparisonItem & { dataUrl: string }> {
	const renderCanvas = document.createElement("canvas");
	renderCanvas.width = width;
	renderCanvas.height = height;
	const rCtx = renderCanvas.getContext("2d");
	if (!rCtx) return [];

	const cardsWithDataUrl: Array<DitheredComparisonItem & { dataUrl: string }> =
		[];
	for (const variation of variations) {
		const imgData = rCtx.createImageData(width, height);
		imgData.data.set(variation.data);
		rCtx.putImageData(imgData, 0, 0);
		cardsWithDataUrl.push({
			...variation,
			dataUrl: renderCanvas.toDataURL("image/png"),
		});
	}
	return cardsWithDataUrl;
}

function triggerFileDownload(url: string, filename: string): void {
	const link = document.createElement("a");
	link.href = url;
	link.download = filename;
	link.click();
}

function triggerBmpDownload(
	rgba: Uint8ClampedArray | Uint8Array,
	width: number,
	height: number,
	filename: string,
): void {
	const bmp = encode24BitBmp(rgba, width, height);
	const bmpBuffer = new ArrayBuffer(bmp.byteLength);
	new Uint8Array(bmpBuffer).set(bmp);
	const blob = new Blob([bmpBuffer], { type: "image/bmp" });
	const url = URL.createObjectURL(blob);
	triggerFileDownload(url, filename);
	URL.revokeObjectURL(url);
}

function resolveActiveColors(
	paletteId: string,
	customColors: RGBColor[],
): RGBColor[] {
	if (paletteId === "custom") {
		return customColors;
	}
	const preset = PRESET_PALETTES.find((p) => p.id === paletteId);
	return (
		preset?.colors ??
		PRESET_PALETTES[0]?.colors ?? [
			[0, 0, 0],
			[255, 255, 255],
		]
	);
}

function extractPaletteFromImg(
	img: HTMLImageElement,
	count: number,
	metric: ColorMetric,
): RGBColor[] {
	const tempCanvas = document.createElement("canvas");
	tempCanvas.width = img.width;
	tempCanvas.height = img.height;
	const tempCtx = tempCanvas.getContext("2d");
	if (!tempCtx) return [];
	tempCtx.drawImage(img, 0, 0);
	const imgData = tempCtx.getImageData(
		0,
		0,
		tempCanvas.width,
		tempCanvas.height,
	);
	return extractPaletteFromImage(
		imgData.data,
		tempCanvas.width,
		tempCanvas.height,
		count,
		metric,
	);
}

function getAdjustedImageData(
	img: HTMLImageElement,
	brightness: number,
	contrast: number,
	saturation: number,
): ImageData | null {
	const tempCanvas = document.createElement("canvas");
	tempCanvas.width = img.width;
	tempCanvas.height = img.height;
	const tempCtx = tempCanvas.getContext("2d");
	if (!tempCtx) return null;

	tempCtx.clearRect(0, 0, img.width, img.height);
	tempCtx.drawImage(img, 0, 0, img.width, img.height);

	const imageData = tempCtx.getImageData(0, 0, img.width, img.height);
	applyColorAdjustments(imageData.data, brightness, contrast, saturation);
	return imageData;
}

function loadImageFromFile(
	file: File,
	onLoad: (img: HTMLImageElement) => void,
): void {
	const reader = new FileReader();
	reader.onload = (event) => {
		const img = new Image();
		img.crossOrigin = "anonymous";
		img.onload = () => onLoad(img);
		img.onerror = (err) => console.error("Image loading error:", err);
		img.src = event.target?.result as string;
	};
	reader.onerror = (err) => console.error("FileReader error:", err);
	reader.readAsDataURL(file);
}

interface RankingOptions {
	readonly brightness: number;
	readonly contrast: number;
	readonly saturation: number;
	readonly patternSize: number;
	readonly palette: RGBColor[];
	readonly colorMetric: ColorMetric;
	readonly diffusionStrength: number;
	readonly serpentine: boolean;
}

function computeAlgorithmRankings(
	img: HTMLImageElement,
	options: RankingOptions,
): AlgorithmScore[] | null {
	const { width, height } = img;
	const adjusted = getAdjustedImageData(
		img,
		options.brightness,
		options.contrast,
		options.saturation,
	);
	if (!adjusted) return null;

	const bayerSize = resolveBayerSize(options.patternSize);
	return rankDitheringAlgorithms(adjusted.data, {
		width,
		height,
		palette: options.palette,
		colorMetric: options.colorMetric,
		diffusionStrength: options.diffusionStrength / 100,
		bayerPatternSize: bayerSize,
		serpentine: options.serpentine,
	});
}

function ComparisonCard({
	item,
	currentMethod,
	onSelectMethod,
	onDownloadPng,
	onDownloadBmp,
}: ComparisonCardProps) {
	const isActive = item.method === currentMethod;
	return (
		<div
			className={cn(
				"flex flex-col justify-between rounded-xl border bg-card p-3 shadow-xs transition-colors",
				isActive &&
					!item.isOriginal &&
					"border-primary/60 ring-1 ring-primary/30",
			)}
		>
			<div>
				<div className="flex items-center justify-between gap-2 pb-2">
					<div className="flex items-center gap-1.5 truncate">
						<span className="text-xs font-semibold truncate">{item.name}</span>
						{isActive && !item.isOriginal && (
							<span className="rounded-full bg-primary/15 px-1.5 py-0.2 text-[9px] font-medium text-primary">
								Active
							</span>
						)}
					</div>
					{renderCardBadge(item)}
				</div>

				<div className="flex min-h-[160px] max-h-[260px] items-center justify-center overflow-hidden rounded-lg border bg-muted/30 p-1">
					{/* biome-ignore lint/performance/noImgElement: rendered in-memory canvas data URL */}
					<img
						src={item.dataUrl}
						alt={item.name}
						style={{ imageRendering: "pixelated" }}
						className="max-h-[240px] w-auto max-w-full object-contain"
					/>
				</div>
			</div>

			<div className="mt-3 flex items-center justify-between gap-1 border-t pt-2">
				{renderCardActiveStatus(item, currentMethod, onSelectMethod)}

				<div className="flex items-center gap-1">
					<Button
						type="button"
						variant="ghost"
						size="sm"
						onClick={() => onDownloadPng(item)}
						className="h-6 px-1.5 text-[10px]"
						title="Download PNG"
					>
						<Download className="mr-1 h-3 w-3" />
						PNG
					</Button>
					<Button
						type="button"
						variant="ghost"
						size="sm"
						onClick={() => onDownloadBmp(item)}
						className="h-6 px-1.5 text-[10px]"
						title="Download 24-bit BMP"
					>
						BMP
					</Button>
				</div>
			</div>
		</div>
	);
}

interface ComparisonGalleryProps {
	readonly isGenerating: boolean;
	readonly items: Array<DitheredComparisonItem & { dataUrl: string }>;
	readonly currentMethod: ColorDitheringMethod;
	readonly onSelectMethod: (method: ColorDitheringMethod) => void;
	readonly onDownloadPng: (
		item: DitheredComparisonItem & { dataUrl: string },
	) => void;
	readonly onDownloadBmp: (item: DitheredComparisonItem) => void;
}

function ComparisonGalleryView({
	isGenerating,
	items,
	currentMethod,
	onSelectMethod,
	onDownloadPng,
	onDownloadBmp,
}: ComparisonGalleryProps) {
	if (isGenerating) {
		return (
			<div className="relative w-full overflow-y-auto bg-muted/10 p-4 md:h-[650px] md:w-3/4">
				<div className="flex min-h-[400px] flex-col items-center justify-center gap-2 text-muted-foreground">
					<Loader2 className="h-6 w-6 animate-spin text-primary" />
					<span className="text-xs">
						Generating all 8 variations at full resolution...
					</span>
				</div>
			</div>
		);
	}
	return (
		<div className="relative w-full overflow-y-auto bg-muted/10 p-4 md:h-[650px] md:w-3/4">
			<div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
				{items.map((item) => (
					<ComparisonCard
						key={item.id}
						item={item}
						currentMethod={currentMethod}
						onSelectMethod={onSelectMethod}
						onDownloadPng={onDownloadPng}
						onDownloadBmp={onDownloadBmp}
					/>
				))}
			</div>
		</div>
	);
}

function PreservationStatus({
	isCompositing,
	compositeError,
	detectedBoxesCount,
	onRetry,
}: Readonly<{
	isCompositing: boolean;
	compositeError: string | null;
	detectedBoxesCount: number;
	onRetry: () => void;
}>) {
	if (isCompositing) {
		return (
			<span className="flex items-center gap-1 text-primary">
				<Loader2 className="h-3 w-3 animate-spin" />
				Detecting text...
			</span>
		);
	}
	if (compositeError) {
		return (
			<span className="flex items-center gap-1 text-destructive">
				Failed
				<Button
					type="button"
					variant="ghost"
					size="sm"
					onClick={onRetry}
					className="h-4 px-1 text-[10px]"
				>
					Retry
				</Button>
			</span>
		);
	}
	if (detectedBoxesCount > 0) {
		return (
			<span className="font-medium text-emerald-600 dark:text-emerald-400">
				{detectedBoxesCount} box{detectedBoxesCount === 1 ? "" : "es"} preserved
			</span>
		);
	}
	return <span className="text-muted-foreground">None detected</span>;
}

async function executePreserveTextBoxes({
	canvas,
	adjusted,
	width,
	height,
	activeColors,
	highlightBoxes,
	onSuccess,
	onError,
}: {
	canvas: HTMLCanvasElement;
	adjusted: ImageData;
	width: number;
	height: number;
	activeColors: RGBColor[];
	highlightBoxes: boolean;
	onSuccess: (
		boxes: BoundingBox[],
		compData: ImageData,
		score: QualityScores,
	) => void;
	onError: (err: unknown) => void;
}) {
	try {
		const origCanvas = document.createElement("canvas");
		origCanvas.width = width;
		origCanvas.height = height;
		const origCtx = origCanvas.getContext("2d");
		if (!origCtx) return;
		origCtx.putImageData(adjusted, 0, 0);

		const [origBlob, dithBlob] = await Promise.all([
			canvasToPngBlob(origCanvas),
			canvasToPngBlob(canvas),
		]);
		if (!origBlob || !dithBlob) return;

		const formData = new FormData();
		formData.append("original", origBlob, "original.png");
		formData.append("dithered", dithBlob, "dithered.png");
		formData.append("palette", JSON.stringify(activeColors));

		const res = await fetch("/api/tools/composite-text", {
			method: "POST",
			body: formData,
		});
		if (!res.ok) throw new Error(`Server status ${res.status}`);

		const data = await res.json();
		const boxes: BoundingBox[] = data.boxes ?? [];

		if (data.composited) {
			const compImg = new Image();
			compImg.onload = () => {
				const currentCtx = canvas.getContext("2d");
				if (!currentCtx) return;
				currentCtx.drawImage(compImg, 0, 0);
				const compData = currentCtx.getImageData(0, 0, width, height);
				const compScore = calculateQualityScores(
					adjusted.data,
					compData.data,
					width,
					height,
				);
				if (highlightBoxes && boxes.length > 0) {
					drawHighlightBoxes(currentCtx, boxes);
				}
				onSuccess(boxes, compData, compScore);
			};
			compImg.src = data.composited;
		}
	} catch (err) {
		onError(err);
	}
}

async function fetchBatchComparisonCards({
	adjusted,
	width,
	height,
	activeColors,
	colorMetric,
	diffusionStrength,
	bayerSize,
	serpentine,
}: {
	adjusted: ImageData;
	width: number;
	height: number;
	activeColors: RGBColor[];
	colorMetric: ColorMetric;
	diffusionStrength: number;
	bayerSize: 2 | 4 | 8;
	serpentine: boolean;
}): Promise<{
	items: Array<DitheredComparisonItem & { dataUrl: string }>;
	boxes: BoundingBox[];
} | null> {
	try {
		const tempCanvas = document.createElement("canvas");
		tempCanvas.width = width;
		tempCanvas.height = height;
		const tempCtx = tempCanvas.getContext("2d");
		if (!tempCtx) return null;
		tempCtx.putImageData(adjusted, 0, 0);
		const blob = await canvasToPngBlob(tempCanvas);
		if (!blob) return null;

		const formData = new FormData();
		formData.append("original", blob, "original.png");
		formData.append("palette", JSON.stringify(activeColors));
		formData.append("batch", "true");
		formData.append("colorMetric", colorMetric);
		formData.append("diffusionStrength", String(diffusionStrength / 100));
		formData.append("bayerPatternSize", String(bayerSize));
		formData.append("serpentine", String(serpentine));

		const response = await fetch("/api/tools/composite-text", {
			method: "POST",
			body: formData,
		});

		if (!response.ok) return null;
		const data = await response.json();
		if (Array.isArray(data.items)) {
			return {
				items: data.items,
				boxes: Array.isArray(data.boxes) ? data.boxes : [],
			};
		}
	} catch (err) {
		console.warn(
			"[color-image-ditherer] Server batch compositing failed, falling back to local:",
			err,
		);
	}
	return null;
}

async function copyCanvasAsBase64(
	canvas: HTMLCanvasElement | null,
	onSuccess: () => void,
	onError: (err: unknown) => void,
): Promise<void> {
	if (!canvas) return;
	try {
		const base64Data = canvas.toDataURL("image/png");
		await navigator.clipboard.writeText(base64Data);
		onSuccess();
	} catch (err) {
		onError(err);
	}
}

export default function ColorImageDitherer() {
	const [originalImage, setOriginalImage] = useState<HTMLImageElement | null>(
		null,
	);
	const [selectedPaletteId, setSelectedPaletteId] = useState<string>("inky-7");
	const [customHexInput, setCustomHexInput] = useState<string>(
		"#000000, #FFFFFF, #FF0000, #00FF00, #0000FF, #FFFF00, #FFA500",
	);
	const [ditheringMethod, setDitheringMethod] =
		useState<ColorDitheringMethod>("floydSteinberg");
	const [colorMetric, setColorMetric] = useState<ColorMetric>("ciede2000");
	const [diffusionStrength, setDiffusionStrength] = useState<number[]>([100]);
	const [patternSize, setPatternSize] = useState<number[]>([4]);
	const [serpentine, setSerpentine] = useState<boolean>(true);
	const [brightness, setBrightness] = useState<number[]>([0]);
	const [contrast, setContrast] = useState<number[]>([0]);
	const [saturation, setSaturation] = useState<number[]>([120]);
	const [zoom, setZoom] = useState<number>(1);
	const [showControls, setShowControls] = useState<boolean>(true);
	const [copyStatus, setCopyStatus] = useState<string>("");
	const [currentScore, setCurrentScore] = useState<QualityScores | null>(null);
	const [algorithmRanks, setAlgorithmRanks] = useState<AlgorithmScore[] | null>(
		null,
	);
	const [isRanking, setIsRanking] = useState<boolean>(false);
	const [viewMode, setViewMode] = useState<"single" | "compare">("single");
	const [comparisonItems, setComparisonItems] = useState<
		Array<DitheredComparisonItem & { dataUrl: string }>
	>([]);
	const [isGeneratingComparison, setIsGeneratingComparison] =
		useState<boolean>(false);
	const [preserveTextBoxes, setPreserveTextBoxes] = useState<boolean>(true);
	const [highlightBoxes, setHighlightBoxes] = useState<boolean>(false);
	const [detectedBoxes, setDetectedBoxes] = useState<BoundingBox[]>([]);
	const [isCompositing, setIsCompositing] = useState<boolean>(false);
	const [compositeError, setCompositeError] = useState<string | null>(null);

	const cleanCompositedDataRef = useRef<ImageData | null>(null);
	const compositingTimeoutRef = useRef<NodeJS.Timeout | undefined>(undefined);

	const canvasRef = useRef<HTMLCanvasElement>(null);
	const fileInputRef = useRef<HTMLInputElement>(null);
	const containerRef = useRef<HTMLDivElement>(null);

	// Parse custom colors from text input
	const customColors = useMemo<RGBColor[]>(
		() => parseCustomHexColors(customHexInput),
		[customHexInput],
	);

	// Resolved current palette colors
	const activeColors = useMemo(
		() => resolveActiveColors(selectedPaletteId, customColors),
		[selectedPaletteId, customColors],
	);

	const handleExtractPalette = useCallback(
		(count: number) => {
			if (!originalImage) return;
			const extracted = extractPaletteFromImg(
				originalImage,
				count,
				colorMetric,
			);
			if (extracted.length === 0) return;
			const hexString = extracted.map(rgbToHex).join(", ");
			setCustomHexInput(hexString);
			setSelectedPaletteId("custom");
		},
		[originalImage, colorMetric],
	);

	const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		if (!file) return;
		loadImageFromFile(file, (img) => {
			setOriginalImage(img);
			setAlgorithmRanks(null);
		});
		e.target.value = "";
	};

	const applyDithering = useCallback(() => {
		if (!originalImage || !canvasRef.current) return;

		const canvas = canvasRef.current;
		const ctx = canvas.getContext("2d");
		if (!ctx) return;

		const { width, height } = originalImage;
		canvas.width = width;
		canvas.height = height;

		const adjusted = getAdjustedImageData(
			originalImage,
			brightness[0] ?? 0,
			contrast[0] ?? 0,
			saturation[0] ?? 100,
		);
		if (!adjusted) return;

		const bayerSize = resolveBayerSize(patternSize[0] ?? 4);

		const ditheredData = processColorDithering(adjusted.data, {
			width,
			height,
			palette: activeColors,
			method: ditheringMethod,
			colorMetric,
			diffusionStrength: (diffusionStrength[0] ?? 100) / 100,
			bayerPatternSize: bayerSize,
			serpentine,
		});

		const finalImageData = ctx.createImageData(width, height);
		finalImageData.data.set(ditheredData);
		ctx.putImageData(finalImageData, 0, 0);
		cleanCompositedDataRef.current = finalImageData;

		const scores = calculateQualityScores(
			adjusted.data,
			ditheredData,
			width,
			height,
		);
		setCurrentScore(scores);

		clearTimeout(compositingTimeoutRef.current);

		if (!preserveTextBoxes) {
			setDetectedBoxes([]);
			setCompositeError(null);
			setIsCompositing(false);
			return;
		}

		setIsCompositing(true);
		setCompositeError(null);

		compositingTimeoutRef.current = setTimeout(async () => {
			await executePreserveTextBoxes({
				canvas,
				adjusted,
				width,
				height,
				activeColors,
				highlightBoxes,
				onSuccess: (boxes, compData, compScore) => {
					setDetectedBoxes(boxes);
					cleanCompositedDataRef.current = compData;
					setCurrentScore(compScore);
					setIsCompositing(false);
				},
				onError: (err) => {
					console.warn("[color-image-ditherer] Text composite failed:", err);
					setCompositeError("Text preservation failed");
					setIsCompositing(false);
				},
			});
		}, 300);
	}, [
		originalImage,
		activeColors,
		ditheringMethod,
		colorMetric,
		diffusionStrength,
		patternSize,
		serpentine,
		brightness,
		contrast,
		saturation,
		preserveTextBoxes,
		highlightBoxes,
	]);

	const generateComparisonCards = useCallback(async () => {
		if (!originalImage) return;
		setIsGeneratingComparison(true);

		const { width, height } = originalImage;
		const adjusted = getAdjustedImageData(
			originalImage,
			brightness[0] ?? 0,
			contrast[0] ?? 0,
			saturation[0] ?? 100,
		);
		if (!adjusted) {
			setIsGeneratingComparison(false);
			return;
		}

		const bayerSize = resolveBayerSize(patternSize[0] ?? 4);

		if (preserveTextBoxes) {
			const batchResult = await fetchBatchComparisonCards({
				adjusted,
				width,
				height,
				activeColors,
				colorMetric,
				diffusionStrength: diffusionStrength[0] ?? 100,
				bayerSize,
				serpentine,
			});
			if (batchResult) {
				setComparisonItems(batchResult.items);
				setDetectedBoxes(batchResult.boxes);
				setIsGeneratingComparison(false);
				return;
			}
		}

		const variations = generateAllDitheredVariations(adjusted.data, {
			width,
			height,
			palette: activeColors,
			colorMetric,
			diffusionStrength: (diffusionStrength[0] ?? 100) / 100,
			bayerPatternSize: bayerSize,
			serpentine,
		});

		const cardsWithDataUrl = renderVariationsToDataUrls(
			variations,
			width,
			height,
		);
		setComparisonItems(cardsWithDataUrl);
		setIsGeneratingComparison(false);
	}, [
		originalImage,
		brightness,
		contrast,
		saturation,
		patternSize,
		activeColors,
		colorMetric,
		diffusionStrength,
		serpentine,
		preserveTextBoxes,
	]);

	const handleRankAlgorithms = useCallback(() => {
		if (!originalImage) return;

		if (comparisonItems.length > 0) {
			const ranked: AlgorithmScore[] = [];
			for (const item of comparisonItems) {
				if (!item.isOriginal && item.method && item.scores) {
					ranked.push({
						method: item.method,
						name: item.name,
						ssim: item.scores.ssim,
						psnr: item.scores.psnr,
					});
				}
			}
			ranked.sort((a, b) => b.ssim - a.ssim);
			setAlgorithmRanks(ranked);
			return;
		}

		setIsRanking(true);

		setTimeout(() => {
			const ranked = computeAlgorithmRankings(originalImage, {
				brightness: brightness[0] ?? 0,
				contrast: contrast[0] ?? 0,
				saturation: saturation[0] ?? 100,
				patternSize: patternSize[0] ?? 4,
				palette: activeColors,
				colorMetric,
				diffusionStrength: diffusionStrength[0] ?? 100,
				serpentine,
			});
			if (ranked) setAlgorithmRanks(ranked);
			setIsRanking(false);
		}, 10);
	}, [
		originalImage,
		comparisonItems,
		brightness,
		contrast,
		saturation,
		patternSize,
		activeColors,
		colorMetric,
		diffusionStrength,
		serpentine,
	]);

	const downloadCardPng = useCallback(
		(item: DitheredComparisonItem & { dataUrl: string }) => {
			triggerFileDownload(
				item.dataUrl,
				`color-dithered-${item.id}-${selectedPaletteId}.png`,
			);
		},
		[selectedPaletteId],
	);

	const downloadCardBmp = useCallback(
		(item: DitheredComparisonItem) => {
			if (!originalImage) return;
			triggerBmpDownload(
				item.data,
				originalImage.width,
				originalImage.height,
				`color-dithered-${item.id}-${selectedPaletteId}.bmp`,
			);
		},
		[originalImage, selectedPaletteId],
	);

	const downloadAsPNG = () => {
		if (!canvasRef.current) return;
		const canvas = canvasRef.current;
		const ctx = canvas.getContext("2d");
		if (cleanCompositedDataRef.current && ctx && highlightBoxes) {
			ctx.putImageData(cleanCompositedDataRef.current, 0, 0);
			triggerFileDownload(
				canvas.toDataURL("image/png"),
				`color-dithered-${selectedPaletteId}.png`,
			);
			drawHighlightBoxes(ctx, detectedBoxes);
		} else {
			triggerFileDownload(
				canvas.toDataURL("image/png"),
				`color-dithered-${selectedPaletteId}.png`,
			);
		}
	};

	const downloadAsBMP = () => {
		if (!canvasRef.current) return;
		const canvas = canvasRef.current;
		const ctx = canvas.getContext("2d");
		if (!ctx) return;
		if (cleanCompositedDataRef.current && highlightBoxes) {
			ctx.putImageData(cleanCompositedDataRef.current, 0, 0);
			const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
			triggerBmpDownload(
				imageData.data,
				canvas.width,
				canvas.height,
				`color-dithered-${selectedPaletteId}.bmp`,
			);
			drawHighlightBoxes(ctx, detectedBoxes);
		} else {
			const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
			triggerBmpDownload(
				imageData.data,
				canvas.width,
				canvas.height,
				`color-dithered-${selectedPaletteId}.bmp`,
			);
		}
	};

	const copyAsBase64 = () => {
		if (!canvasRef.current) return;
		const canvas = canvasRef.current;
		const ctx = canvas.getContext("2d");
		if (cleanCompositedDataRef.current && ctx && highlightBoxes) {
			ctx.putImageData(cleanCompositedDataRef.current, 0, 0);
			copyCanvasAsBase64(
				canvas,
				() => {
					setCopyStatus("Copied!");
					setTimeout(() => setCopyStatus(""), 2000);
					drawHighlightBoxes(ctx, detectedBoxes);
				},
				(err) => {
					console.error("Error copying base64:", err);
					setCopyStatus("Failed to copy");
					setTimeout(() => setCopyStatus(""), 2000);
					drawHighlightBoxes(ctx, detectedBoxes);
				},
			);
		} else {
			copyCanvasAsBase64(
				canvasRef.current,
				() => {
					setCopyStatus("Copied!");
					setTimeout(() => setCopyStatus(""), 2000);
				},
				(err) => {
					console.error("Error copying base64:", err);
					setCopyStatus("Failed to copy");
					setTimeout(() => setCopyStatus(""), 2000);
				},
			);
		}
	};

	const resetAdjustments = () => {
		setBrightness([0]);
		setContrast([0]);
		setSaturation([120]);
		setDiffusionStrength([100]);
	};

	const zoomIn = () => setZoom((prev) => Math.min(prev + 0.25, 5));
	const zoomOut = () => setZoom((prev) => Math.max(prev - 0.25, 0.25));

	const handleFileInputClick = () => {
		if (fileInputRef.current) {
			fileInputRef.current.value = "";
			fileInputRef.current.click();
		}
	};

	useEffect(() => {
		if (originalImage) applyDithering();
	}, [originalImage, applyDithering]);

	useEffect(() => {
		if (!canvasRef.current || !cleanCompositedDataRef.current) return;
		const canvas = canvasRef.current;
		const ctx = canvas.getContext("2d");
		if (!ctx) return;

		ctx.putImageData(cleanCompositedDataRef.current, 0, 0);
		if (highlightBoxes && detectedBoxes.length > 0) {
			drawHighlightBoxes(ctx, detectedBoxes);
		}
	}, [highlightBoxes, detectedBoxes]);

	useEffect(() => {
		if (originalImage && viewMode === "compare") {
			generateComparisonCards();
		}
	}, [originalImage, viewMode, generateComparisonCards]);

	return (
		<div ref={containerRef} className="w-full">
			<input
				ref={fileInputRef}
				type="file"
				accept="image/*"
				onChange={handleImageUpload}
				className="hidden"
			/>

			{originalImage ? (
				<div className="overflow-hidden rounded-2xl border bg-card">
					{/* Top View Mode & Fidelity Header Bar */}
					<div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/20 px-4 py-2">
						<div className="flex items-center gap-1.5 rounded-lg border bg-muted/50 p-1">
							<Button
								type="button"
								variant={viewMode === "single" ? "secondary" : "ghost"}
								size="sm"
								onClick={() => setViewMode("single")}
								className="h-7 gap-1.5 px-2.5 text-xs font-medium"
							>
								<Columns2 className="h-3.5 w-3.5" />
								Single Canvas
							</Button>
							<Button
								type="button"
								variant={viewMode === "compare" ? "secondary" : "ghost"}
								size="sm"
								onClick={() => setViewMode("compare")}
								className="h-7 gap-1.5 px-2.5 text-xs font-medium"
							>
								<LayoutGrid className="h-3.5 w-3.5" />
								Compare All (8)
							</Button>
						</div>

						{viewMode === "single" ? (
							<div className="flex items-center gap-3 text-xs">
								{currentScore && (
									<span className="text-[11px] text-muted-foreground">
										Fidelity:{" "}
										<span className="font-semibold text-foreground">
											{(currentScore.ssim * 100).toFixed(1)}% SSIM
										</span>{" "}
										({currentScore.psnr} dB)
									</span>
								)}
								<div className="flex items-center gap-1">
									<Button
										variant="ghost"
										size="icon"
										onClick={zoomOut}
										className="h-7 w-7"
										title="Zoom out"
									>
										<ZoomOut className="h-3.5 w-3.5" />
									</Button>
									<Button
										variant="ghost"
										size="icon"
										onClick={zoomIn}
										className="h-7 w-7"
										title="Zoom in"
									>
										<ZoomIn className="h-3.5 w-3.5" />
									</Button>
								</div>
							</div>
						) : (
							<div className="flex items-center gap-2 text-xs text-muted-foreground">
								<span>Original Reference + 7 Dithered Algorithms</span>
							</div>
						)}
					</div>

					<div className="flex flex-col md:flex-row">
						{/* Main Viewport: Single Canvas OR All Algorithms Gallery */}
						{viewMode === "single" ? (
							<button
								type="button"
								className="relative w-full cursor-pointer overflow-auto border-0 bg-muted/20 p-0 md:h-[650px] md:w-3/4"
								onClick={() => setShowControls(!showControls)}
							>
								<div className="flex min-h-[400px] items-center justify-center p-4 md:h-full">
									<canvas
										ref={canvasRef}
										style={{
											transform: `scale(${zoom})`,
											transition: "transform 0.15s ease-out",
											imageRendering: "pixelated",
										}}
										className="max-w-none shadow-md"
									/>
								</div>
							</button>
						) : (
							<ComparisonGalleryView
								isGenerating={isGeneratingComparison}
								items={comparisonItems}
								currentMethod={ditheringMethod}
								onSelectMethod={setDitheringMethod}
								onDownloadPng={downloadCardPng}
								onDownloadBmp={downloadCardBmp}
							/>
						)}

						{/* Controls Panel */}
						<div className="w-full border-t md:w-1/4 md:border-l md:border-t-0">
							<div className="flex items-center justify-between gap-2 border-b bg-muted/30 px-4 py-2">
								<div className="flex items-center gap-2">
									<Sliders className="h-3.5 w-3.5 text-muted-foreground" />
									<h3 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
										Palette & Controls
									</h3>
								</div>
								<div className="flex gap-1">
									<Button
										variant="ghost"
										size="icon"
										onClick={zoomOut}
										className="h-7 w-7"
										title="Zoom out"
									>
										<ZoomOut className="h-3.5 w-3.5" />
									</Button>
									<Button
										variant="ghost"
										size="icon"
										onClick={zoomIn}
										className="h-7 w-7"
										title="Zoom in"
									>
										<ZoomIn className="h-3.5 w-3.5" />
									</Button>
								</div>
							</div>

							<div className="space-y-4 p-4 text-xs">
								{/* Palette Selector */}
								<div className="space-y-1.5">
									<label htmlFor="color-palette" className="font-medium">
										Color Palette
									</label>
									<Select
										value={selectedPaletteId}
										onValueChange={setSelectedPaletteId}
									>
										<SelectTrigger id="color-palette" className="h-8 text-xs">
											<SelectValue placeholder="Select palette" />
										</SelectTrigger>
										<SelectContent>
											{PRESET_PALETTES.map((preset) => (
												<SelectItem
													key={preset.id}
													value={preset.id}
													className="text-xs"
												>
													{preset.name} ({preset.colors.length}c)
												</SelectItem>
											))}
											<SelectItem value="custom" className="text-xs">
												Custom Hex Palette...
											</SelectItem>
										</SelectContent>
									</Select>
								</div>

								{/* Custom Palette Input */}
								{selectedPaletteId === "custom" && (
									<div className="space-y-1">
										<label htmlFor="custom-palette-hex" className="font-medium">
											Hex Colors (comma/space separated)
										</label>
										<Input
											id="custom-palette-hex"
											value={customHexInput}
											onChange={(e) => setCustomHexInput(e.target.value)}
											placeholder="#000000, #FFFFFF, #FF0000"
											className="h-8 text-xs font-mono"
										/>
									</div>
								)}

								{/* Auto-Extract from Image */}
								{originalImage && (
									<div className="space-y-1 pt-1">
										<span className="text-muted-foreground">
											Auto Extract from Image:
										</span>
										<div className="flex gap-1.5 pt-0.5">
											<Button
												variant="outline"
												size="sm"
												className="h-6 px-2 text-[10px]"
												onClick={() => handleExtractPalette(4)}
											>
												4 Colors
											</Button>
											<Button
												variant="outline"
												size="sm"
												className="h-6 px-2 text-[10px]"
												onClick={() => handleExtractPalette(8)}
											>
												8 Colors
											</Button>
											<Button
												variant="outline"
												size="sm"
												className="h-6 px-2 text-[10px]"
												onClick={() => handleExtractPalette(16)}
											>
												16 Colors
											</Button>
										</div>
									</div>
								)}

								{/* Palette Swatches */}
								<div className="space-y-1">
									<span className="text-muted-foreground">
										Active Colors ({activeColors.length}):
									</span>
									<div className="flex flex-wrap gap-1 pt-1">
										{activeColors.map((color, idx) => {
											const hex = rgbToHex(color);
											return (
												<div
													key={`${hex}-${idx}`}
													title={hex}
													className="h-4 w-4 rounded-full border border-black/20 shadow-xs"
													style={{ backgroundColor: hex }}
												/>
											);
										})}
									</div>
								</div>

								{/* Dithering Method */}
								<div className="space-y-1.5 pt-2">
									<label htmlFor="dithering-method" className="font-medium">
										Dithering Algorithm
									</label>
									<Select
										value={ditheringMethod}
										onValueChange={(val) =>
											setDitheringMethod(val as ColorDitheringMethod)
										}
									>
										<SelectTrigger
											id="dithering-method"
											className="h-8 text-xs"
										>
											<SelectValue placeholder="Select algorithm" />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="floydSteinberg" className="text-xs">
												Floyd-Steinberg (Error Diffusion)
											</SelectItem>
											<SelectItem value="atkinson" className="text-xs">
												Atkinson (Retro Classic)
											</SelectItem>
											<SelectItem value="stucki" className="text-xs">
												Stucki (Crisp Edges)
											</SelectItem>
											<SelectItem value="sierra" className="text-xs">
												Sierra Lite (Balanced)
											</SelectItem>
											<SelectItem value="burkes" className="text-xs">
												Burkes (Smooth Diffusion)
											</SelectItem>
											<SelectItem value="bayer" className="text-xs">
												Ordered (Bayer Matrix)
											</SelectItem>
											<SelectItem value="threshold" className="text-xs">
												Nearest Color (No Dither)
											</SelectItem>
										</SelectContent>
									</Select>
								</div>

								{/* Color Distance Metric */}
								<div className="space-y-1.5 pt-1">
									<label htmlFor="color-metric" className="font-medium">
										Color Metric
									</label>
									<Select
										value={colorMetric}
										onValueChange={(val) => setColorMetric(val as ColorMetric)}
									>
										<SelectTrigger id="color-metric" className="h-8 text-xs">
											<SelectValue placeholder="Select metric" />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="ciede2000" className="text-xs">
												CIEDE2000 (Perceptual - Recommended)
											</SelectItem>
											<SelectItem value="euclidean_bt709" className="text-xs">
												Euclidean BT.709 (Fast &amp; Vibrant)
											</SelectItem>
											<SelectItem value="cie94" className="text-xs">
												CIE94 Graphic Arts (Perceptual)
											</SelectItem>
											<SelectItem value="manhattan" className="text-xs">
												Manhattan (Taxicab - Fastest)
											</SelectItem>
										</SelectContent>
									</Select>
								</div>

								{/* Quality / Fidelity Score Badge */}
								{currentScore && (
									<div className="space-y-1.5 pt-1">
										<div className="flex items-center justify-between rounded-md border bg-muted/40 px-2.5 py-1.5 text-xs">
											<div className="flex items-center gap-1.5">
												<span className="font-medium text-[11px]">
													Similarity:
												</span>
												<span className="font-semibold text-primary">
													{(currentScore.ssim * 100).toFixed(1)}% SSIM
												</span>
											</div>
											<span className="font-mono text-[10px] text-muted-foreground">
												PSNR: {currentScore.psnr} dB
											</span>
										</div>
										<Button
											variant="outline"
											size="sm"
											className="h-7 w-full text-xs"
											onClick={handleRankAlgorithms}
											disabled={isRanking}
										>
											{isRanking
												? "Scoring Algorithms..."
												: "Rank Algorithms by Similarity"}
										</Button>
									</div>
								)}

								{/* Algorithm Leaderboard */}
								{algorithmRanks && (
									<div className="space-y-1.5 rounded-lg border bg-muted/20 p-2.5">
										<div className="flex items-center justify-between">
											<span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
												Algorithm Leaderboard
											</span>
											<button
												type="button"
												onClick={() => setAlgorithmRanks(null)}
												className="text-[10px] text-muted-foreground hover:text-foreground"
											>
												✕
											</button>
										</div>
										<div className="space-y-1">
											{algorithmRanks.map((rank, idx) => (
												<button
													key={rank.method}
													type="button"
													onClick={() => setDitheringMethod(rank.method)}
													className={cn(
														"flex w-full items-center justify-between rounded px-2 py-1 text-left text-[11px] transition-colors",
														ditheringMethod === rank.method
															? "bg-primary/15 font-semibold text-primary"
															: "hover:bg-muted/50",
													)}
												>
													<span className="truncate">
														{formatRankPrefix(idx)}
														{rank.name}
													</span>
													<span className="font-mono text-[10px]">
														{(rank.ssim * 100).toFixed(1)}%
													</span>
												</button>
											))}
										</div>
									</div>
								)}

								{/* Error Diffusion Strength */}
								{(ditheringMethod === "floydSteinberg" ||
									ditheringMethod === "atkinson") && (
									<div className="space-y-1">
										<div className="flex justify-between">
											<label
												htmlFor="diffusion-strength"
												className="font-medium"
											>
												Diffusion Strength
											</label>
											<span className="text-muted-foreground">
												{diffusionStrength[0]}%
											</span>
										</div>
										<Slider
											id="diffusion-strength"
											value={diffusionStrength}
											min={10}
											max={100}
											step={5}
											onValueChange={setDiffusionStrength}
											className="h-4"
										/>
									</div>
								)}

								{/* Bayer Pattern Size */}
								{ditheringMethod === "bayer" && (
									<div className="space-y-1">
										<div className="flex justify-between">
											<label htmlFor="pattern-size" className="font-medium">
												Pattern Size
											</label>
											<span className="text-muted-foreground">
												{patternSize[0]}x{patternSize[0]}
											</span>
										</div>
										<Slider
											id="pattern-size"
											value={patternSize}
											min={2}
											max={8}
											step={2}
											onValueChange={setPatternSize}
											className="h-4"
										/>
									</div>
								)}

								{/* Serpentine Scan Toggle */}
								{(ditheringMethod === "floydSteinberg" ||
									ditheringMethod === "atkinson") && (
									<div className="flex items-center justify-between pt-1">
										<label
											htmlFor="serpentine-toggle"
											className="font-medium cursor-pointer"
										>
											Serpentine Scanning
										</label>
										<Switch
											id="serpentine-toggle"
											checked={serpentine}
											onCheckedChange={setSerpentine}
										/>
									</div>
								)}

								{/* Text Box Preservation */}
								<div className="space-y-1.5 border-t pt-2.5">
									<div className="flex items-center justify-between">
										<div className="flex flex-col">
											<label
												htmlFor="preserve-text-toggle"
												className="font-medium cursor-pointer text-xs"
											>
												Preserve Text Boxes
											</label>
											<span className="text-[10px] text-muted-foreground">
												Snap typewriter labels & captions
											</span>
										</div>
										<Switch
											id="preserve-text-toggle"
											checked={preserveTextBoxes}
											onCheckedChange={setPreserveTextBoxes}
										/>
									</div>

									{preserveTextBoxes && (
										<div className="rounded-md bg-muted/40 p-2 text-[11px] space-y-1.5">
											<div className="flex items-center justify-between">
												<span className="text-muted-foreground">Status:</span>
												<PreservationStatus
													isCompositing={isCompositing}
													compositeError={compositeError}
													detectedBoxesCount={detectedBoxes.length}
													onRetry={applyDithering}
												/>
											</div>

											{detectedBoxes.length > 0 && (
												<div className="flex items-center justify-between pt-1 border-t border-border/50">
													<label
														htmlFor="highlight-boxes"
														className="text-[10px] text-muted-foreground cursor-pointer"
													>
														Highlight detected boxes
													</label>
													<Switch
														id="highlight-boxes"
														checked={highlightBoxes}
														onCheckedChange={setHighlightBoxes}
														className="scale-75"
													/>
												</div>
											)}
										</div>
									)}
								</div>

								{/* Adjustments: Brightness, Contrast, Saturation */}
								<div className="space-y-3 border-t pt-3">
									<div className="flex items-center justify-between">
										<span className="font-medium uppercase tracking-wider text-[10px] text-muted-foreground">
											Image Pre-Filter
										</span>
										<Button
											variant="ghost"
											size="sm"
											onClick={resetAdjustments}
											className="h-5 px-1 text-[10px] text-muted-foreground hover:text-foreground"
											title="Reset image adjustments"
										>
											<RotateCcw className="mr-1 h-2.5 w-2.5" />
											Reset
										</Button>
									</div>

									<div className="space-y-1">
										<div className="flex justify-between">
											<label
												htmlFor="brightness-slider"
												className="font-medium"
											>
												Brightness
											</label>
											<span className="text-muted-foreground">
												{brightness[0]}
											</span>
										</div>
										<Slider
											id="brightness-slider"
											value={brightness}
											min={-100}
											max={100}
											step={1}
											onValueChange={setBrightness}
											className="h-4"
										/>
									</div>

									<div className="space-y-1">
										<div className="flex justify-between">
											<label htmlFor="contrast-slider" className="font-medium">
												Contrast
											</label>
											<span className="text-muted-foreground">
												{contrast[0]}
											</span>
										</div>
										<Slider
											id="contrast-slider"
											value={contrast}
											min={-100}
											max={100}
											step={1}
											onValueChange={setContrast}
											className="h-4"
										/>
									</div>

									<div className="space-y-1">
										<div className="flex justify-between">
											<label
												htmlFor="saturation-slider"
												className="font-medium"
											>
												Saturation
											</label>
											<span className="text-muted-foreground">
												{saturation[0]}%
											</span>
										</div>
										<Slider
											id="saturation-slider"
											value={saturation}
											min={0}
											max={200}
											step={5}
											onValueChange={setSaturation}
											className="h-4"
										/>
									</div>
								</div>

								{/* Actions */}
								<div className="space-y-2 border-t pt-3">
									<Button
										variant="default"
										size="sm"
										onClick={downloadAsPNG}
										className="w-full h-8 text-xs"
									>
										<Download className="mr-1.5 h-3.5 w-3.5" />
										Download PNG
									</Button>
									<Button
										variant="outline"
										size="sm"
										onClick={downloadAsBMP}
										className="w-full h-8 text-xs"
									>
										<Download className="mr-1.5 h-3.5 w-3.5" />
										Download 24-bit BMP
									</Button>
									<Button
										variant="ghost"
										size="sm"
										onClick={copyAsBase64}
										className="w-full h-8 text-xs"
									>
										<Copy className="mr-1.5 h-3.5 w-3.5" />
										{copyStatus || "Copy Base64 Data URL"}
									</Button>
									<Button
										variant="secondary"
										size="sm"
										onClick={handleFileInputClick}
										className="w-full h-8 text-xs"
									>
										<Upload className="mr-1.5 h-3.5 w-3.5" />
										Change Image
									</Button>
								</div>
							</div>
						</div>
					</div>
				</div>
			) : (
				<button
					type="button"
					onClick={handleFileInputClick}
					className={cn(
						"flex w-full flex-col items-center justify-center gap-3 rounded-2xl border border-dashed bg-muted/20 px-6 py-16 text-center",
						"transition-colors hover:border-primary hover:bg-primary/5",
					)}
				>
					<div className="flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary">
						<Palette className="h-7 w-7" />
					</div>
					<div>
						<div className="text-base font-semibold">Upload an image</div>
						<p className="mt-1 text-sm text-muted-foreground">
							Select a color photo or artwork to dither into hardware and retro
							color palettes.
						</p>
					</div>
					<div className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-primary">
						<Upload className="h-4 w-4" />
						Browse files
					</div>
				</button>
			)}
		</div>
	);
}
