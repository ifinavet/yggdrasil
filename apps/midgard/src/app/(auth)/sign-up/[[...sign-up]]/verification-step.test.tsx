import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { VerificationStep } from "./verification-step";

const SUBMIT = "Fullfør oppretting";
const RETRY = "Prøv å opprette studentprofilen på nytt";

it.each([
	["waiting for the code", { loading: false, profileCreationFailed: false }, [[SUBMIT, true]]],
	["verifying", { loading: true, profileCreationFailed: false }, [[SUBMIT, false]]],
	[
		"after the student profile failed",
		{ loading: false, profileCreationFailed: true },
		[
			[RETRY, true],
			[SUBMIT, true],
		],
	],
])("offers the right actions while %s", (_, state, expected) => {
	const html = renderToStaticMarkup(
		<VerificationStep {...state} errors={[]} onVerify={vi.fn()} onRetryProfileCreation={vi.fn()} />,
	);
	const buttons = [...html.matchAll(/<button([^>]*)>([^<]*)/g)].map(([, attributes, label]) => [
		label,
		!attributes?.includes(' disabled=""'),
	]);

	expect(buttons).toEqual(expected);
});
