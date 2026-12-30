"use client";

import type { Id } from "@workspace/backend/convex/dataModel";
import { formatNokFromOre } from "@workspace/shared/products";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { ActionButton } from "@workspace/ui/components/action-button";
import { CompanyLogo } from "@workspace/ui/components/company-logo";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@workspace/ui/components/table";
import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import type { ComponentProps } from "react";
import type { useSearchState } from "@/hooks/use-search-state";
import { type InvoiceSummary, isInvoiceSendable } from "../invoicing/invoice-labels";
import { MarkSentCheck } from "../invoicing/mark-sent-button";
import { ProductIcon } from "../products/product-icon";

const CELL = "h-14 px-1.5 py-1 sm:px-3";

type SearchState = ReturnType<typeof useSearchState>;

function InvoiceLink({
	invoiceId,
	search,
	...props
}: Omit<ComponentProps<typeof Link>, "href"> &
	Readonly<{ invoiceId: Id<"invoices">; search: SearchState }>) {
	const changes = { invoice: invoiceId };
	return (
		<Link
			{...props}
			href={search.buildHref(changes)}
			prefetch={false}
			onNavigate={(event) => {
				event.preventDefault();
				search.push(changes);
			}}
		/>
	);
}

function InvoiceAction({
	invoice,
	now,
	search,
}: Readonly<{ invoice: InvoiceSummary; now: number; search: SearchState }>) {
	if (invoice.status === "pending" && invoice.issue) {
		return (
			<ActionButton
				asChild
				hint={invoice.issue}
				variant="ghost"
				size="icon"
				className="rounded-full text-attention"
			>
				<InvoiceLink
					invoiceId={invoice._id}
					search={search}
					aria-label={`${invoice.companyName}: ${invoice.issue}`}
				>
					<TriangleAlert aria-hidden />
				</InvoiceLink>
			</ActionButton>
		);
	}
	if (!isInvoiceSendable(invoice, now)) return null;
	return <MarkSentCheck invoice={invoice} />;
}

export function InvoiceRows({
	invoices,
	colors,
	now,
	search,
}: Readonly<{
	invoices: readonly InvoiceSummary[];
	colors: ReadonlyMap<string, string>;
	now: number;
	search: SearchState;
}>) {
	return (
		<Table>
			<TableHeader className="sr-only">
				<TableRow>
					<TableHead>Bedrift</TableHead>
					<TableHead>Produkt</TableHead>
					<TableHead>Levert</TableHead>
					<TableHead>Beløp eks. mva.</TableHead>
					<TableHead>Handling</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{invoices.map((invoice) => {
					const date = formatOsloDate(invoice.serviceAt, DATE_PATTERNS.shortDateWithYear);
					return (
						<TableRow key={invoice._id} isLinkStretched>
							<TableCell className={`${CELL} w-full max-w-0`}>
								<div className="flex min-w-0 items-center gap-3">
									<span className="flex max-sm:hidden">
										<CompanyLogo name={invoice.companyName} url={invoice.logoUrl} />
									</span>
									<div className="min-w-0">
										<InvoiceLink
											invoiceId={invoice._id}
											search={search}
											className="line-clamp-2 font-medium wrap-anywhere whitespace-normal after:absolute after:inset-0"
										>
											{invoice.companyName || "Ukjent bedrift"}
										</InvoiceLink>
										<span
											aria-hidden
											className="block text-xs wrap-anywhere whitespace-normal text-muted-foreground sm:hidden"
										>
											{[
												formatOsloDate(invoice.serviceAt, DATE_PATTERNS.shortDate),
												invoice.product?.name,
											]
												.filter(Boolean)
												.join(", ")}
										</span>
									</div>
								</div>
							</TableCell>
							<TableCell className={CELL}>
								{invoice.product && (
									<div className="flex items-center gap-2">
										<ProductIcon
											category={invoice.product.category}
											color={colors.get(invoice.product.name)}
										/>
										<span className="text-muted-foreground max-sm:sr-only">
											{invoice.product.name}
										</span>
									</div>
								)}
							</TableCell>
							<TableCell className={`${CELL} text-muted-foreground tabular-nums max-sm:sr-only`}>
								{date}
							</TableCell>
							<TableCell className={`${CELL} text-right font-medium tabular-nums`}>
								{invoice.amountOre === undefined ? (
									<span className="sr-only">Mangler beløp</span>
								) : (
									formatNokFromOre(invoice.amountOre)
								)}
							</TableCell>
							<TableCell className={`${CELL} w-12`}>
								<div className="relative z-10 flex justify-end empty:hidden">
									<InvoiceAction invoice={invoice} now={now} search={search} />
								</div>
							</TableCell>
						</TableRow>
					);
				})}
			</TableBody>
		</Table>
	);
}
