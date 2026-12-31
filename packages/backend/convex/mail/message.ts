import { buildNormalizedEmailSchema, getEmailDomain } from "@workspace/shared/iam";
import { TEXT_BLANK } from "@workspace/shared/utils";
import { z } from "zod";

export const MAX_RECIPIENTS = 50;
export const MAX_SUBJECT_LENGTH = 200;
export const MAX_TEXT_LENGTH = 10_000;

const HIDDEN_CHARACTER = /(?![\n\t\u200D])[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}]/u;
const RESERVED_DOMAIN = /(?:^|\.)(?:example(?:\.(?:com|net|org))?|invalid|localhost|test)$/;
const TOKEN_LINK = /[#?&]token=[\w-]/i;

const recipients = z.array(
	buildNormalizedEmailSchema("En av mottakerne har ikke en gyldig e-postadresse.")
		.pipe(z.string().max(254, "En av e-postadressene er for lang."))
		.refine(
			(address) => !RESERVED_DOMAIN.test(getEmailDomain(address)),
			"En av mottakerne har en eksempeladresse. Bruk den riktige adressen.",
		),
);

const buildContentSchema = (maxLength: number, label: string) =>
	z
		.string()
		.transform((value) => value.replaceAll(/\r\n?/g, "\n").trim())
		.pipe(
			z
				.string()
				.min(1, `${label} mangler.`)
				.max(maxLength, `${label} kan ha høyst ${maxLength} tegn.`)
				.refine(
					(value) => !HIDDEN_CHARACTER.test(value),
					`${label} har skjulte tegn. Skriv den på nytt uten.`,
				)
				.refine(
					(value) => !TEXT_BLANK.test(value),
					`${label} har noe i klammer som ikke er fylt ut. Fyll det ut, eller fjern klammene.`,
				)
				.refine(
					(value) => !TOKEN_LINK.test(value),
					`${label} har en personlig lenke. Den kan bare sendes fra siden den hører til i Bifrost.`,
				),
		);

export const messageSchema = z
	.object({
		to: recipients.min(1, "E-posten mangler mottaker."),
		cc: recipients,
		bcc: recipients,
		subject: buildContentSchema(MAX_SUBJECT_LENGTH, "Emnet").refine(
			(subject) => !/[\n\t]/.test(subject),
			"Emnet må være på én linje.",
		),
		text: buildContentSchema(MAX_TEXT_LENGTH, "Teksten"),
	})
	.transform(({ to, cc, bcc, ...content }) => {
		const visible = new Set([...to, ...cc]);
		return {
			to: [...new Set(to)],
			cc: [...new Set(cc)].filter((address) => !to.includes(address)),
			bcc: [...new Set(bcc)].filter((address) => !visible.has(address)),
			...content,
		};
	})
	.refine(
		({ to, cc, bcc }) => to.length + cc.length + bcc.length <= MAX_RECIPIENTS,
		`En e-post kan ha høyst ${MAX_RECIPIENTS} mottakere, medregnet kopien til deg selv.`,
	);

export type MessageInput = z.input<typeof messageSchema>;
