/// <reference types="jest" />

jest.mock("better-auth", () => ({
	betterAuth: jest.fn(),
}));
jest.mock("better-auth/plugins", () => ({
	admin: jest.fn(),
}));
jest.mock("better-auth/react", () => ({
	createAuthClient: jest.fn(),
}));
jest.mock("better-auth/client/plugins", () => ({
	adminClient: jest.fn(),
}));

import { DEFAULT_TRUSTED_ORIGIN_PATTERNS, getTrustedOrigins } from "./auth";
import { getAuthErrorMessage } from "./auth-client";

describe("getTrustedOrigins", () => {
	it("includes default trusted origins and extra origins", () => {
		const origins = getTrustedOrigins(["https://custom.example.com"]);
		expect(origins).toContain("https://custom.example.com");
		for (const pattern of DEFAULT_TRUSTED_ORIGIN_PATTERNS) {
			expect(origins).toContain(pattern);
		}
	});

	it("extracts and includes origins from request host header", () => {
		const request = new Request("http://localhost:3000/api/auth", {
			headers: { Host: "localhost:4000" },
		});
		const origins = getTrustedOrigins([], request);
		expect(origins).toContain("http://localhost:4000");
		expect(origins).toContain("https://localhost:4000");
		expect(origins).toContain("localhost:4000");
	});

	it("extracts and includes origins from x-forwarded-host header", () => {
		const request = new Request("http://localhost:3000/api/auth", {
			headers: { "x-forwarded-host": "my-byos.local:8080" },
		});
		const origins = getTrustedOrigins([], request);
		expect(origins).toContain("http://my-byos.local:8080");
		expect(origins).toContain("https://my-byos.local:8080");
		expect(origins).toContain("my-byos.local:8080");
	});

	it("handles request with no host headers gracefully", () => {
		const request = new Request("http://localhost:3000/api/auth");
		request.headers.delete("host");
		const origins = getTrustedOrigins([], request);
		expect(origins.length).toBeGreaterThan(0);
	});
});

describe("getAuthErrorMessage", () => {
	it("returns fallback message if error is null or undefined", () => {
		expect(getAuthErrorMessage(null, "Default error")).toBe("Default error");
		expect(getAuthErrorMessage(undefined, "Default error")).toBe(
			"Default error",
		);
	});

	it("returns specialized message for INVALID_ORIGIN", () => {
		const error = { code: "INVALID_ORIGIN", message: "Invalid origin" };
		expect(getAuthErrorMessage(error, "Default error")).toBe(
			"Invalid request origin. Please verify your origin or server configuration.",
		);
	});

	it("returns error message when available", () => {
		const error = { code: "SOME_CODE", message: "Invalid email or password" };
		expect(getAuthErrorMessage(error, "Default error")).toBe(
			"Invalid email or password",
		);
	});

	it("returns fallback if error message is empty", () => {
		const error = { code: "SOME_CODE", message: "" };
		expect(getAuthErrorMessage(error, "Default error")).toBe("Default error");
	});
});
