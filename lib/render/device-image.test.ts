import sharp from "sharp";
import { getDeviceProfile } from "@/lib/trmnl/device-profile";
import { renderDeviceImage } from "./device-image";

describe("renderDeviceImage", () => {
	it("renders a 1x1 black pixel PNG buffer", async () => {
		const png = await sharp({
			create: {
				width: 10,
				height: 10,
				channels: 4,
				background: { r: 0, g: 0, b: 0, alpha: 1 },
			},
		})
			.png()
			.toBuffer();

		const profile = await getDeviceProfile(null);

		const res = await renderDeviceImage({
			png,
			profile,
		});

		expect(res.buffer).toBeInstanceOf(Buffer);
		expect(res.buffer.length).toBeGreaterThan(0);
		expect(res.size_limit_exceeded).toBe(false);
	});

	it("handles ditherMode experiments (device_jpeg, device_png, server_full, server_img)", async () => {
		const png = await sharp({
			create: {
				width: 20,
				height: 20,
				channels: 4,
				background: { r: 120, g: 60, b: 200, alpha: 1 },
			},
		})
			.png()
			.toBuffer();

		const profile = await getDeviceProfile("inky_impression_7_3", "color-7a");

		const resJpeg = await renderDeviceImage({
			png,
			profile,
			ditherMode: "device_jpeg",
		});
		expect(resJpeg.mime_type).toBe("image/jpeg");
		expect(resJpeg.filename_ext).toBe("jpg");
		expect(resJpeg.buffer.slice(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));

		const resPng = await renderDeviceImage({
			png,
			profile,
			ditherMode: "device_png",
		});
		expect(resPng.mime_type).toBe("image/png");
		expect(resPng.filename_ext).toBe("png");

		const resFull = await renderDeviceImage({
			png,
			profile,
			ditherMode: "server_full",
		});
		expect(resFull.mime_type).toBe("image/png");
		expect(resFull.buffer.length).toBeGreaterThan(0);
	});
});
