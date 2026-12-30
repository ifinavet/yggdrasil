import { exportPKCS8, generateKeyPair } from "jose";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createGoogleClient } from "./google";

const config = {
	serviceAccountEmail: "service@example.test",
	adminEmail: "admin@example.test",
	domain: "example.test",
	privateKey: "",
};
beforeAll(async () => {
	config.privateKey = await exportPKCS8(
		(await generateKeyPair("RS256", { extractable: true })).privateKey,
	);
});
afterEach(() => vi.unstubAllGlobals());

describe("Google diagnostics", () => {
	it("reports OAuth details and connection failure without echoing credentials", async () => {
		const status = vi.fn();
		vi.stubGlobal(
			"fetch",
			vi.fn(async (_url, init) => {
				const assertion = new URLSearchParams(init.body).get("assertion");
				return Response.json(
					{
						error: "invalid_client",
						error_description: `Rejected ${assertion} ${config.privateKey}`,
						access_token: "never-show",
					},
					{ status: 401 },
				);
			}),
		);
		const error = await createGoogleClient(config, status)
			.listUsers()
			.catch((error: Error) => error);
		expect(error).toBeInstanceOf(Error);
		expect(String(error)).toContain("invalid_client: Rejected [redacted] [redacted]");
		expect(String(error)).not.toContain("never-show");
		expect(status).toHaveBeenCalledWith(
			expect.stringContaining("invalid_client"),
			expect.any(Number),
		);
	});
	it.each(["<html>bad gateway</html>", "null", '{"error":42}'])(
		"retains HTTP context for malformed errors: %s",
		async (body) => {
			vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { status: 502 })));
			await expect(createGoogleClient(config).listUsers()).rejects.toThrow(
				"Google avviste innloggingen (502).",
			);
		},
	);
	it("clears the connection error after authentication and preserves Directory errors", async () => {
		const status = vi.fn();
		vi.stubGlobal(
			"fetch",
			vi
				.fn()
				.mockResolvedValueOnce(Response.json({ access_token: "secret-token" }))
				.mockResolvedValueOnce(
					Response.json({ error: { message: "Not authorized secret-token" } }, { status: 403 }),
				),
		);
		await expect(createGoogleClient(config, status).listUsers()).rejects.toThrow(
			"Google svarte 403 da vi skulle liste kontoene. Not authorized [redacted]",
		);
		expect(status).toHaveBeenCalledWith(undefined, expect.any(Number));
	});
});

it.each([
	[400, "invalid_grant"],
	[401, "unauthorized_client"],
	[404, "not_found"],
])(
	"preserves OAuth HTTP %s diagnostics and never calls Directory after rejection",
	async (httpStatus, code) => {
		const status = vi.fn();
		const fetch = vi
			.fn()
			.mockImplementation(async () =>
				Response.json(
					{ error: code, error_description: "Rejected delegation" },
					{ status: httpStatus as number },
				),
			);
		vi.stubGlobal("fetch", fetch);
		await expect(createGoogleClient(config, status).listUsers()).rejects.toThrow(
			`Google avviste innloggingen (${httpStatus}). ${code}: Rejected delegation`,
		);
		expect(fetch).toHaveBeenCalledTimes(1);
		expect(status).toHaveBeenCalledWith(expect.stringContaining(String(code)), expect.any(Number));
	},
);

it("uses delegated Directory credentials once and rejects empty access tokens", async () => {
	const status = vi.fn();
	const fetch = vi.fn(async (_url, init) => {
		const assertion = new URLSearchParams(String(init.body)).get("assertion");
		if (!assertion) throw new Error("Missing assertion");
		const payload = JSON.parse(Buffer.from(assertion.split(".")[1] ?? "", "base64url").toString());
		expect(payload).toMatchObject({
			iss: config.serviceAccountEmail,
			sub: config.adminEmail,
			scope: "https://www.googleapis.com/auth/admin.directory.user",
		});
		return Response.json({ access_token: "" });
	});
	vi.stubGlobal("fetch", fetch);
	await expect(createGoogleClient(config, status).listUsers()).rejects.toThrow(
		"Google returnerte ikke et tilgangstoken",
	);
	expect(fetch).toHaveBeenCalledTimes(1);
	expect(status).not.toHaveBeenCalledWith(undefined, expect.any(Number));
});
