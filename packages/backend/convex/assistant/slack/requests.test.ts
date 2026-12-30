import { describe, expect, it } from "vitest";
import { formatButtonValue, parseButtonRequest } from "./requests";

const buildBody = (actionId: string) =>
	new URLSearchParams({
		payload: JSON.stringify({
			type: "block_actions",
			user: { id: "U1" },
			channel: { id: "C1" },
			message: { ts: "2", thread_ts: "1" },
			actions: [{ action_id: actionId, value: formatButtonValue("p1", 3) }],
		}),
	}).toString();

describe("a press on a button in Slack", () => {
	it.each([
		["confirm", "confirm"],
		["undo", "undo"],
		["undoStraffepils", "undo"],
	])("reads %s as %s", (actionId, response) => {
		expect(parseButtonRequest(buildBody(actionId))).toMatchObject({
			response,
			proposalId: "p1",
			cardVersion: 3,
		});
	});

	it("ignores an unknown button", () => {
		expect(parseButtonRequest(buildBody("slett"))).toBeNull();
	});
});
