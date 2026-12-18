import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import {
	mkdir,
	readFile,
	rename,
	stat,
	unlink,
	writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";

export const SOFTER_WORLD_CACHE_DIR =
	process.env.SOFTER_WORLD_CACHE_DIR ||
	join(process.cwd(), ".cache", "softer-world");

export interface SofterWorldCacheOptions {
	comicId?: number;
	algorithm?: string;
	palette?: string;
	metric?: string;
	preserveTextBoxes?: boolean;
	prefix?: string;
	ext?: string;
	key?: string;
}

export function getSofterWorldCachePath(
	options: SofterWorldCacheOptions,
): string {
	const ext = options.ext ?? "png";
	const prefix = options.prefix ?? "comic";

	if (options.key) {
		const hash = createHash("sha256")
			.update(options.key)
			.digest("hex")
			.slice(0, 16);
		return join(SOFTER_WORLD_CACHE_DIR, `${prefix}-${hash}.${ext}`);
	}

	const parts: string[] = [prefix];
	if (typeof options.comicId === "number") {
		parts.push(String(options.comicId));
	}
	if (options.algorithm) {
		parts.push(options.algorithm);
	}
	if (options.palette) {
		parts.push(options.palette);
	}
	if (options.metric) {
		parts.push(options.metric);
	}
	if (options.preserveTextBoxes) {
		parts.push("preserved");
	}

	const filename = `${parts.join("-")}.${ext}`;
	return join(SOFTER_WORLD_CACHE_DIR, filename);
}

export async function readFromDiskCache(
	filePath: string,
): Promise<Buffer | null> {
	try {
		if (!existsSync(filePath)) {
			return null;
		}
		const fileStat = await stat(filePath);
		if (fileStat.size <= 0) {
			// Corrupt or empty file, clean up and treat as miss
			await unlink(filePath).catch(() => {});
			return null;
		}
		return await readFile(filePath);
	} catch {
		return null;
	}
}

export async function writeToDiskCache(
	filePath: string,
	buffer: Buffer,
): Promise<void> {
	try {
		const dir = dirname(filePath);
		await mkdir(dir, { recursive: true });

		// Atomic write: write to temp file first, then rename
		const tmpPath = `${filePath}.${randomUUID()}.tmp`;
		await writeFile(tmpPath, buffer);
		await rename(tmpPath, filePath);
	} catch (error) {
		console.warn(`[softer-world] Failed to write cache to ${filePath}:`, error);
	}
}
