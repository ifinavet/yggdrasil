const nokFormat = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 0 });

export function formatNok(amount: number): string {
	return nokFormat.format(amount);
}
