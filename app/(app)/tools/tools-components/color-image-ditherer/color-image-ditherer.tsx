"use client";

import {
	Copy,
	Download,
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
import { cn } from "@/lib/utils";
import {
	type AlgorithmScore,
	calculateQualityScores,
	type ColorDitheringMethod,
	type ColorMetric,
	encode24BitBmp,
	extractPaletteFromImage,
	hexToRgb,
	PRESET_PALETTES,
	processColorDithering,
	type QualityScores,
	rankDitheringAlgorithms,
	type RGBColor,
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

	const canvasRef = useRef<HTMLCanvasElement>(null);
	const fileInputRef = useRef<HTMLInputElement>(null);
	const containerRef = useRef<HTMLDivElement>(null);

	// Parse custom colors from text input
	const customColors = useMemo<RGBColor[]>(() => {
		const tokens = customHexInput.split(/[\s,;]+/);
		const colors: RGBColor[] = [];
		for (const token of tokens) {
			const rgb = hexToRgb(token);
			if (rgb) colors.push(rgb);
		}
		return colors.length > 0
			? colors
			: [
					[0, 0, 0],
					[255, 255, 255],
				];
	}, [customHexInput]);

	// Resolved current palette colors
	const activeColors = useMemo<RGBColor[]>(() => {
		if (selectedPaletteId === "custom") {
			return customColors;
		}
		const preset = PRESET_PALETTES.find((p) => p.id === selectedPaletteId);
		return (
			preset?.colors ??
			PRESET_PALETTES[0]?.colors ?? [
				[0, 0, 0],
				[255, 255, 255],
			]
		);
	}, [selectedPaletteId, customColors]);

	const handleExtractPalette = useCallback(
		(count: number) => {
			if (!originalImage) return;
			const tempCanvas = document.createElement("canvas");
			tempCanvas.width = originalImage.width;
			tempCanvas.height = originalImage.height;
			const tempCtx = tempCanvas.getContext("2d");
			if (!tempCtx) return;
			tempCtx.drawImage(originalImage, 0, 0);
			const imgData = tempCtx.getImageData(
				0,
				0,
				tempCanvas.width,
				tempCanvas.height,
			);
			const extracted = extractPaletteFromImage(
				imgData.data,
				tempCanvas.width,
				tempCanvas.height,
				count,
				colorMetric,
			);
			const hexString = extracted.map(rgbToHex).join(", ");
			setCustomHexInput(hexString);
			setSelectedPaletteId("custom");
		},
		[originalImage, colorMetric],
	);

	const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		if (!file) return;

		const reader = new FileReader();
		reader.onload = (event) => {
			const img = new Image();
			img.crossOrigin = "anonymous";
			img.onload = () => setOriginalImage(img);
			img.onerror = (err) => console.error("Image loading error:", err);
			img.src = event.target?.result as string;
		};
		reader.onerror = (err) => console.error("FileReader error:", err);
		reader.readAsDataURL(file);
		e.target.value = "";
	};

	const applyDithering = useCallback(() => {
		if (!originalImage || !canvasRef.current) return;

		const canvas = canvasRef.current;
		const ctx = canvas.getContext("2d");
		if (!ctx) return;

		const width = originalImage.width;
		const height = originalImage.height;

		canvas.width = width;
		canvas.height = height;

		// Temporary canvas for pre-processing adjustments
		const tempCanvas = document.createElement("canvas");
		tempCanvas.width = width;
		tempCanvas.height = height;
		const tempCtx = tempCanvas.getContext("2d");
		if (!tempCtx) return;

		tempCtx.clearRect(0, 0, width, height);
		tempCtx.drawImage(originalImage, 0, 0, width, height);

		const imageData = tempCtx.getImageData(0, 0, width, height);
		const data = imageData.data;

		// Precompute brightness, contrast, and saturation factors
		const b = brightness[0] ?? 0;
		const c = contrast[0] ?? 0;
		const s = (saturation[0] ?? 100) / 100;
		const contrastFactor = (259 * (c + 255)) / (255 * (259 - c));

		for (let i = 0; i < data.length; i += 4) {
			let r = (data[i] ?? 0) + b;
			let g = (data[i + 1] ?? 0) + b;
			let bl = (data[i + 2] ?? 0) + b;

			r = contrastFactor * (r - 128) + 128;
			g = contrastFactor * (g - 128) + 128;
			bl = contrastFactor * (bl - 128) + 128;

			// Saturation adjustment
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

		tempCtx.putImageData(imageData, 0, 0);

		const preprocessedData = tempCtx.getImageData(0, 0, width, height);
		const bayerSize = resolveBayerSize(patternSize[0] ?? 4);

		const ditheredData = processColorDithering(preprocessedData.data, {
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

		const scores = calculateQualityScores(
			preprocessedData.data,
			ditheredData,
			width,
			height,
		);
		setCurrentScore(scores);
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
	]);

	const handleRankAlgorithms = useCallback(() => {
		if (!originalImage) return;
		setIsRanking(true);

		setTimeout(() => {
			const maxDim = 240;
			const scale = Math.min(
				1,
				maxDim / Math.max(originalImage.width, originalImage.height),
			);
			const benchWidth = Math.max(1, Math.round(originalImage.width * scale));
			const benchHeight = Math.max(1, Math.round(originalImage.height * scale));

			const benchCanvas = document.createElement("canvas");
			benchCanvas.width = benchWidth;
			benchCanvas.height = benchHeight;
			const bCtx = benchCanvas.getContext("2d");
			if (!bCtx) {
				setIsRanking(false);
				return;
			}

			bCtx.drawImage(originalImage, 0, 0, benchWidth, benchHeight);
			const imgData = bCtx.getImageData(0, 0, benchWidth, benchHeight);

			const b = brightness[0] ?? 0;
			const c = contrast[0] ?? 0;
			const s = (saturation[0] ?? 100) / 100;
			const contrastFactor = (259 * (c + 255)) / (255 * (259 - c));

			for (let i = 0; i < imgData.data.length; i += 4) {
				let r = (imgData.data[i] ?? 0) + b;
				let g = (imgData.data[i + 1] ?? 0) + b;
				let bl = (imgData.data[i + 2] ?? 0) + b;

				r = contrastFactor * (r - 128) + 128;
				g = contrastFactor * (g - 128) + 128;
				bl = contrastFactor * (bl - 128) + 128;

				if (s !== 1) {
					const gray = 0.299 * r + 0.587 * g + 0.114 * bl;
					r = gray + (r - gray) * s;
					g = gray + (g - gray) * s;
					bl = gray + (bl - gray) * s;
				}

				imgData.data[i] = Math.max(0, Math.min(255, r));
				imgData.data[i + 1] = Math.max(0, Math.min(255, g));
				imgData.data[i + 2] = Math.max(0, Math.min(255, bl));
			}

			const bayerSize = resolveBayerSize(patternSize[0] ?? 4);
			const ranked = rankDitheringAlgorithms(imgData.data, {
				width: benchWidth,
				height: benchHeight,
				palette: activeColors,
				colorMetric,
				diffusionStrength: (diffusionStrength[0] ?? 100) / 100,
				bayerPatternSize: bayerSize,
				serpentine,
			});

			setAlgorithmRanks(ranked);
			setIsRanking(false);
		}, 10);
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
	]);

	const downloadAsPNG = () => {
		if (!canvasRef.current) return;
		const link = document.createElement("a");
		link.href = canvasRef.current.toDataURL("image/png");
		link.download = `color-dithered-${selectedPaletteId}.png`;
		link.click();
	};

	const downloadAsBMP = () => {
		if (!canvasRef.current) return;
		const canvas = canvasRef.current;
		const width = canvas.width;
		const height = canvas.height;
		const ctx = canvas.getContext("2d");
		if (!ctx) return;

		const imageData = ctx.getImageData(0, 0, width, height);
		const bmp = encode24BitBmp(imageData.data, width, height);

		const bmpBuffer = new ArrayBuffer(bmp.byteLength);
		new Uint8Array(bmpBuffer).set(bmp);
		const blob = new Blob([bmpBuffer], { type: "image/bmp" });
		const link = document.createElement("a");
		link.href = URL.createObjectURL(blob);
		link.download = `color-dithered-${selectedPaletteId}.bmp`;
		link.click();
		URL.revokeObjectURL(link.href);
	};

	const copyAsBase64 = async () => {
		if (!canvasRef.current) return;
		try {
			const base64Data = canvasRef.current.toDataURL("image/png");
			await navigator.clipboard.writeText(base64Data);
			setCopyStatus("Copied!");
			setTimeout(() => setCopyStatus(""), 2000);
		} catch (err) {
			console.error("Error copying base64:", err);
			setCopyStatus("Failed to copy");
			setTimeout(() => setCopyStatus(""), 2000);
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
					<div className="flex flex-col md:flex-row">
						{/* Canvas Viewport */}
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
