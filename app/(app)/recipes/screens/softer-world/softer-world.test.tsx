import { fromJsx } from "@takumi-rs/helpers/jsx";
import React from "react";
import SofterWorld, {
	dataSchema,
	definition,
	paramsSchema,
} from "./softer-world";

jest.mock("@/utils/pre-satori", () => ({
	PreSatori: ({ children }: { children: React.ReactNode }) =>
		React.createElement("div", { "data-testid": "pre-satori" }, children),
}));

describe("A Softer World recipe", () => {
	it("exports a valid definition matching schema requirements", () => {
		expect(definition.meta.slug).toBe("softer-world");
		expect(definition.meta.title).toBe("A Softer World");
		expect(definition.meta.published).toBe(true);
		expect(definition.paramsSchema).toBe(paramsSchema);
		expect(definition.dataSchema).toBe(dataSchema);
		expect(typeof definition.getData).toBe("function");
		expect(typeof definition.Component).toBe("function");
	});

	it("provides safe defaults for params and data schemas", () => {
		const parsedParams = paramsSchema.parse({});
		expect(parsedParams.comicId).toBe(0);
		expect(parsedParams.ditherAlgorithm).toBe("none");
		expect(parsedParams.palette).toBe("none");
		expect(parsedParams.colorMetric).toBe("ciede2000");

		const customParams = paramsSchema.parse({
			ditherAlgorithm: "atkinson",
			palette: "inky-7",
			colorMetric: "euclidean_bt709",
		});
		expect(customParams.ditherAlgorithm).toBe("atkinson");
		expect(customParams.palette).toBe("inky-7");
		expect(customParams.colorMetric).toBe("euclidean_bt709");

		const parsedData = dataSchema.parse({});
		expect(parsedData.comicId).toBe(1248);
		expect(parsedData.imageUrl).toContain("https://");
		expect(typeof parsedData.hoverText).toBe("string");
	});

	it("renders component with provided data", () => {
		const testData = {
			comicId: 42,
			imageUrl: "https://www.asofterworld.com/clean/test.jpg",
			hoverText: "A test comic hover text",
		};

		const rendered = SofterWorld({
			data: testData,
			width: 800,
			height: 480,
		});

		expect(rendered).toBeDefined();
		expect(React.isValidElement(rendered)).toBe(true);
		expect(React.isValidElement(rendered.props.children)).toBe(true);
	});

	it("renders with valid CSS filter syntax compatible with Takumi", async () => {
		const rendered = SofterWorld({
			data: {
				comicId: 42,
				imageUrl: "https://www.asofterworld.com/clean/test.jpg",
				hoverText: "Test",
			},
			width: 800,
			height: 480,
		});

		const { node } = await fromJsx(rendered);
		expect(node).toBeDefined();
	});
});
