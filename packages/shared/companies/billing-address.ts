import { orderBillingSchema } from "../job-listing-orders";

export const billingAddressSchema = orderBillingSchema.omit({ reference: true });

export type SavedBillingAddress = Readonly<{ _id: string; address: string; email: string }>;

export function maskEmail(email: string): string {
	return email.replace(/^(.).*(?=@)/, "$1•••");
}
