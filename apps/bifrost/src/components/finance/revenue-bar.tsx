import { formatNokFromOre } from "@workspace/shared/products";
import { ActionHint } from "@workspace/ui/components/action-button";
import { cn } from "@workspace/ui/lib/utils";
import { INSIGHT_NEUTRAL_COLOR } from "@/components/common/chart-colors";
import {
	INVOICE_VIEWS,
	type InvoiceSummary,
	type InvoiceView,
	sumInvoicesByProduct,
} from "../invoicing/invoice-labels";

export type InvoiceGroups = Record<(typeof INVOICE_VIEWS)[number]["key"], InvoiceSummary[]>;

export function RevenueBar({
	groups,
	view,
	colors,
}: Readonly<{
	groups: InvoiceGroups;
	view: InvoiceView;
	colors: ReadonlyMap<string, string>;
}>) {
	const segments = INVOICE_VIEWS.flatMap(({ key, label }) =>
		sumInvoicesByProduct(groups[key]).map(({ name, ore }) => ({
			key: `${key}:${name}`,
			color: (name && colors.get(name)) ?? INSIGHT_NEUTRAL_COLOR,
			ore,
			isDimmed: key !== view,
			hint: `${name ?? "Uten produkt"}, ${label.toLowerCase()}: ${formatNokFromOre(ore)}`,
		})),
	);
	if (segments.length === 0) return <div aria-hidden className="h-3 rounded-full bg-muted" />;

	return (
		<ul aria-label="Beløp per produkt" className="flex h-3 gap-0.5 overflow-hidden rounded-full">
			{segments.map(({ key, color, ore, isDimmed, hint }) => (
				<ActionHint key={key} hint={hint}>
					<li
						className={cn("min-w-1 basis-0 transition-opacity", isDimmed && "opacity-25")}
						style={{ flexGrow: ore, background: color }}
					>
						<span className="sr-only">{hint}</span>
					</li>
				</ActionHint>
			))}
		</ul>
	);
}
