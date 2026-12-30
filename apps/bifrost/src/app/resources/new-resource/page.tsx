import { hasEditRights } from "@workspace/auth";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import { ResourceFormSkeleton } from "@/components/resources/resource-form-skeleton";
import NewResourceForm from "./new-resource-form";

type Props = Readonly<{ searchParams: Promise<{ mappe?: string | string[] }> }>;

export default function NewResourcePage({ searchParams }: Props) {
	return (
		<>
			<PageBreadcrumb
				trail={[{ label: "Ressurser", href: "/resources" }, { label: "Ny ressurs" }]}
			/>
			<Suspense fallback={<ResourceFormSkeleton />}>
				<NewResource searchParams={searchParams} />
			</Suspense>
		</>
	);
}

async function NewResource({ searchParams }: Props) {
	if (!(await hasEditRights())) redirect("/");
	const { mappe } = await searchParams;

	return <NewResourceForm folder={typeof mappe === "string" ? mappe : undefined} />;
}
