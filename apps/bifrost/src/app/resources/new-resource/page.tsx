import { hasEditRights } from "@workspace/auth";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import NewResourceForm from "./new-resource-form";

export default function NewResourcePage() {
	return (
		<Suspense fallback={null}>
			<NewResource />
		</Suspense>
	);
}

async function NewResource() {
	if (!(await hasEditRights())) redirect("/");

	return (
		<>
			<PageBreadcrumb
				trail={[{ label: "Ressurser", href: "/resources" }, { label: "Ny ressurs" }]}
			/>

			<NewResourceForm />
		</>
	);
}
