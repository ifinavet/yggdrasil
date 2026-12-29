import { getAuthToken, hasEditRights } from "@workspace/auth";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { Button } from "@workspace/ui/components/button";
import { SafeHtml } from "@workspace/ui/components/safe-html";
import { Separator } from "@workspace/ui/components/separator";
import { Title } from "@workspace/ui/components/title";
import { fetchQuery } from "convex/nextjs";
import Link from "next/link";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import { FavoriteButton } from "@/components/resources/favorite-button";
import { getTopicPath } from "@/constants/resource-constants";

const onDay = (timestamp: number) => formatOsloDate(timestamp, DATE_PATTERNS.longDate);

export default async function ResourcePage({
	params,
}: Readonly<{
	params: Promise<{ slug: Id<"resources"> }>;
}>) {
	const { slug: id } = await params;
	const token = await getAuthToken();
	const resource = await fetchQuery(api.pages.queries.getResourceById, { id }, { token });

	const hasEditRight = await hasEditRights();

	return (
		<>
			<PageBreadcrumb
				trail={[
					{ label: "Ressurser", href: "/resources" },
					...(resource.tag ? [{ label: resource.tag, href: getTopicPath(resource.tag) }] : []),
					{ label: resource.title },
				]}
			/>

			<div className="flex flex-col-reverse gap-4 md:flex-row">
				<Title underline={false} className="mb-0 flex-1 text-foreground">
					{resource.title}
				</Title>
				<div className="flex items-center gap-2 self-end md:self-auto">
					<FavoriteButton target={resource._id} name={resource.title} />
					{hasEditRight && (
						<Button variant="outline" asChild className="w-fit">
							<Link href={`/resources/${resource._id}/edit`}>Rediger</Link>
						</Button>
					)}
				</div>
			</div>
			<div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
				{resource.owner && <span>Ansvarlig: {resource.owner}</span>}
				<span>
					{resource.reviewedAt
						? `Gjennomgått ${onDay(resource.reviewedAt)}`
						: `Sist endret ${onDay(resource.updatedAt)}`}
				</span>
			</div>
			<Separator className="my-4" />
			<SafeHtml
				className="prose dark:prose-invert mx-auto mt-8 max-w-[80ch] px-4"
				html={resource.content}
			/>
		</>
	);
}
