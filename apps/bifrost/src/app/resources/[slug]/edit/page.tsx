import { hasEditRights } from "@workspace/auth";
import type { Id } from "@workspace/backend/convex/dataModel";
import { redirect } from "next/navigation";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import EditResourceForm from "./edit-resource-form";

export default async function EditResourcePage({
	params,
}: Readonly<{
	params: Promise<{ slug: Id<"resources"> }>;
}>) {
	const { slug: id } = await params;

	if (!(await hasEditRights())) redirect("/");

	return (
		<>
			<PageBreadcrumb
				trail={[{ label: "Ressurser", href: "/resources" }, { label: "Redigerer ressurs" }]}
			/>

			<EditResourceForm id={id} />
		</>
	);
}
