import React from "react";
import sharp from "sharp";
import { getDeviceProfile } from "@/lib/trmnl/device-profile";
import { rewriteReactImagesForDevice } from "./image-dither-intercept";
import type { ImageDitherPolicy } from "./image-dither-policy";

function TestCard({ imageSrc }: { imageSrc: string }) {
	return (
		<section>
			{/* biome-ignore lint/performance/noImgElement: raw element tested */}
			<img src={imageSrc} alt="Nested" />
		</section>
	);
}

describe("rewriteReactImagesForDevice", () => {
	it("returns original node when policy mode is off", async () => {
		// biome-ignore lint/performance/noImgElement: raw element tested
		const node = <img src="https://example.com/test.png" alt="Test" />;
		const result = await rewriteReactImagesForDevice(node, { mode: "off" });
		expect(result).toBe(node);
	});

	it("skips skippable image sources such as data URLs", async () => {
		const profile = await getDeviceProfile("inky_impression_7_3");
		const policy: ImageDitherPolicy = {
			mode: "floyd-steinberg",
			profile,
			preserveTextBoxes: true,
		};
		const node = (
			// biome-ignore lint/performance/noImgElement: raw element tested
			<img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==" alt="Data" />
		);
		const result = await rewriteReactImagesForDevice(node, policy);
		expect(React.isValidElement<{ src: string }>(result)).toBe(true);
		if (React.isValidElement<{ src: string }>(result)) {
			expect(result.props.src).toBe(
				"data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==",
			);
		}
	});

	it("rewrites img src and strips filter style when dithered", async () => {
		const samplePng = await sharp({
			create: {
				width: 40,
				height: 20,
				channels: 4,
				background: { r: 255, g: 0, b: 0, alpha: 1 },
			},
		})
			.png()
			.toBuffer();

		// Mock global fetch to return samplePng for a simulated web image
		const originalFetch = global.fetch;
		global.fetch = jest.fn().mockResolvedValue({
			ok: true,
			arrayBuffer: async () => samplePng.buffer,
		}) as unknown as typeof fetch;

		try {
			const profile = await getDeviceProfile("inky_impression_7_3");
			const policy: ImageDitherPolicy = {
				mode: "floyd-steinberg",
				profile,
				preserveTextBoxes: false,
			};

			const node = (
				<div>
					{/* biome-ignore lint/performance/noImgElement: raw element tested */}
					<img
						src="https://www.asofterworld.com/clean/test-strip.jpg"
						alt="Comic"
						width={40}
						height={20}
						style={{ filter: "contrast(1.2)", objectFit: "contain" }}
						data-dither-algorithm="floyd-steinberg"
						data-color-metric="ciede2000"
					/>
				</div>
			);

			const result = await rewriteReactImagesForDevice(node, policy);
			expect(React.isValidElement<{ children: React.ReactNode }>(result)).toBe(
				true,
			);
			if (React.isValidElement<{ children: React.ReactNode }>(result)) {
				const img = React.Children.toArray(
					result.props.children,
				)[0] as React.ReactElement<{
					"data-dither-algorithm"?: unknown;
					"data-color-metric"?: unknown;
					src: string;
					style?: { filter?: string };
				}>;

				expect(img.props["data-dither-algorithm"]).toBeUndefined();
				expect(img.props["data-color-metric"]).toBeUndefined();
				expect(img.props.src).toMatch(/^data:image\/png;base64,/);
				expect(img.props.style?.filter).toBeUndefined();
			}
		} finally {
			global.fetch = originalFetch;
		}
	});

	it("handles functional components and traverses nested trees", async () => {
		const profile = await getDeviceProfile("inky_impression_7_3");
		const policy: ImageDitherPolicy = {
			mode: "floyd-steinberg",
			profile,
		};

		const node = <TestCard imageSrc="data:image/png;base64,AAAA" />;
		const result = await rewriteReactImagesForDevice(node, policy);
		expect(React.isValidElement(result)).toBe(true);
	});
});
