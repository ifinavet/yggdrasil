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
import { topicPath } from "@/constants/resource-constants";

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
					...(resource.tag ? [{ label: resource.tag, href: topicPath(resource.tag) }] : []),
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
			<p className="mt-2 text-sm text-muted-foreground">
				{[
					resource.owner && `Ansvarlig: ${resource.owner}`,
					resource.reviewedAt
						? `Gjennomgått ${onDay(resource.reviewedAt)}`
						: `Sist endret ${onDay(resource.updatedAt)}`,
				]
					.filter(Boolean)
					.join(" · ")}
			</p>
			<Separator className="my-4" />
			<SafeHtml
				className="prose dark:prose-invert mx-auto mt-8 max-w-[80ch] px-4"
				html={resource.content}
			/>
		</>
	);
}
