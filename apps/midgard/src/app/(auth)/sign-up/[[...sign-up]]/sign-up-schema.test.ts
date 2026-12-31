import { describe, expect, it } from "vitest";
import { signUpFormSchema, verificationSchema } from "./sign-up-schema";

const valid = {
	firstName: "Ola",
	lastName: "Nordmann",
	email: "olanor@uio.no",
	password: "hemmelig1",
	confirmPassword: "hemmelig1",
	studyProgram: "Informatikk: programmering og systemarkitektur",
	degree: "Bachelor",
	year: 1,
};

function listSchemaIssues(changes: Record<string, unknown>) {
	const result = signUpFormSchema.safeParse({ ...valid, ...changes });
	return result.error?.issues.map(({ path, message }) => [path.join("."), message]) ?? [];
}

describe("signUpFormSchema", () => {
	it("accepts a complete profile", () => {
		expect(listSchemaIssues({})).toEqual([]);
	});

	it.each([
		"ola@uio.no",
		"ola@ifi.uio.no",
		"ola.nor+1@student.matnat.uio.no",
		"styret@ifinavet.no",
	])("accepts the email %s", (email) => {
		expect(listSchemaIssues({ email })).toEqual([]);
	});

	it.each(["ola@gmail.com", "ola@fakeuio.no", "ola@uio.no.example.com", "ola@mail.ifinavet.no"])(
		"rejects the email %s",
		(email) => {
			expect(listSchemaIssues({ email })).toEqual([
				["email", "E-post må være en gyldig uio e-postadresse"],
			]);
		},
	);

	it.each([
		["firstName", { firstName: "" }, "Fornavn er påkrevd"],
		["lastName", { lastName: "" }, "Etternavn er påkrevd"],
		[
			"password",
			{ password: "kort123", confirmPassword: "hemmelig1" },
			"Passord må være minst 8 tegn",
		],
		["confirmPassword", { confirmPassword: "kort123" }, "Bekreft passord må være minst 8 tegn"],
		["confirmPassword", { confirmPassword: "hemmelig2" }, "Passordene må være like"],
		["year", { year: 4 }, "År må være mellom 1 og 3 for Bachelor."],
	])("reports an invalid %s on its own field", (field, changes, message) => {
		expect(listSchemaIssues(changes)).toContainEqual([field, message]);
	});

	it.each([{ studyProgram: "Jus" }, { degree: "Doktorgrad" }, { year: 0 }, { year: 1.5 }])(
		"rejects the study profile %o",
		(changes) => {
			expect(listSchemaIssues(changes).map(([field]) => field)).toContain(Object.keys(changes)[0]);
		},
	);
});

describe("verifyingSchema", () => {
	it("needs all six characters of the code", () => {
		expect(verificationSchema.safeParse({ code: "123456" }).success).toBe(true);
		expect(verificationSchema.safeParse({ code: "12345" }).error?.issues[0]?.message).toBe(
			"Verifiseringkode må være 6 tegn",
		);
	});
});
