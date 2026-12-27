export type CompanyBilling = { address: string; email: string; reference: string };

export type ApplicationBilling = Partial<CompanyBilling> & {
	details?: string;
	ehfInvoice?: boolean;
};

export function invoiceBilling(
	{ address, email, reference, details }: ApplicationBilling,
	onFile?: CompanyBilling | null,
): Partial<CompanyBilling> | undefined {
	if (address || email || reference || details) {
		return { address: address ?? details, email, reference };
	}
	return onFile ?? undefined;
}

export function isCompleteBilling(billing: ApplicationBilling): billing is CompanyBilling {
	return Boolean(billing.address && billing.email && billing.reference);
}
