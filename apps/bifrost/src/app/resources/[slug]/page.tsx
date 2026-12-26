import { getAuthToken, hasEditRights } from "@workspace/auth";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { Button } from "@workspace/ui/components/button";
import { SafeHtml } from "@workspace/ui/components/safe-html";
import { Separator } from "@workspace/ui/components/separator";
import { fetchQuery } from "convex/nextjs";
import Link from "next/link";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";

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
				trail={[{ label: "Ressurser", href: "/resources" }, { label: resource.title }]}
			/>

			<div className="flex flex-col-reverse gap-4 md:flex-row">
				<h1 className="flex-1 scroll-m-20 text-balance text-center font-extrabold text-4xl tracking-tight">
					{resource.title}
				</h1>
				{hasEditRight && (
					<Button variant="outline" asChild className="w-fit self-end md:self-auto">
						<Link href={`/resources/${resource._id}/edit`}>Rediger</Link>
					</Button>
				)}
			</div>
			<Separator className="my-4" />
			<SafeHtml
				className="prose dark:prose-invert mx-auto mt-8 max-w-[80ch] px-4"
				html={resource.content}
			/>
		</>
	);
}
