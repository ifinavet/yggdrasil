import { api } from "@workspace/backend/convex/api";
import ResponsiveCenterContainer from "@workspace/ui/components/responsive-center-container";
import { SafeHtml } from "@workspace/ui/components/safe-html";
import { Title } from "@workspace/ui/components/title";
import { fetchQuery } from "convex/nextjs";
import type { Metadata } from "next";
import { cacheLife } from "next/cache";
import { rethrowAsNotFound } from "@/lib/not-found-on-convex-error";
import { buildInfoPagePath } from "@/lib/sitemap";

type Props = Readonly<{
	params: Promise<{ slug: string }>;
}>;

function loadInfoPage(identifier: string) {
	return fetchQuery(api.pages.queries.getByIdentifier, { identifier }).catch(rethrowAsNotFound);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	"use cache";
	cacheLife("max");

	const { slug: identifier } = await params;
	const page = await loadInfoPage(identifier);

	return {
		title: page.title,
		alternates: { canonical: buildInfoPagePath(identifier) },
	};
}

export default async function Page({ params }: Props) {
	"use cache";
	cacheLife("max");

	const { slug: identifier } = await params;

	const page = await loadInfoPage(identifier);

	return (
		<ResponsiveCenterContainer>
			<Title>{page.title}</Title>

			<div className="mx-auto rounded-xl bg-muted px-10 py-8 md:px-12">
				<SafeHtml html={page.content} className="prose dark:prose-invert max-w-[80ch]" />
			</div>
		</ResponsiveCenterContainer>
	);
}
