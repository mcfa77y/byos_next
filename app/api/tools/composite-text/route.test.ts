/// <reference types="jest" />

import { NextRequest } from "next/server";
import sharp from "sharp";
import { POST } from "./route";

describe("POST /api/tools/composite-text", () => {
	it("returns 400 when missing original or palette", async () => {
		const formData = new FormData();
		const req = new NextRequest("http://localhost/api/tools/composite-text", {
			method: "POST",
			body: formData,
		});

		const res = await POST(req);
		expect(res.status).toBe(400);
		const json = await res.json();
		expect(json.error).toMatch(/Missing required/);
	});

	it("returns 400 when palette is invalid JSON", async () => {
		const formData = new FormData();
		const imgBuffer = await sharp({
			create: {
				width: 10,
				height: 10,
				channels: 3,
				background: { r: 255, g: 255, b: 255 },
			},
		})
			.png()
			.toBuffer();
		formData.append(
			"original",
			new Blob([new Uint8Array(imgBuffer)], { type: "image/png" }),
			"orig.png",
		);
		formData.append("palette", "invalid-json");

		const req = new NextRequest("http://localhost/api/tools/composite-text", {
			method: "POST",
			body: formData,
		});

		const res = await POST(req);
		expect(res.status).toBe(400);
		const json = await res.json();
		expect(json.error).toMatch(/Invalid palette JSON/);
	});

	it("processes single image composite with no detected text boxes", async () => {
		const imgBuffer = await sharp({
			create: {
				width: 20,
				height: 20,
				channels: 3,
				background: { r: 100, g: 100, b: 100 },
			},
		})
			.png()
			.toBuffer();

		const formData = new FormData();
		formData.append(
			"original",
			new Blob([new Uint8Array(imgBuffer)], { type: "image/png" }),
			"orig.png",
		);
		formData.append(
			"dithered",
			new Blob([new Uint8Array(imgBuffer)], { type: "image/png" }),
			"dith.png",
		);
		formData.append(
			"palette",
			JSON.stringify([
				[0, 0, 0],
				[255, 255, 255],
			]),
		);

		const req = new NextRequest("http://localhost/api/tools/composite-text", {
			method: "POST",
			body: formData,
		});

		const res = await POST(req);
		expect(res.status).toBe(200);
		const json = await res.json();
		expect(json.composited).toBeNull();
		expect(json.boxes).toEqual([]);
	});

	it("processes batch mode and returns all dithering variations", async () => {
		const imgBuffer = await sharp({
			create: {
				width: 20,
				height: 20,
				channels: 3,
				background: { r: 128, g: 128, b: 128 },
			},
		})
			.png()
			.toBuffer();

		const formData = new FormData();
		formData.append(
			"original",
			new Blob([new Uint8Array(imgBuffer)], { type: "image/png" }),
			"orig.png",
		);
		formData.append(
			"palette",
			JSON.stringify([
				[0, 0, 0],
				[255, 255, 255],
			]),
		);
		formData.append("batch", "true");

		const req = new NextRequest("http://localhost/api/tools/composite-text", {
			method: "POST",
			body: formData,
		});

		const res = await POST(req);
		expect(res.status).toBe(200);
		const json = await res.json();
		expect(Array.isArray(json.items)).toBe(true);
		expect(json.items.length).toBeGreaterThan(1);
		expect(json.items[0].id).toBe("original");
	});
});
