import { renderToString } from "react-dom/server";
import { expect, it } from "vitest";
import { useLocationHash } from "./use-location-hash";

function Hash({ serverHash }: Readonly<{ serverHash: string | null }>) {
	return JSON.stringify(useLocationHash(serverHash));
}

it.each([
	[null, "null"],
	["", "&quot;&quot;"],
])("renders the stand-in %j on the server", (serverHash, expected) => {
	window.location.hash = "#token=abc";
	expect(renderToString(<Hash serverHash={serverHash} />)).toBe(expected);
});
