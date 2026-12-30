import { z } from "zod";
import { buildEmailSchema, buildTextSchema } from "../validation";

export const billingAddressSchema = z.object({
	address: buildTextSchema(300, "Skriv fakturaadressen."),
	email: buildEmailSchema("Skriv en gyldig fakturaepost."),
});

export const billingAddressChoice = {
	addressId: z.string().optional(),
	address: z.string().optional(),
	email: z.string().optional(),
};

export function requireBillingAddress(
	{ addressId, address = "", email = "" }: z.infer<z.ZodObject<typeof billingAddressChoice>>,
	ctx: z.RefinementCtx,
) {
	if (addressId) return;
	const typed = billingAddressSchema.safeParse({ address, email });
	for (const { path, message } of typed.error?.issues ?? []) {
		ctx.addIssue({ code: "custom", path, message });
	}
}

export type SavedBillingAddress = Readonly<{ _id: string; address: string; email: string }>;

export function maskEmail(email: string): string {
	return email.replace(/^(.).*(?=@)/, "$1•••");
}
