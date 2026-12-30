import { afterEach, describe, expect, it, vi } from "vitest";
import { createSlackClient } from "./slack";

afterEach(() => vi.unstubAllGlobals());

function createSlackFetch(reply: (method: string, params: URLSearchParams) => Response) {
	return vi.fn(async (url: string, init: RequestInit) => {
		const method = new URL(url).pathname.split("/").at(-1) ?? "";
		return reply(method, new URLSearchParams(String(init.body)));
	});
}

describe("Slack private-channel archival", () => {
	it.each(["already_archived", "channel_not_found"])(
		"treats %s as already complete",
		async (error) => {
			vi.stubGlobal(
				"fetch",
				createSlackFetch(() => Response.json({ ok: false, error })),
			);
			await expect(
				createSlackClient({ botToken: "xoxb-test" }).archiveChannel("C123"),
			).resolves.toBeUndefined();
		},
	);

	it("returns no channel when a deleted admissions channel is absent", async () => {
		const fetch = createSlackFetch((method) => {
			if (method === "conversations.list") return Response.json({ ok: true, channels: [] });
			if (method === "auth.test") return Response.json({ ok: true, user_id: "UBOT" });
			throw new Error(`Unexpected Slack method ${method}`);
		});
		vi.stubGlobal("fetch", fetch);
		await expect(
			createSlackClient({ botToken: "xoxb-test" }).findOwnedPrivateChannels(
				["host-2026-opptak"],
				"period",
			),
		).resolves.toEqual([]);
		expect(fetch).toHaveBeenCalledTimes(2);
	});

	it.each([
		{ description: "preferred name", name: "host-2026-opptak", id: "C123" },
		{ description: "fallback name", name: "host-2026-opptak-period", id: "C456" },
	])("finds the bot-owned private channel by its $description", async ({ name, id }) => {
		const fetch = createSlackFetch((method) => {
			if (method === "conversations.list")
				return Response.json({
					ok: true,
					channels: [
						{
							id,
							name,
							creator: "UBOT",
							is_private: true,
							purpose: { value: "period" },
						},
					],
				});
			if (method === "auth.test") return Response.json({ ok: true, user_id: "UBOT" });
			throw new Error(`Unexpected Slack method ${method}`);
		});
		vi.stubGlobal("fetch", fetch);
		await expect(
			createSlackClient({ botToken: "xoxb-test" }).findOwnedPrivateChannels(
				["host-2026-opptak", "host-2026-opptak-period"],
				"period",
			),
		).resolves.toEqual([id]);
		expect(fetch).toHaveBeenCalledTimes(2);
	});

	it("finds every owned channel with the preferred name first", async () => {
		const owned = { creator: "UBOT", is_private: true, purpose: { value: "period" } };
		vi.stubGlobal(
			"fetch",
			createSlackFetch((method) =>
				method === "auth.test"
					? Response.json({ ok: true, user_id: "UBOT" })
					: Response.json({
							ok: true,
							channels: [
								{ ...owned, id: "C-old", name: "h26-opptak" },
								{ ...owned, id: "C-new", name: "v26-opptak" },
							],
						}),
			),
		);
		await expect(
			createSlackClient({ botToken: "xoxb-test" }).findOwnedPrivateChannels(
				["v26-opptak", "h26-opptak"],
				"period",
			),
		).resolves.toEqual(["C-new", "C-old"]);
	});

	it("does not return channels without the exact private owner marker", async () => {
		vi.stubGlobal(
			"fetch",
			createSlackFetch((method) => {
				if (method === "conversations.list")
					return Response.json({
						ok: true,
						channels: [
							{
								id: "C123",
								name: "host-2026-opptak",
								creator: "UBOT",
								is_private: true,
								purpose: { value: "another-period" },
							},
						],
					});
				if (method === "auth.test") return Response.json({ ok: true, user_id: "UBOT" });
				throw new Error(`Unexpected Slack method ${method}`);
			}),
		);
		await expect(
			createSlackClient({ botToken: "xoxb-test" }).findOwnedPrivateChannels(
				["host-2026-opptak"],
				"period",
			),
		).resolves.toEqual([]);
	});
});

describe("Slack paged listings", () => {
	function stubMemberPages(pages: Array<{ ids: string[]; next?: string }>) {
		const cursors: Array<string | null> = [];
		const fetch = createSlackFetch((_method, params) => {
			cursors.push(params.get("cursor"));
			const page = pages[cursors.length - 1] ?? { ids: [], next: "more" };
			return Response.json({
				ok: true,
				members: page.ids.map((id) => ({ id, profile: { email: `${id}@ifinavet.no` } })),
				response_metadata: { next_cursor: page.next ?? "" },
			});
		});
		vi.stubGlobal("fetch", fetch);
		return cursors;
	}

	it("stops after a single page", async () => {
		const cursors = stubMemberPages([{ ids: ["U1", "U2"] }]);
		const members = await createSlackClient({ botToken: "xoxb-test" }).listMembers();
		expect(members.map(({ id }) => id)).toEqual(["U1", "U2"]);
		expect(cursors).toEqual([null]);
	});

	it("follows the cursor and keeps the order of the pages", async () => {
		const cursors = stubMemberPages([
			{ ids: ["U1"], next: "second" },
			{ ids: [], next: "third" },
			{ ids: ["U2"] },
		]);
		const members = await createSlackClient({ botToken: "xoxb-test" }).listMembers();
		expect(members.map(({ id }) => id)).toEqual(["U1", "U2"]);
		expect(cursors).toEqual([null, "second", "third"]);
	});

	it("gives up when the pages never end", async () => {
		const cursors = stubMemberPages([]);
		await expect(createSlackClient({ botToken: "xoxb-test" }).listMembers()).rejects.toThrow(
			"Slack returnerte for mange sider fra users.list.",
		);
		expect(cursors).toHaveLength(20);
	});

	it("reports the method Slack refused", async () => {
		vi.stubGlobal(
			"fetch",
			createSlackFetch(() => Response.json({ ok: false, error: "missing_scope" })),
		);
		await expect(createSlackClient({ botToken: "xoxb-test" }).listMembers()).rejects.toThrow(
			"Slack avviste users.list: missing_scope.",
		);
	});
});

describe("Slack managed channel membership", () => {
	it("removes a departed managed member but preserves manual members", async () => {
		const fetch = createSlackFetch((method, params) => {
			if (method === "auth.test") return Response.json({ ok: true, user_id: "UBOT" });
			if (method === "conversations.members")
				return Response.json({ ok: true, members: ["UBOT", "U-old", "U-manual"] });
			if (method === "conversations.kick" || method === "conversations.invite")
				return Response.json({ ok: true });
			throw new Error(`Unexpected Slack method ${method} ${params}`);
		});
		vi.stubGlobal("fetch", fetch);
		const persistManagedMembers = vi.fn().mockResolvedValue(undefined);

		await createSlackClient({ botToken: "xoxb-test" }).reconcileChannelMembers(
			"C123",
			["U-new"],
			["U-old"],
			persistManagedMembers,
		);

		expect(fetch).toHaveBeenCalledTimes(4);
		expect(fetch).toHaveBeenNthCalledWith(
			3,
			expect.any(String),
			expect.objectContaining({ body: expect.any(URLSearchParams) }),
		);
		expect(String(fetch.mock.calls[2]?.[1].body)).toContain("user=U-old");
		expect(String(fetch.mock.calls[3]?.[1].body)).toContain("users=U-new");
		expect(persistManagedMembers).toHaveBeenNthCalledWith(1, ["U-old", "U-new"]);
		expect(persistManagedMembers).toHaveBeenNthCalledWith(2, ["U-new"]);
	});
});
