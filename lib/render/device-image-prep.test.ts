import sharp from "sharp";
import { getDeviceProfile } from "@/lib/trmnl/device-profile";
import { prepareImageForDevice } from "./device-image-prep";

describe("prepareImageForDevice", () => {
	it("prepares and dithers image with filter and fit", async () => {
		const source = await sharp({
			create: {
				width: 100,
				height: 50,
				channels: 4,
				background: { r: 128, g: 128, b: 128, alpha: 1 },
			},
		})
			.png()
			.toBuffer();

		const profile = await getDeviceProfile("inky_impression_7_3");

		const result = await prepareImageForDevice({
			src: source,
			profile,
			width: 80,
			height: 40,
			fit: "inside",
			filter: "contrast(1.1) brightness(1.05) saturate(1.15)",
		});

		expect(result.buffer).toBeInstanceOf(Buffer);
		expect(result.dataUrl.startsWith("data:image/png;base64,")).toBe(true);

		const metadata = await sharp(result.buffer).metadata();
		expect(metadata.width).toBeLessThanOrEqual(80);
		expect(metadata.height).toBeLessThanOrEqual(40);
	});
});
