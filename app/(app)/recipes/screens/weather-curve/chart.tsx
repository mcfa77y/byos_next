import type { ReactElement } from "react";
import { Drop, Icon } from "./icons";
import { hasRain, type ModelDay } from "./model";
import {
	COLOR_BLUE,
	COLOR_ORANGE,
	COLOR_RED,
	COLOR_YELLOW,
	estimateTextWidth,
	formatDegrees,
	GRAY,
	getUvColor,
	INK,
	PAPER,
	Rect,
	trimToFit,
	type View,
} from "./primitives";

const ROW_DAYS_START_INDEX = 1;
const ROW_DAYS_END_INDEX = 7;
const BAR_CHART_START_X = 204;
const BAR_CHART_WIDTH = 132;
const BAR_CHART_END_X = 336;
const BAR_CHART_STEP_X = 4;
const RAIN_DROP_FILLED_THRESHOLD = 50;

const sign = (value: number) => (value < 0 ? -1 : 1);

export interface EdgeSlopeOptions {
	pointA: number[];
	pointB: number[];
	neighborTangent: number;
}

const edgeSlope = ({ pointA, pointB, neighborTangent }: EdgeSlopeOptions) => {
	const deltaX = pointB[0] - pointA[0];
	return deltaX
		? (3 * (pointB[1] - pointA[1])) / deltaX / 2 - neighborTangent / 2
		: neighborTangent;
};

// Monotone cubic interpolation (same as d3.curveMonotoneX): flat runs stay
// flat, no overshoot. vertical: points are [y, x] and the curve runs down.
export function monotone(points: number[][], vertical = false): string {
	const formatPoint = vertical
		? (x: number, y: number) => `${y} ${x}`
		: (x: number, y: number) => `${x} ${y}`;
	const pointCount = points.length;
	const tangents = new Array<number>(pointCount).fill(0);
	for (let i = 1; i < pointCount - 1; i++) {
		const deltaX0 = points[i][0] - points[i - 1][0];
		const deltaX1 = points[i + 1][0] - points[i][0];
		const slope0 = (points[i][1] - points[i - 1][1]) / deltaX0;
		const slope1 = (points[i + 1][1] - points[i][1]) / deltaX1;
		const weightedSlope =
			(slope0 * deltaX1 + slope1 * deltaX0) / (deltaX0 + deltaX1);
		tangents[i] =
			(sign(slope0) + sign(slope1)) *
				Math.min(
					Math.abs(slope0),
					Math.abs(slope1),
					0.5 * Math.abs(weightedSlope),
				) || 0;
	}
	tangents[0] = edgeSlope({
		pointA: points[0],
		pointB: points[1],
		neighborTangent: tangents[1] || 0,
	});
	tangents[pointCount - 1] = edgeSlope({
		pointA: points[pointCount - 2],
		pointB: points[pointCount - 1],
		neighborTangent: tangents[pointCount - 2] || 0,
	});
	let pathData = `M${formatPoint(points[0][0], points[0][1])}`;
	for (let i = 0; i < pointCount - 1; i++) {
		const deltaXThird = (points[i + 1][0] - points[i][0]) / 3;
		pathData += `C${formatPoint(points[i][0] + deltaXThird, points[i][1] + deltaXThird * tangents[i])} ${formatPoint(points[i + 1][0] - deltaXThird, points[i + 1][1] - deltaXThird * tangents[i + 1])} ${formatPoint(points[i + 1][0], points[i + 1][1])}`;
	}
	return pathData;
}

export interface ChartGeom {
	startX: number;
	endX: number;
	gridTop: number;
	baseY: number;
	rainTopY: number;
	maxTempY: number;
	minTempY: number;
	maxScale?: number;
	showLegend?: boolean;
	iconCenterY?: number;
	highStrokeWidth: number;
	lowStrokeWidth: number;
	highRadius: number;
	highRadiusStrokeWidth: number;
	lowRadius: number;
	highLabelOffset: number;
	lowLabelOffset: number;
	highFontSize: number;
	lowFontSize: number;
	iconScale: number;
	iconStrokeWidth: number;
	dayLabelY: number;
	dayFontSize: number;
	pillWidth: number;
	pillHeight: number;
	pillY: number;
}

export interface StatsOptions {
	columnXs: number[];
	labelY: number;
	valueY: number;
	fontSize: number;
	day: ModelDay;
	uvColumnXs?: number[];
	view: View;
}

/** uvColumnXs: the columns used instead of columnXs when today's UV index is shown. */
export function Stats({
	columnXs,
	labelY,
	valueY,
	fontSize,
	day,
	uvColumnXs,
	view,
}: Readonly<StatsOptions>): ReactElement {
	const { Txt } = view;
	const showUv = view.showUv && uvColumnXs && day.uv != null;
	const items: [string, string][] = [
		[view.i18n.high, formatDegrees(day.high)],
		[view.i18n.low, formatDegrees(day.low)],
	];
	if (hasRain(day)) items.push([view.i18n.rain, `${day.rain}%`]);
	if (showUv) items.push(["UV", String(day.uv)]);
	const positions = showUv ? uvColumnXs : columnXs;
	return (
		<>
			{items.map((statItem, index) => {
				const isHigh = index === 0;
				const isLow = index === 1;
				const isRain = statItem[0] === view.i18n.rain;
				const isUv = statItem[0] === "UV";

				let valueColor = INK;
				let badgeElement: ReactElement | null = null;
				let textColor = INK;

				if (view.hasColor) {
					if (isHigh) {
						valueColor = COLOR_RED;
					} else if (isLow || isRain) {
						valueColor = COLOR_BLUE;
					} else if (isUv && day.uv != null) {
						const uvColor = getUvColor(day.uv);
						const uvText = statItem[1];
						const badgeWidth =
							estimateTextWidth({ text: uvText, size: fontSize, weight: 600 }) +
							14;
						const badgeHeight = fontSize * 1.15;
						badgeElement = (
							<Rect
								x={positions[index] - 7}
								y={valueY - fontSize * 0.85}
								width={badgeWidth}
								height={badgeHeight}
								rx={4}
								fill={uvColor}
							/>
						);
						textColor = uvColor === COLOR_YELLOW ? INK : PAPER;
					}
				}

				return (
					<span key={statItem[0]}>
						<Txt
							x={positions[index]}
							y={labelY}
							content={statItem[0]}
							size={11}
							weight={600}
							letterSpacing={1}
						/>
						{badgeElement}
						<Txt
							x={positions[index]}
							y={valueY}
							content={statItem[1]}
							size={fontSize}
							weight={600}
							fill={isUv && badgeElement ? textColor : valueColor}
						/>
					</span>
				);
			})}
		</>
	);
}

export interface FooterOptions {
	startX: number;
	endX: number;
	ruleY: number;
	textY: number;
	fontSize: number;
	view: View;
}

export function Footer({
	startX,
	endX,
	ruleY,
	textY,
	fontSize,
	view,
}: Readonly<FooterOptions>): ReactElement {
	const { Txt } = view;
	return (
		<>
			<Rect x={startX} y={ruleY} width={endX - startX} height={1} />
			<Txt
				x={startX}
				y={textY}
				content={view.i18n.title + (view.credit ? ` · ${view.credit}` : "")}
				size={fontSize}
				weight={500}
			/>
			<Txt
				x={endX}
				y={textY}
				content={view.updated}
				size={fontSize}
				weight={500}
				anchor="end"
			/>
		</>
	);
}

export interface ChartOptions {
	days: ModelDay[];
	geom: ChartGeom;
	view: View;
	hasGray: boolean;
}

/** 7-day chart: highs, lows, chance of rain, one icon per day. */
function buildGridLines(
	geom: ChartGeom,
	dayCount: number,
	columnWidth: number,
	hasGray: boolean,
): ReactElement[] {
	const lines: ReactElement[] = [];
	for (let index = 1; index < dayCount; index++) {
		const gridX = Math.floor(geom.startX + columnWidth * index) + 0.5;
		lines.push(
			<line
				key={`grid-${index}`}
				x1={gridX}
				y1={geom.gridTop}
				x2={gridX}
				y2={geom.baseY}
				stroke={hasGray ? GRAY : INK}
				strokeWidth={1}
			/>,
		);
	}
	return lines;
}

function buildRainDottedLine(
	geom: ChartGeom,
	rainEnabled: boolean,
	hasColor: boolean,
): ReactElement[] {
	if (!rainEnabled) return [];
	const dots: ReactElement[] = [];
	for (let x = geom.startX; x < geom.endX; x += 4) {
		dots.push(
			<Rect
				key={`rain-dot-${x}`}
				x={x}
				y={geom.rainTopY}
				width={1}
				height={1}
				fill={hasColor ? COLOR_BLUE : INK}
			/>,
		);
	}
	return dots;
}

function buildLegendElement(geom: ChartGeom, view: View): ReactElement | null {
	if (!geom.showLegend || !view.hasRain) return null;
	const { Txt } = view;
	const legendWidth =
		estimateTextWidth({ text: view.i18n.legend, size: 11, weight: 500 }) + 10;
	return (
		<>
			<Rect
				x={geom.endX - legendWidth - 5}
				y={geom.rainTopY + 3}
				width={legendWidth + 5}
				height={16}
				fill={PAPER}
			/>
			<Txt
				x={geom.endX - 5}
				y={geom.rainTopY + 15}
				content={view.i18n.legend}
				size={11}
				weight={500}
				anchor="end"
				fill={view.hasColor ? COLOR_BLUE : INK}
			/>
		</>
	);
}

export function Chart({
	days,
	geom,
	view,
	hasGray,
}: Readonly<ChartOptions>): ReactElement {
	const { Txt } = view;
	const dayCount = days.length;
	const columnWidth = (geom.endX - geom.startX) / dayCount;
	const columnCenterX = (dayIndex: number) =>
		geom.startX + columnWidth * (dayIndex + 0.5);
	const highs = days.map((day) => day.high ?? 0);
	const lows = days.map((day) => day.low ?? 0);
	const maxTemp = Math.max(...highs);
	const minTemp = Math.min(...lows);
	let scale = (geom.minTempY - geom.maxTempY) / (maxTemp - minTemp || 1);
	let topY = geom.maxTempY;
	if (geom.maxScale && scale > geom.maxScale) {
		topY +=
			(geom.minTempY - geom.maxTempY - (maxTemp - minTemp) * geom.maxScale) / 2;
		scale = geom.maxScale;
	}
	const tempToY = (temp: number) => topY + (maxTemp - temp) * scale;
	const rainToY = (probability: number) =>
		geom.baseY - (probability / 100) * (geom.baseY - geom.rainTopY);
	const withChartEnds = (yValues: number[]) => {
		const points = yValues.map((y, index) => [columnCenterX(index), y]);
		return [
			[geom.startX, yValues[0]],
			...points,
			[geom.endX, yValues[dayCount - 1]],
		];
	};

	const gridLines = buildGridLines(geom, dayCount, columnWidth, hasGray);
	const rainDottedLine = buildRainDottedLine(
		geom,
		view.hasRain,
		Boolean(view.hasColor),
	);
	const legendElement = buildLegendElement(geom, view);

	return (
		<>
			{gridLines}
			{view.hasRain && (
				<>
					<path
						d={`${monotone(withChartEnds(days.map((day) => rainToY(day.rain || 0))))}L${geom.endX} ${geom.baseY}L${geom.startX} ${geom.baseY}Z`}
						fill={hasGray && !view.hasColor ? GRAY : "url(#wc-dots)"}
					/>
					<path
						d={monotone(
							withChartEnds(days.map((day) => rainToY(day.rain || 0))),
						)}
						fill="none"
						stroke={(() => {
							if (view.hasColor) return COLOR_BLUE;
							if (hasGray) return GRAY;
							return INK;
						})()}
						strokeWidth={1}
					/>
				</>
			)}
			{rainDottedLine}
			{legendElement}
			<Rect
				x={geom.startX}
				y={geom.baseY}
				width={geom.endX - geom.startX}
				height={1}
			/>
			<path
				d={monotone(withChartEnds(highs.map(tempToY)))}
				fill="none"
				stroke={view.hasColor ? COLOR_RED : INK}
				strokeWidth={geom.highStrokeWidth}
			/>
			<path
				d={monotone(withChartEnds(lows.map(tempToY)))}
				fill="none"
				stroke={view.hasColor ? COLOR_BLUE : INK}
				strokeWidth={geom.lowStrokeWidth}
			/>
			{days.map((day, index) => {
				const centerX = columnCenterX(index);
				const highY = tempToY(day.high ?? 0);
				const lowY = tempToY(day.low ?? 0);
				const isFirst = index === 0;
				const labelPillWidth = Math.max(
					geom.pillWidth,
					estimateTextWidth({
						text: day.label,
						size: geom.dayFontSize,
						weight: 600,
					}) +
						geom.pillHeight * 0.6,
				);
				return (
					<span key={`day-${day.label}-${day.high}-${day.low}`}>
						<circle
							cx={centerX}
							cy={highY}
							r={geom.highRadius}
							fill={PAPER}
							stroke={view.hasColor ? COLOR_RED : INK}
							strokeWidth={geom.highRadiusStrokeWidth}
						/>
						<circle
							cx={centerX}
							cy={lowY}
							r={geom.lowRadius}
							fill={view.hasColor ? COLOR_BLUE : INK}
						/>
						<Txt
							x={centerX}
							y={highY + geom.highLabelOffset}
							content={formatDegrees(day.high)}
							size={geom.highFontSize}
							weight={600}
							anchor="middle"
							fill={view.hasColor ? COLOR_RED : INK}
						/>
						<Txt
							x={centerX}
							y={lowY + geom.lowLabelOffset}
							content={formatDegrees(day.low)}
							size={geom.lowFontSize}
							weight={500}
							anchor="middle"
							fill={view.hasColor ? COLOR_BLUE : INK}
						/>
						<Icon
							name={day.icon}
							centerX={centerX}
							centerY={geom.iconCenterY || (highY + lowY) / 2}
							scaleFactor={geom.iconScale}
							strokeWidth={geom.iconStrokeWidth}
							hasColor={view.hasColor}
						/>
						{isFirst ? (
							<>
								<Rect
									x={centerX - labelPillWidth / 2}
									y={geom.pillY}
									width={labelPillWidth}
									height={geom.pillHeight}
									rx={geom.pillHeight / 2}
								/>
								<Txt
									x={centerX}
									y={geom.dayLabelY}
									content={day.label}
									size={geom.dayFontSize}
									weight={600}
									anchor="middle"
									fill={PAPER}
								/>
							</>
						) : (
							<Txt
								x={centerX}
								y={geom.dayLabelY}
								content={day.label}
								size={geom.dayFontSize}
								weight={600}
								anchor="middle"
							/>
						)}
					</span>
				);
			})}
		</>
	);
}

export interface DayRowsOptions {
	firstBaselineY: number;
	rowPitch: number;
	view: View;
}

/** The next six days as rows (day, icon, rain, low–high bar); first baseline y0. */
export function DayRows({
	firstBaselineY,
	rowPitch,
	view,
}: Readonly<DayRowsOptions>): ReactElement | null {
	const { Txt } = view;
	const rows = view.days.slice(ROW_DAYS_START_INDEX, ROW_DAYS_END_INDEX);
	if (!rows.length) return null;
	const minLow = Math.min(...rows.map((day) => day.low ?? 0));
	const maxHigh = Math.max(...rows.map((day) => day.high ?? 0));
	const tempToBarX = (temp: number) =>
		BAR_CHART_START_X +
		((temp - minLow) * BAR_CHART_WIDTH) / (maxHigh - minLow || 1);

	const dotCount = Math.floor(
		(BAR_CHART_END_X - BAR_CHART_START_X) / BAR_CHART_STEP_X,
	);
	const dotOffsets: number[] = [];
	for (let i = 0; i < dotCount; i++) {
		dotOffsets.push(BAR_CHART_START_X + i * BAR_CHART_STEP_X);
	}

	return (
		<>
			{rows.map((day, index) => {
				const baselineY = firstBaselineY + rowPitch * index;
				const barLowX = tempToBarX(day.low ?? 0);
				const barHighX = tempToBarX(day.high ?? 0);
				return (
					<span key={`day-row-${day.label}-${day.high}-${day.low}`}>
						<Txt
							x={24}
							y={baselineY}
							content={day.label}
							size={15}
							weight={600}
						/>
						<Icon
							name={day.icon}
							centerX={77}
							centerY={baselineY - 6}
							scaleFactor={0.86}
							strokeWidth={1.75}
							hasColor={view.hasColor}
						/>
						{hasRain(day) && (
							<>
								<Drop
									centerX={114.5}
									centerY={baselineY - 5.5}
									height={9.6}
									filled={(day.rain ?? 0) >= RAIN_DROP_FILLED_THRESHOLD}
									color={view.hasColor ? COLOR_BLUE : INK}
								/>
								<Txt
									x={124}
									y={baselineY}
									content={`${day.rain}%`}
									size={14}
									weight={500}
									fill={view.hasColor ? COLOR_BLUE : INK}
								/>
							</>
						)}
						<Txt
							x={194}
							y={baselineY}
							content={formatDegrees(day.low)}
							size={15}
							weight={500}
							anchor="end"
							fill={view.hasColor ? COLOR_BLUE : INK}
						/>
						{dotOffsets.map((x) => (
							<Rect
								key={`dot-${x}`}
								x={x}
								y={baselineY - 7}
								width={1}
								height={2}
							/>
						))}
						<Rect
							x={barLowX}
							y={baselineY - 10}
							width={barHighX - barLowX || 1}
							height={8}
							rx={4}
							fill={view.hasColor ? COLOR_ORANGE : INK}
						/>
						<Txt
							x={371.3}
							y={baselineY}
							content={formatDegrees(day.high)}
							size={15}
							weight={600}
							anchor="end"
							fill={view.hasColor ? COLOR_RED : INK}
						/>
					</span>
				);
			})}
		</>
	);
}

/** Today block shared by the list/portrait/column designs (y 0–208). */
export function TodayBlock({ view }: Readonly<{ view: View }>): ReactElement {
	const { Txt, BigTemp } = view;
	const dateWidth = estimateTextWidth({ text: view.dateShort, size: 14 });
	const station = trimToFit({
		text: view.station,
		maxWidth: 352 - dateWidth - 16,
		size: 18,
		weight: 600,
	});
	return (
		<>
			<Txt x={376} y={40} content={view.dateShort} size={14} anchor="end" />
			<Txt x={24} y={40} content={station} size={18} weight={600} />
			<BigTemp
				x={24}
				y={134}
				size={96}
				maxRight={318}
				currentTemp={view.now.temp}
			/>
			<Icon
				name={view.now.icon}
				centerX={347}
				centerY={87.85}
				scaleFactor={1.826}
				strokeWidth={2.8}
				hasColor={view.hasColor}
			/>
			<Txt
				x={376}
				y={133}
				content={view.now.text}
				size={16}
				weight={500}
				anchor="end"
			/>
			<Stats
				columnXs={[24, 144, 264]}
				labelY={166}
				valueY={189}
				fontSize={20}
				day={view.days[0]}
				uvColumnXs={[24, 144, 264, 332]}
				view={view}
			/>
			<Rect x={24} y={208} width={352} height={1} />
		</>
	);
}
