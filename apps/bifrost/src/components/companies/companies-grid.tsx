"use client";

import { api } from "@workspace/backend/convex/api";
import { formatOrgNumber } from "@workspace/shared/semester/org-number";
import { buildPlaceholderKeys } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import {
	Card,
	CardAction,
	CardContent,
	CardFooter,
	CardHeader,
	CardTitle,
} from "@workspace/ui/components/card";
import { CompanyLogo } from "@workspace/ui/components/company-logo";
import { CardSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { SafeHtml } from "@workspace/ui/components/safe-html";
import { SearchField } from "@workspace/ui/components/search-field";
import { usePaginatedQuery, useQuery } from "convex/react";
import { Pencil } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { matchesSearchText } from "@/lib/search";

const GRID = "grid max-w-7xl grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3";

export default function CompaniesGrid() {
	const [search, setSearch] = useState("");
	const {
		results: companies,
		isLoading,
		status,
		loadMore,
	} = usePaginatedQuery(
		api.companies.queries.getAllPaged,
		{},
		{
			initialNumItems: 25,
		},
	);
	const searchedCompanies = useQuery(
		api.companies.queries.getAllWithLogoUrl,
		search.trim() ? {} : "skip",
	);
	const companyRows = search.trim() ? (searchedCompanies ?? []) : companies;
	const isLoadingCompanies = search.trim() ? !searchedCompanies : status === "LoadingFirstPage";
	const visibleCompanies = useMemo(
		() =>
			companyRows.filter((company) =>
				matchesSearchText([company.name, String(company.orgNumber)], search),
			),
		[companyRows, search],
	);

	return (
		<div className="space-y-6">
			<SearchField
				value={search}
				onChange={setSearch}
				placeholder="Bedrift eller org. nr."
				className="sm:w-96"
			/>
			{isLoadingCompanies ? (
				<LoadingRegion label="Laster bedrifter" className={GRID}>
					{buildPlaceholderKeys("company", 6).map((key) => (
						<CardSkeleton key={key} lines={4} />
					))}
				</LoadingRegion>
			) : (
				<div className={GRID}>
					{visibleCompanies.map((company) => (
						<Link key={company._id} href={`/companies/${company._id}`}>
							<Card>
								<CardHeader>
									<CardTitle className="flex items-center gap-3">
										<CompanyLogo name={company.name} url={company.logoUrl} size="lg" />
										{company.name}
									</CardTitle>
									<CardAction>
										<Button variant="outline" size="icon">
											<Pencil />
										</Button>
									</CardAction>
								</CardHeader>
								<CardContent className="line-clamp-3 h-24">
									{company.description && (
										<SafeHtml
											html={company.description}
											className="prose dark:prose-invert overflow-clip"
										/>
									)}
								</CardContent>
								<CardFooter>
									<p>Org. nr: {formatOrgNumber(String(company.orgNumber))}</p>
								</CardFooter>
							</Card>
						</Link>
					))}
				</div>
			)}

			{search.trim() && searchedCompanies && visibleCompanies.length === 0 ? (
				<p className="text-muted-foreground">Ingen bedrifter samsvarer med søket.</p>
			) : null}
			{!search.trim() && (status === "CanLoadMore" || status === "LoadingMore") ? (
				<Button onClick={() => loadMore(25)} disabled={isLoading}>
					{isLoading ? "Laster..." : "Last inn flere bedrifter"}
				</Button>
			) : null}
		</div>
	);
}
