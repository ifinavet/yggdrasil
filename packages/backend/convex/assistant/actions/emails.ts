import { z } from "zod";
import { hasUserRole, internalRoles } from "../../auth/accessRights";
import { MAX_RECIPIENTS, MAX_SUBJECT_LENGTH, MAX_TEXT_LENGTH } from "../../mail/message";
import { type Action, buildTextInput, defineAction } from "./define";

const addressList = z.string().max(MAX_RECIPIENTS * 256);

const splitAddresses = (list = "") =>
	list.split(/[,;\n]/).flatMap((address) => address.trim() || []);

export const send: Action = defineAction({
	description:
		"Send en e-post til hvem som helst utenfor eller i Navet. Brukeren leser hele e-posten på kortet og sender den selv. Brukeren får alltid blindkopi til sin egen adresse, så ikke legg den til.",
	input: z.object({
		to: addressList.describe(
			"E-postadressene til mottakerne, med komma mellom. Bare adresser brukeren har gitt, eller som står i Bifrost.",
		),
		cc: addressList.optional().describe("Kopi, med komma mellom adressene."),
		bcc: addressList.optional().describe("Blindkopi, med komma mellom adressene."),
		sender: buildTextInput(254)
			.optional()
			.describe(
				"Adressen e-posten sendes fra, og som svarene går til. En av emailSenders. Uten den brukes brukerens egen.",
			),
		subject: buildTextInput(MAX_SUBJECT_LENGTH),
		text: buildTextInput(MAX_TEXT_LENGTH).describe(
			"Hele teksten med hilsen og underskrift, som ren tekst uten Markdown. Ingenting blir lagt til.",
		),
	}),
	isAllowed: (ctx, userId) => hasUserRole(ctx, userId, internalRoles),
	plan: (_ctx, { to, cc, bcc, ...content }) => ({
		title: "Send e-post",
		changes: [
			{ label: "Til", to },
			{ label: "Emne", to: content.subject },
		],
		path: "/assistant",
		email: {
			...content,
			to: splitAddresses(to),
			cc: splitAddresses(cc),
			bcc: splitAddresses(bcc),
		},
	}),
});
