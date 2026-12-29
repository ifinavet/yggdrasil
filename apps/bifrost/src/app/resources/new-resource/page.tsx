import { hasEditRights } from "@workspace/auth";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import NewResourceForm from "./new-resource-form";

type Props = Readonly<{ searchParams: Promise<{ tema?: string | string[] }> }>;

export default function NewResourcePage({ searchParams }: Props) {
	return (
		<Suspense fallback={null}>
			<NewResource searchParams={searchParams} />
		</Suspense>
	);
}

async function NewResource({ searchParams }: Props) {
	if (!(await hasEditRights())) redirect("/");
	const { tema } = await searchParams;

	return (
		<>
			<PageBreadcrumb
				trail={[{ label: "Ressurser", href: "/resources" }, { label: "Ny ressurs" }]}
			/>

			<NewResourceForm folder={typeof tema === "string" ? tema : undefined} />
		</>
	);
}
