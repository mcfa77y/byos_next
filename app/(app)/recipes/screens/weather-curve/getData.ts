import { unstable_cache } from "next/cache";
import { fetchCurveData, type WeatherCurveParams } from "./api";
import type { WeatherCurveData } from "./transform";

export const dynamic = "force-dynamic";

// Re-export types and transform helpers for consumers and tests
export type { WeatherCurveParams } from "./api";
export { fetchCurveData, geocodeLocation } from "./api";
export type {
	HourlyRow,
	OpenMeteoInput,
	WeatherCurveData,
	WeatherDay,
} from "./transform";
export {
	dayIcon,
	parseCurrent,
	rnd1,
	transformOpenMeteo,
	wmoIcon,
} from "./transform";

const getCachedCurveData = unstable_cache(
	async (params?: WeatherCurveParams) => fetchCurveData(params),
	["weather-curve-data"],
	{ revalidate: 900 },
);

export default async function getData(
	params?: WeatherCurveParams,
): Promise<WeatherCurveData> {
	try {
		return await getCachedCurveData(params);
	} catch {
		return fetchCurveData(params);
	}
}
