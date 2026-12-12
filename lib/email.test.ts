/// <reference types="jest" />
import { sendEmail } from "./email";

describe("sendEmail", () => {
	const originalEnv = process.env;

	beforeEach(() => {
		jest.resetModules();
		process.env = { ...originalEnv };
	});

	afterAll(() => {
		process.env = originalEnv;
	});

	it("sends an email via Resend API when RESEND_API_KEY is configured", async () => {
		process.env.RESEND_API_KEY = "re_test_123";
		process.env.EMAIL_FROM = "test@example.com";

		const mockFetch = jest.fn().mockResolvedValue({
			ok: true,
			status: 200,
		});
		global.fetch = mockFetch;

		await sendEmail({
			to: "user@example.com",
			subject: "Hello",
			text: "Plain text",
			html: "<p>HTML</p>",
		});

		expect(mockFetch).toHaveBeenCalledTimes(1);
		expect(mockFetch).toHaveBeenCalledWith("https://api.resend.com/emails", {
			method: "POST",
			headers: {
				Authorization: "Bearer re_test_123",
				"Content-Type": "application/json",
			},
			body: JSON.stringify({
				from: "test@example.com",
				to: "user@example.com",
				subject: "Hello",
				text: "Plain text",
				html: "<p>HTML</p>",
			}),
		});
	});

	it("defaults 'from' to onboarding@resend.dev when EMAIL_FROM is unset", async () => {
		process.env.RESEND_API_KEY = "re_test_123";
		delete process.env.EMAIL_FROM;

		const mockFetch = jest.fn().mockResolvedValue({
			ok: true,
			status: 200,
		});
		global.fetch = mockFetch;

		await sendEmail({
			to: "user@example.com",
			subject: "Welcome",
			text: "Welcome text",
		});

		expect(mockFetch).toHaveBeenCalledWith(
			"https://api.resend.com/emails",
			expect.objectContaining({
				body: JSON.stringify({
					from: "onboarding@resend.dev",
					to: "user@example.com",
					subject: "Welcome",
					text: "Welcome text",
				}),
			}),
		);
	});

	it("throws error with status and response body when Resend request fails", async () => {
		process.env.RESEND_API_KEY = "re_test_123";

		const mockFetch = jest.fn().mockResolvedValue({
			ok: false,
			status: 400,
			text: async () => JSON.stringify({ message: "Invalid recipient" }),
		});
		global.fetch = mockFetch;

		await expect(
			sendEmail({
				to: "invalid@example.com",
				subject: "Fail",
			}),
		).rejects.toThrow(/Resend email failed with status 400/);
	});

	it("throws in production when no email provider is configured", async () => {
		delete process.env.RESEND_API_KEY;
		(process.env as Record<string, string | undefined>).NODE_ENV = "production";
		await expect(
			sendEmail({
				to: "user@example.com",
				subject: "No provider",
			}),
		).rejects.toThrow("Email provider is not configured");
	});

	it("logs to console in non-production when no email provider is configured", async () => {
		delete process.env.RESEND_API_KEY;
		(process.env as Record<string, string | undefined>).NODE_ENV =
			"development";
		const consoleSpy = jest.spyOn(console, "log").mockImplementation();

		await sendEmail({
			to: "user@example.com",
			subject: "Dev email",
			text: "Dev body",
		});

		expect(consoleSpy).toHaveBeenCalledWith("Email would be sent:");
		expect(consoleSpy).toHaveBeenCalledWith("To:", "user@example.com");
		consoleSpy.mockRestore();
	});
});
