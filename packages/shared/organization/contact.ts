import { z } from "zod";
import { isIsoDate, osloToday } from "../time";
import { email } from "../validation";

export const CONTACT_FIELDS = ["phone", "birthDate", "privateEmail", "cardNumber"] as const;

export type ContactField = (typeof CONTACT_FIELDS)[number];

const EARLIEST_BIRTH_DATE = "1900-01-01";
const NORWEGIAN_NUMBER = /^\+47(\d{3})(\d{2})(\d{3})$/;

const phone = z
	.string()
	.transform((value) =>
		value
			.replace(/[\s-]/g, "")
			.replace(/^00/, "+")
			.replace(/^\d{8}$/, "+47$&"),
	)
	.pipe(z.string().regex(/^\+\d{8,15}$/, "Skriv åtte siffer, eller begynn med + og landkode."));

const birthDate = z
	.string()
	.trim()
	.refine(isIsoDate, "Velg en gyldig fødselsdato.")
	.refine(
		(date) => date >= EARLIEST_BIRTH_DATE && date <= osloToday(Date.now()),
		"Velg en gyldig fødselsdato.",
	);

const privateEmail = z.string().trim().toLowerCase().pipe(email("Skriv en gyldig e-postadresse."));

const cardNumber = z
	.string()
	.trim()
	.transform((value) => value.replaceAll(".", ""))
	.pipe(
		z.string().regex(/^[A-Za-z0-9 ]{4,30}$/, "Skriv kortnummeret slik det står på studentkortet."),
	);

export const contactSchemas = {
	phone,
	birthDate,
	privateEmail,
	cardNumber,
} satisfies Record<ContactField, z.ZodType<string, string>>;

export function formatPhone(value: string) {
	return value.replace(NORWEGIAN_NUMBER, "$1 $2 $3");
}

export function formatBirthDate(value: string) {
	return value.split("-").reverse().join(".");
}
