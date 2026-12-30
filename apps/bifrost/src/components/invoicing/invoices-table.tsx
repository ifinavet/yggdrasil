"use client";

import { api } from "@workspace/backend/convex/api";
import { formatNokFromOre } from "@workspace/shared/products";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { EmptyState } from "@workspace/ui/components/empty-state";
import { ListSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@workspace/ui/components/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@workspace/ui/components/tabs";
import { Heading } from "@workspace/ui/components/title";
import { usePaginatedQuery } from "convex/react";
import Link from "next/link";
import { LIST_CELL, LIST_HEAD } from "@/components/common/table-classes";
import { groupPending, type InvoiceSummary, KIND_LABELS } from "./invoice-labels";
import { INVOICE_ROUTES } from "./invoice-routes";
import { MarkSentButton } from "./mark-sent-button";

type InvoicePage = ReturnType<typeof usePaginatedQuery<typeof api.invoicing.admin.list>>;

function LoadMore({ page }: Readonly<{ page: InvoicePage }>) {
	if (page.status === "Exhausted" || page.status === "LoadingFirstPage") return null;
	return (
		<Button
			className="mt-4"
			variant="outline"
			disabled={page.isLoading}
			onClick={() => page.loadMore(30)}
		>
			Vis flere
		</Button>
	);
}

function InvoiceListSkeleton({ label }: Readonly<{ label: string }>) {
	return (
		<LoadingRegion label={label}>
			<ListSkeleton rows={5} />
		</LoadingRegion>
	);
}

function InvoicePageRows({
	page,
	loadingMessage,
	emptyMessage,
}: Readonly<{ page: InvoicePage; loadingMessage: string; emptyMessage: string }>) {
	if (page.status === "LoadingFirstPage") return <InvoiceListSkeleton label={loadingMessage} />;
	if (page.results.length === 0) return <EmptyState>{emptyMessage}</EmptyState>;
	return <InvoiceRows invoices={page.results} />;
}

export function InvoicesTable() {
	const pending = usePaginatedQuery(
		api.invoicing.admin.list,
		{ status: "pending" },
		{ initialNumItems: 30 },
	);
	const sent = usePaginatedQuery(
		api.invoicing.admin.list,
		{ status: "sent" },
		{ initialNumItems: 30 },
	);
	const cancelled = usePaginatedQuery(
		api.invoicing.admin.list,
		{ status: "cancelled" },
		{ initialNumItems: 30 },
	);
	const groups = groupPending(pending.results);

	return (
		<div className="flex flex-col gap-5">
			<div>
				<Heading as="h1">Fakturaer</Heading>
			</div>
			{process.env.NEXT_PUBLIC_LOCAL_DEV === "true" && (
				<p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
					Lokale eksempeldata, ingen Fiken-kobling
				</p>
			)}
			<Tabs defaultValue="pending">
				<TabsList>
					<TabsTrigger value="pending">Til fakturering</TabsTrigger>
					<TabsTrigger value="sent">Sendt</TabsTrigger>
					<TabsTrigger value="cancelled">Avbrutt</TabsTrigger>
				</TabsList>
				<TabsContent value="pending" className="mt-5 space-y-6">
					{pending.status === "LoadingFirstPage" ? (
						<InvoiceListSkeleton label="Laster fakturagrunnlag" />
					) : (
						<>
							<section className="space-y-3" aria-labelledby="ready-invoices-heading">
								<h2
									id="ready-invoices-heading"
									className="rounded-md bg-primary-light px-4 py-3 text-base font-semibold"
								>
									Klar nå
								</h2>
								{groups.ready.length ? (
									<InvoiceRows invoices={groups.ready} />
								) : (
									<EmptyState>Ingen leveranser klare til fakturering.</EmptyState>
								)}
							</section>
							{groups.blocked.length > 0 && (
								<section
									className="space-y-3 border-t pt-6"
									aria-labelledby="blocked-invoices-heading"
								>
									<h2 id="blocked-invoices-heading" className="text-base font-semibold">
										Trenger opplysninger
									</h2>
									<InvoiceRows invoices={groups.blocked} />
								</section>
							)}
							<section
								className="space-y-3 border-t pt-6"
								aria-labelledby="upcoming-invoices-heading"
							>
								<h2
									id="upcoming-invoices-heading"
									className="text-base font-semibold text-muted-foreground"
								>
									Kommende
								</h2>
								{groups.upcoming.length ? (
									<InvoiceRows invoices={groups.upcoming} />
								) : (
									<EmptyState>Ingen kommende leveranser.</EmptyState>
								)}
							</section>
							<LoadMore page={pending} />
						</>
					)}
				</TabsContent>
				<TabsContent value="sent" className="mt-5 space-y-3">
					<InvoicePageRows
						page={sent}
						loadingMessage="Laster sendte fakturaer"
						emptyMessage="Ingen fakturaer er merket som sendt."
					/>
					<LoadMore page={sent} />
				</TabsContent>
				<TabsContent value="cancelled" className="mt-5 space-y-3">
					<InvoicePageRows
						page={cancelled}
						loadingMessage="Laster avbrutte fakturaer"
						emptyMessage="Ingen avbrutte fakturaer."
					/>
					<LoadMore page={cancelled} />
				</TabsContent>
			</Tabs>
		</div>
	);
}

function InvoiceRows({ invoices }: Readonly<{ invoices: InvoiceSummary[] }>) {
	const showSentDate = invoices[0]?.status === "sent";
	return (
		<>
			<Box tone="plain" divided className="md:hidden">
				{invoices.map((invoice) => (
					<div key={invoice._id} className="space-y-3 p-4">
						<div className="flex items-start justify-between gap-3">
							<div className="min-w-0">
								<Link
									href={INVOICE_ROUTES.detail(invoice._id)}
									className="text-sm font-medium hover:underline focus-visible:underline"
								>
									{invoice.companyName}
								</Link>
								<p className="mt-0.5 text-xs text-muted-foreground">
									{invoice.invoiceText ?? KIND_LABELS[invoice.kind]}
								</p>
							</div>
							<span className="shrink-0 text-sm font-medium whitespace-nowrap tabular-nums">
								{invoice.amountOre === undefined
									? "Mangler pris"
									: formatNokFromOre(invoice.amountOre)}
							</span>
						</div>
						<div className="flex flex-wrap items-center justify-between gap-2">
							<span className="text-xs text-muted-foreground">
								{formatOsloDate(invoice.sentAt ?? invoice.serviceAt, DATE_PATTERNS.numericDate)}
							</span>
							{invoice.status === "pending" &&
								invoice.serviceAt <= Date.now() &&
								!invoice.issue && <MarkSentButton invoiceId={invoice._id} />}
						</div>
						{invoice.issue && <p className="text-xs text-destructive">{invoice.issue}</p>}
					</div>
				))}
			</Box>
			<div className="hidden md:block">
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead className={LIST_HEAD}>Bedrift og grunnlag</TableHead>
							<TableHead className={LIST_HEAD}>Levert</TableHead>
							<TableHead className={LIST_HEAD}>Beløp eks. mva</TableHead>
							{showSentDate && <TableHead className={LIST_HEAD}>Sendt</TableHead>}
							<TableHead className={`${LIST_HEAD} text-right`}>Handling</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{invoices.map((invoice) => (
							<TableRow key={invoice._id}>
								<TableCell className={LIST_CELL}>
									<Link
										href={INVOICE_ROUTES.detail(invoice._id)}
										className="font-medium text-foreground hover:underline focus-visible:underline"
									>
										{invoice.companyName}
									</Link>
									<p
										className="max-w-sm truncate text-xs text-muted-foreground"
										title={invoice.invoiceText ?? KIND_LABELS[invoice.kind]}
									>
										{invoice.invoiceText ?? KIND_LABELS[invoice.kind]}
									</p>
									{invoice.issue && (
										<p className="mt-1 max-w-xs text-xs text-destructive">{invoice.issue}</p>
									)}
								</TableCell>
								<TableCell className={`${LIST_CELL} whitespace-nowrap tabular-nums`}>
									{formatOsloDate(invoice.serviceAt, DATE_PATTERNS.numericDate)}
								</TableCell>
								<TableCell className={`${LIST_CELL} whitespace-nowrap tabular-nums`}>
									{invoice.amountOre === undefined
										? "Mangler pris"
										: formatNokFromOre(invoice.amountOre)}
								</TableCell>
								{showSentDate && (
									<TableCell className={`${LIST_CELL} whitespace-nowrap tabular-nums`}>
										{invoice.sentAt && formatOsloDate(invoice.sentAt, DATE_PATTERNS.numericDate)}
									</TableCell>
								)}
								<TableCell className={`${LIST_CELL} text-right`}>
									{invoice.status === "pending" &&
										invoice.serviceAt <= Date.now() &&
										!invoice.issue && <MarkSentButton invoiceId={invoice._id} />}
								</TableCell>
							</TableRow>
						))}
					</TableBody>
				</Table>
			</div>
		</>
	);
}
