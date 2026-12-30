import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createSignUpError, type SignUpError, SignUpErrors } from "./sign-up-errors";

function renderErrorMessages(errors: SignUpError[]) {
	const html = renderToStaticMarkup(<SignUpErrors errors={errors} />);
	return [...html.matchAll(/<li>([^<]*)<\/li>/g)].map(([, message]) => message);
}

describe("SignUpErrors", () => {
	it("renders nothing without errors", () => {
		expect(renderToStaticMarkup(<SignUpErrors errors={[]} />)).toBe("");
	});

	it("shows the long message of each error, in the order Clerk sent them", () => {
		expect(
			renderErrorMessages([
				createSignUpError("form_identifier_exists", "E-postadressen er allerede i bruk."),
				createSignUpError("form_password_pwned", "Passordet er lekket."),
			]),
		).toEqual(["E-postadressen er allerede i bruk.", "Passordet er lekket."]);
	});

	it("shows only the first message for a repeated code", () => {
		expect(
			renderErrorMessages([
				createSignUpError("form_password_pwned", "Første"),
				createSignUpError("form_identifier_exists", "Andre"),
				createSignUpError("form_password_pwned", "Tredje"),
			]),
		).toEqual(["Første", "Andre"]);
	});
});
