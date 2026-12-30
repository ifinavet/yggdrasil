"use client";

import { api } from "@workspace/backend/convex/api";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { buildPlaceholderKeys } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@workspace/ui/components/card";
import { CardSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { useQuery } from "convex/react";
import { Plus } from "lucide-react";
import Link from "next/link";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";

export default function PagesPage() {
	const pages = useQuery(api.pages.queries.getAll);

	return (
		<>
			<PageBreadcrumb trail={[{ label: "Ifinavet.no sider" }]} />

			<div className="flex justify-end">
				<Button asChild>
					<Link href="/pages/new-page">
						<Plus className="size-4" /> Opprett en ny side
					</Link>
				</Button>
			</div>

			{pages === undefined ? (
				<LoadingRegion label="Laster sider" className="flex flex-wrap gap-4">
					{buildPlaceholderKeys("page", 4).map((key) => (
						<CardSkeleton key={key} className="w-80 max-w-full" />
					))}
				</LoadingRegion>
			) : (
				<div className="flex flex-wrap gap-4">
					{pages.map((page) => (
						<Link href={`/pages/${page._id}`} className="flex flex-col gap-6" key={page._id}>
							<Card>
								<CardHeader>
									<CardTitle>{page.title}</CardTitle>
									<CardDescription>
										{page.published ? "Publisert" : "Ikke publisert"}
									</CardDescription>
								</CardHeader>
								<CardContent>
									<p>
										Sist oppdatert: {formatOsloDate(page.updatedAt, DATE_PATTERNS.fullDateTime)}
									</p>
								</CardContent>
							</Card>
						</Link>
					))}
				</div>
			)}
		</>
	);
}
