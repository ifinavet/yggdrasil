import { getAuthToken } from "@workspace/auth";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { preloadQuery } from "convex/nextjs";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import EditPageForm from "./edit-page-form";

export default async function EditResourcePage({
	params,
}: Readonly<{ params: Promise<{ slug: Id<"externalPages"> }> }>) {
	const { slug: id } = await params;

	const token = await getAuthToken();
	const preloadedPage = await preloadQuery(
		api.pages.queries.getExternalPageById,
		{ id },
		{ token },
	);

	return (
		<>
			<PageBreadcrumb trail={[{ label: "Sider", href: "/pages" }, { label: "Redigerer side" }]} />

			<EditPageForm preloadedPage={preloadedPage} />
		</>
	);
}
