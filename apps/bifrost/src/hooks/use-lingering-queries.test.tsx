// @vitest-environment jsdom
import { api } from "@workspace/backend/convex/api";
import { useConvex } from "convex/react";
import { getFunctionName } from "convex/server";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LINGER_MS, useLingeringQueries } from "./use-lingering-queries";

vi.mock("convex/react", () => ({ useConvex: vi.fn() }));

const QUERIES = [api.auth.accessRights.currentRole, api.iam.queries.overview];
const names = QUERIES.map((query) => getFunctionName(query));
const open: string[] = [];

function Page() {
	useLingeringQueries(QUERIES);
	return null;
}

async function visit() {
	const root = createRoot(document.createElement("div"));
	await act(async () => root.render(<Page />));
	return () => act(async () => root.unmount());
}

beforeEach(() => {
	Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
	vi.useFakeTimers();
	open.length = 0;
	const watchQuery = (query: (typeof QUERIES)[number]) => ({
		onUpdate: () => {
			const name = getFunctionName(query);
			open.push(name);
			return () => open.splice(open.indexOf(name), 1);
		},
	});
	vi.mocked(useConvex).mockReturnValue({ watchQuery } as never);
});

afterEach(() => vi.useRealTimers());

it("stays subscribed until the linger time ends", async () => {
	const leave = await visit();
	expect(open).toEqual(names);
	await leave();
	vi.advanceTimersByTime(LINGER_MS - 1);
	expect(open).toEqual(names);
	vi.advanceTimersByTime(1);
	expect(open).toEqual([]);
});

it("keeps a return visit subscribed when the first visit expires", async () => {
	const leave = await visit();
	await leave();
	vi.advanceTimersByTime(LINGER_MS / 2);
	await visit();
	vi.advanceTimersByTime(LINGER_MS);
	expect(open).toEqual(names);
});
