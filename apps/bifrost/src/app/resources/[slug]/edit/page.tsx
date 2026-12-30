import { hasEditRights } from "@workspace/auth";
import type { Id } from "@workspace/backend/convex/dataModel";
import { redirect } from "next/navigation";
import EditResourceForm from "./edit-resource-form";

export default async function EditResourcePage({
	params,
}: Readonly<{
	params: Promise<{ slug: Id<"resources"> }>;
}>) {
	const { slug: id } = await params;

	if (!(await hasEditRights())) redirect("/");

	return <EditResourceForm id={id} />;
}
