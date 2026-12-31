"use client";

import { api } from "@workspace/backend/convex/api";
import { buildSemesterKey, formatCount, ORE_PER_KRONE } from "@workspace/shared/products";
import { formatSemesterCode, getEventSemesterRange } from "@workspace/shared/time";
import { ActionButton } from "@workspace/ui/components/action-button";
import { Button } from "@workspace/ui/components/button";
import { EmptyState } from "@workspace/ui/components/empty-state";
import { ListSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { SidePanel } from "@workspace/ui/components/side-panel";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@workspace/ui/components/tabs";
import { Heading } from "@workspace/ui/components/title";
import { cn } from "@workspace/ui/lib/utils";
import { usePaginatedQuery, useQuery } from "convex/react";
import { ChartColumn, ChevronRight, Tag } from "lucide-react";
import Link from "next/link";
import { useAllPages } from "@/hooks/use-all-pages";
import { useMinute } from "@/hooks/use-minute";
import { useSearchState } from "@/hooks/use-search-state";
import { buildProductColors } from "../common/chart-colors";
import { LoadMoreButton } from "../common/load-more-button";
import {
	groupPendingInvoices,
	INVOICE_VIEWS,
	listInvoiceSemesters,
	parseInvoiceView,
	selectInvoiceSemester,
	sumInvoices,
} from "../invoicing/invoice-labels";
import { SemesterSelect } from "../products/semester-select";
import { FINANCE_ROUTES } from "./finance-routes";
import { InvoicePanel } from "./invoice-panel";
import { InvoiceRows } from "./invoice-rows";
import { PriceList } from "./price-list";
import { RevenueBar } from "./revenue-bar";

const CANCELLED_PAGE_SIZE = 30;

function InvoiceListSkeleton() {
	return (
		<LoadingRegion label="Laster fakturaer">
			<ListSkeleton rows={5} />
		</LoadingRegion>
	);
}

type InvoiceContext = Omit<Parameters<typeof InvoiceRows>[0], "invoices">;

function CancelledInvoices(context: InvoiceContext) {
	const { results, status, loadMore } = usePaginatedQuery(
		api.invoicing.admin.list,
		{ status: "cancelled" },
		{ initialNumItems: CANCELLED_PAGE_SIZE },
	);
	return (
		<section aria-label="Avbrutte fakturaer" className="space-y-3">
			{status === "LoadingFirstPage" && <InvoiceListSkeleton />}
			{status === "Exhausted" && results.length === 0 && (
				<EmptyState>Ingen avbrutte fakturaer</EmptyState>
			)}
			{results.length > 0 && <InvoiceRows invoices={results} {...context} />}
			<LoadMoreButton status={status} onLoadMore={() => loadMore(CANCELLED_PAGE_SIZE)} />
		</section>
	);
}

export function FinanceOverview() {
	const search = useSearchState();
	const now = useMinute();
	const view = parseInvoiceView(search.get("status"));
	const semesters = listInvoiceSemesters(now);
	const semester = selectInvoiceSemester(search.get("semester"), semesters, now);
	const products = useQuery(api.products.queries.listAll, {});
	const pendingInvoices = useAllPages(api.invoicing.admin.list, { status: "pending" });
	const sent = useAllPages(api.invoicing.admin.list, {
		status: "sent",
		service: getEventSemesterRange(semester.semester, semester.year),
	});
	const groups = { ...groupPendingInvoices(pendingInvoices.results, now), sent: sent.results };
	const isCompleteByGroup = {
		ready: pendingInvoices.isComplete,
		upcoming: pendingInvoices.isComplete,
		sent: sent.isComplete,
	};
	const colors = buildProductColors(products?.map((product) => product.name) ?? []);
	const context = { colors, now, search };
	const isCancelledShown = search.get("cancelled") !== null;
	const showView = (key: string) => search.replace({ status: key === "ready" ? null : key });

	return (
		<div className="max-w-5xl space-y-4">
			<div className="flex items-center gap-1">
				<Heading as="h1" className="mr-auto">
					Økonomi
				</Heading>
				<ActionButton asChild hint="Inntekter i Innsikt" variant="ghost" size="icon">
					<Link href={FINANCE_ROUTES.revenue} aria-label="Inntekter i Innsikt">
						<ChartColumn aria-hidden />
					</Link>
				</ActionButton>
				<ActionButton
					hint="Prisliste"
					aria-label="Prisliste"
					variant="ghost"
					size="icon"
					onClick={() => search.push({ panel: "prices" })}
				>
					<Tag aria-hidden />
				</ActionButton>
			</div>
			<Tabs value={view} onValueChange={showView} className="gap-4">
				<TabsList variant="figure" aria-label="Fakturaer">
					{INVOICE_VIEWS.map(({ key, label }) => (
						<TabsTrigger key={key} value={key}>
							<span className="font-normal text-muted-foreground">
								{label}
								{key === "sent" && ` ${formatSemesterCode(semester)}`}
							</span>
							{isCompleteByGroup[key] ? (
								<span className="text-base font-semibold text-foreground tabular-nums sm:text-2xl">
									{formatCount(sumInvoices(groups[key]) / ORE_PER_KRONE)}
									<span className="max-sm:sr-only"> kr</span>
								</span>
							) : (
								<Skeleton className="h-6 w-16 sm:h-8 sm:w-28" />
							)}
						</TabsTrigger>
					))}
				</TabsList>
				{pendingInvoices.isComplete && sent.isComplete ? (
					<RevenueBar groups={groups} view={view} colors={colors} />
				) : (
					<Skeleton className="h-3 rounded-full" />
				)}
				{INVOICE_VIEWS.map(({ key, emptyText }) => (
					<TabsContent key={key} value={key} className="space-y-3">
						{key === "sent" && semesters.length > 1 && (
							<SemesterSelect
								semesters={semesters}
								value={buildSemesterKey(semester)}
								onChange={(value) => search.replace({ semester: value })}
							/>
						)}
						{!isCompleteByGroup[key] && <InvoiceListSkeleton />}
						{isCompleteByGroup[key] && groups[key].length === 0 && (
							<EmptyState>{emptyText}</EmptyState>
						)}
						{isCompleteByGroup[key] && groups[key].length > 0 && (
							<InvoiceRows invoices={groups[key]} {...context} />
						)}
					</TabsContent>
				))}
			</Tabs>
			<Button
				variant="link"
				className="text-muted-foreground has-[>svg]:px-0"
				aria-expanded={isCancelledShown}
				onClick={() => search.replace({ cancelled: isCancelledShown ? null : "1" })}
			>
				<ChevronRight aria-hidden className={cn(isCancelledShown && "rotate-90")} />
				Avbrutte fakturaer
			</Button>
			{isCancelledShown && <CancelledInvoices {...context} />}
			<InvoicePanel
				invoiceId={search.get("invoice")}
				onClose={() => search.close({ invoice: null })}
			/>
			<SidePanel
				isOpen={search.get("panel") === "prices"}
				onClose={() => search.close({ panel: null })}
			>
				<PriceList products={products} colors={colors} />
			</SidePanel>
		</div>
	);
}
