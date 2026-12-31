"use client";

import { api } from "@workspace/backend/convex/api";
import type { JobListingsGuideStep } from "@workspace/shared/job-listings";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { ActionButton } from "@workspace/ui/components/action-button";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { CompanyLogo } from "@workspace/ui/components/company-logo";
import { Fold } from "@workspace/ui/components/fold";
import { SearchField } from "@workspace/ui/components/search-field";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@workspace/ui/components/table";
import { Heading } from "@workspace/ui/components/title";
import { cn } from "@workspace/ui/lib/utils";
import { type Preloaded, useMutation, usePreloadedQuery, useQuery } from "convex/react";
import { ClipboardList, Plus } from "lucide-react";
import Link from "next/link";
import { Fragment, useMemo, useState } from "react";
import { toast } from "sonner";
import { LIST_CELL, LIST_HEAD } from "@/components/common/table-classes";
import { PendingOrdersAlert } from "@/components/job-listing-orders/pending-orders-alert";
import { buildSearchFolds } from "@/lib/search";
import { JobTypeLabel } from "../job-type-label";
import { GuideHint, GuideProvider, GuideReplay } from "./guide";
import {
	buildPublicListingUrl,
	isDeadlineNear,
	type OverviewListing,
	splitIntoSections,
} from "./sections";

function PublishToggle({ listing }: Readonly<{ listing: OverviewListing }>) {
	const setPublished = useMutation(api.jobListings.mutations.setPublished);
	const [isPending, setIsPending] = useState(false);

	const toggle = async () => {
		setIsPending(true);
		try {
			await setPublished({ id: listing._id, published: !listing.published });
		} catch (error) {
			toast.error(getConvexErrorMessage(error));
		} finally {
			setIsPending(false);
		}
	};

	return (
		<Button
			size="sm"
			variant={listing.published ? "outline" : "default"}
			disabled={isPending}
			onClick={() => void toggle()}
		>
			{listing.published ? "Avpubliser" : "Publiser"}
		</Button>
	);
}

function ListingRow({
	listing,
	now,
	archived,
	isGuided,
}: Readonly<{ listing: OverviewListing; now: number; archived: boolean; isGuided: boolean }>) {
	const hasUpcomingDeadline = !archived && listing.published && isDeadlineNear(listing, now);

	const identity = (
		<div className="flex min-w-0 items-center gap-3">
			<CompanyLogo name={listing.companyName} url={listing.companyLogo} />
			<div>
				<Link
					href={`/job-listings/${listing._id}`}
					className="block font-medium after:absolute after:inset-0"
				>
					{listing.title}
				</Link>
				<span className="block text-xs text-muted-foreground">{listing.companyName}</span>
			</div>
		</div>
	);

	return (
		<TableRow isLinkStretched>
			<TableCell className={LIST_CELL}>
				{isGuided ? <GuideHint step="publish">{identity}</GuideHint> : identity}
			</TableCell>
			<TableCell className={cn(LIST_CELL, "hidden sm:table-cell")}>
				<span className="inline-flex items-center gap-2">
					<JobTypeLabel type={listing.type} />
				</span>
			</TableCell>
			<TableCell
				className={cn(
					LIST_CELL,
					"whitespace-nowrap tabular-nums",
					hasUpcomingDeadline && "font-medium text-attention",
				)}
			>
				{formatOsloDate(listing.deadline, DATE_PATTERNS.shortDateWithYear)}
			</TableCell>
			{archived ? null : (
				<TableCell className={LIST_CELL}>
					<div className="relative z-10 flex justify-end gap-2">
						{listing.published ? (
							<Button asChild size="sm" variant="ghost">
								<a href={buildPublicListingUrl(listing)} target="_blank" rel="noreferrer">
									Vis på nettsiden
								</a>
							</Button>
						) : null}
						<PublishToggle listing={listing} />
					</div>
				</TableCell>
			)}
		</TableRow>
	);
}

function GroupRow({ label, count }: Readonly<{ label: string; count: number }>) {
	return (
		<TableRow className="bg-sidebar hover:bg-sidebar">
			<TableCell colSpan={4} className="px-3 py-1.5 text-xs font-semibold text-muted-foreground">
				{label}, {count}
			</TableCell>
		</TableRow>
	);
}

function ListingsTable({
	groups,
	now,
	archived,
	guidedId,
}: Readonly<{
	groups: { label?: string; listings: OverviewListing[] }[];
	now: number;
	archived: boolean;
	guidedId?: string;
}>) {
	return (
		<Table>
			{archived ? null : (
				<TableHeader>
					<TableRow className="hover:bg-transparent">
						<TableHead className={LIST_HEAD}>Stilling</TableHead>
						<TableHead className={cn(LIST_HEAD, "hidden sm:table-cell")}>Type</TableHead>
						<TableHead className={LIST_HEAD}>Frist</TableHead>
						<TableHead className={LIST_HEAD} />
					</TableRow>
				</TableHeader>
			)}
			<TableBody className="text-sm">
				{groups.map((group) => (
					<Fragment key={group.label ?? "all"}>
						{group.label ? <GroupRow label={group.label} count={group.listings.length} /> : null}
						{group.listings.map((listing) => (
							<ListingRow
								key={listing._id}
								listing={listing}
								now={now}
								archived={archived}
								isGuided={listing._id === guidedId}
							/>
						))}
					</Fragment>
				))}
			</TableBody>
		</Table>
	);
}

export function JobListingsOverview({
	preloadedListings,
	now,
	isAdmin,
}: Readonly<{
	preloadedListings: Preloaded<typeof api.jobListings.queries.getAll>;
	now: number;
	isAdmin: boolean;
}>) {
	const listings = usePreloadedQuery(preloadedListings);
	const pendingOrders = useQuery(api.jobListingOrders.admin.listPending, {});
	const orders = pendingOrders ?? [];
	const [search, setSearch] = useState("");

	const { unpublished, published, expired } = useMemo(
		() => splitIntoSections(listings, now, search),
		[listings, now, search],
	);
	const searchFold = buildSearchFolds(search);
	const activeGroups = [
		{ label: "Upubliserte", listings: unpublished },
		{ label: "Publiserte", listings: published },
	].filter((group) => group.listings.length > 0);

	const guideSteps = new Set<JobListingsGuideStep>();
	if (pendingOrders) {
		guideSteps.add("search").add("create");
		if (orders.length > 0) guideSteps.add("orders");
		if (unpublished.length > 0) guideSteps.add("publish");
		if (expired.length > 0) guideSteps.add("expired");
	}

	return (
		<GuideProvider available={guideSteps}>
			<div className="flex flex-col gap-4">
				<div className="flex flex-wrap items-center gap-2">
					<Heading>Stillingsannonser</Heading>
					<span className="flex-1" />
					<GuideReplay />
					<GuideHint step="search">
						<div className="w-full sm:w-96">
							<SearchField
								value={search}
								onChange={setSearch}
								placeholder="Tittel, bedrift eller type"
							/>
						</div>
					</GuideHint>
					{isAdmin && (
						<ActionButton asChild hint="Bestillingsskjema" variant="outline" size="icon">
							<Link href="/job-listings/order-form" aria-label="Bestillingsskjema">
								<ClipboardList aria-hidden />
							</Link>
						</ActionButton>
					)}
					<GuideHint step="create">
						<Button asChild>
							<Link href="/job-listings/new-listing">
								<Plus className="size-4" /> Opprett en ny stillingsannonse
							</Link>
						</Button>
					</GuideHint>
				</div>

				{orders.length > 0 ? (
					<GuideHint step="orders">
						<div>
							<PendingOrdersAlert orders={orders} />
						</div>
					</GuideHint>
				) : null}

				{activeGroups.length > 0 ? (
					<Box className="overflow-hidden">
						<ListingsTable
							groups={activeGroups}
							now={now}
							archived={false}
							guidedId={unpublished[0]?._id}
						/>
					</Box>
				) : null}

				{expired.length > 0 ? (
					<GuideHint step="expired">
						<div>
							<Fold
								key={searchFold.key}
								title={`Utløpte, ${expired.length}`}
								open={searchFold.open}
							>
								<ListingsTable groups={[{ listings: expired }]} now={now} archived />
							</Fold>
						</div>
					</GuideHint>
				) : null}
			</div>
		</GuideProvider>
	);
}
