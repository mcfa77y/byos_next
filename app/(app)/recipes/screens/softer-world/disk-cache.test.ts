import { existsSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
	getSofterWorldCachePath,
	readFromDiskCache,
	SOFTER_WORLD_CACHE_DIR,
	writeToDiskCache,
} from "./disk-cache";

describe("softer-world disk-cache", () => {
	const testFile = join(SOFTER_WORLD_CACHE_DIR, "test-cache-item.png");

	afterEach(async () => {
		if (existsSync(testFile)) {
			await rm(testFile, { force: true });
		}
	});

	it("generates structured cache file paths from comic params", () => {
		const path = getSofterWorldCachePath({
			comicId: 1248,
			algorithm: "floydSteinberg",
			palette: "inky-7",
			metric: "ciede2000",
			preserveTextBoxes: true,
		});
		expect(path).toContain(
			"comic-1248-floydSteinberg-inky-7-ciede2000-preserved.png",
		);
	});

	it("generates deterministic hash-based cache paths from arbitrary keys", () => {
		const path1 = getSofterWorldCachePath({
			key: "http://example.com/image.jpg|800|480",
			prefix: "softer-world-recipe",
		});
		const path2 = getSofterWorldCachePath({
			key: "http://example.com/image.jpg|800|480",
			prefix: "softer-world-recipe",
		});
		expect(path1).toBe(path2);
		expect(path1).toContain("softer-world-recipe-");
		expect(path1.endsWith(".png")).toBe(true);
	});

	it("writes to disk atomically and reads back the buffer", async () => {
		const sampleBuffer = Buffer.from("fake-png-data-for-testing");
		await writeToDiskCache(testFile, sampleBuffer);

		const readBack = await readFromDiskCache(testFile);
		expect(readBack).not.toBeNull();
		expect(readBack?.toString()).toBe("fake-png-data-for-testing");
	});

	it("returns null on missing file", async () => {
		const nonExistent = join(SOFTER_WORLD_CACHE_DIR, "does-not-exist.png");
		const result = await readFromDiskCache(nonExistent);
		expect(result).toBeNull();
	});

	it("cleans up and returns null on zero-byte corrupt file", async () => {
		await writeToDiskCache(testFile, Buffer.from("valid"));
		// Corrupt it by writing 0 bytes
		await writeFile(testFile, Buffer.alloc(0));

		const result = await readFromDiskCache(testFile);
		expect(result).toBeNull();
		expect(existsSync(testFile)).toBe(false);
	});
});
