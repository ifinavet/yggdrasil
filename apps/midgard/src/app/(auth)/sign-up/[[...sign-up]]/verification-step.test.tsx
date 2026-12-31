import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { VerificationStep } from "./verification-step";

const SUBMIT = "Fullfør oppretting";
const RETRY = "Prøv å opprette studentprofilen på nytt";

it.each([
	["waiting for the code", { isLoading: false, isProfileCreationFailed: false }, [[SUBMIT, true]]],
	["verifying", { isLoading: true, isProfileCreationFailed: false }, [[SUBMIT, false]]],
	[
		"after the student profile failed",
		{ isLoading: false, isProfileCreationFailed: true },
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
