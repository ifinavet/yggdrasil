import { describe, expect, it } from "vitest";
import { type Connections, getGoogleConnection, getSlackConnection } from "./connections";

function createConnections(overrides: Partial<Connections>): Connections {
	return {
		uioEmail: "karinor@uio.no",
		google: "created",
		welcomeSent: true,
		slackLinked: false,
		...overrides,
	};
}

describe("getGoogleConnection", () => {
	it("counts created and reused accounts as connected", () => {
		expect(getGoogleConnection(createConnections({ google: "created" })).isConnected).toBe(true);
		expect(getGoogleConnection(createConnections({ google: "existing" })).isConnected).toBe(true);
	});

	it("treats pending, suspended and missing accounts as not connected", () => {
		for (const google of ["pending", "suspended", "not_applicable"] as const) {
			expect(getGoogleConnection(createConnections({ google })).isConnected).toBe(false);
		}
	});
});

describe("getSlackConnection", () => {
	it("is connected once Slack knows the member", () => {
		expect(getSlackConnection(createConnections({ slackLinked: true }))).toEqual({
			isConnected: true,
			text: "Er med i Slack",
		});
	});

	it("tells an unanswered invite apart from no invite", () => {
		expect(getSlackConnection(createConnections({ welcomeSent: true })).text).toBe(
			"Invitert, har ikke blitt med ennå",
		);
		expect(getSlackConnection(createConnections({ welcomeSent: false })).text).toBe(
			"Ikke invitert ennå",
		);
	});
});
