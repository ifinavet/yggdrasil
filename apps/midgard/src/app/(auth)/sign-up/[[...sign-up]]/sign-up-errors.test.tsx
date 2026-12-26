import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { type SignUpError, SignUpErrors, signUpError } from "./sign-up-errors";

function messages(errors: SignUpError[]) {
	const html = renderToStaticMarkup(<SignUpErrors errors={errors} />);
	return [...html.matchAll(/<li>([^<]*)<\/li>/g)].map(([, message]) => message);
}

describe("SignUpErrors", () => {
	it("renders nothing without errors", () => {
		expect(renderToStaticMarkup(<SignUpErrors errors={[]} />)).toBe("");
	});

	it("shows the long message of each error, in the order Clerk sent them", () => {
		expect(
			messages([
				signUpError("form_identifier_exists", "E-postadressen er allerede i bruk."),
				signUpError("form_password_pwned", "Passordet er lekket."),
			]),
		).toEqual(["E-postadressen er allerede i bruk.", "Passordet er lekket."]);
	});

	it("shows only the first message for a repeated code", () => {
		expect(
			messages([
				signUpError("form_password_pwned", "Første"),
				signUpError("form_identifier_exists", "Andre"),
				signUpError("form_password_pwned", "Tredje"),
			]),
		).toEqual(["Første", "Andre"]);
	});
});
