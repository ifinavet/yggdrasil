import type { Id } from "@workspace/backend/convex/dataModel";
import { Suspense } from "react";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import { CompanyFormSkeleton } from "@/components/companies/companies-form/company-form-skeleton";
import EditCompanyForm from "./edit-company-form";

type Props = Readonly<{
	params: Promise<{ slug: Id<"companies"> }>;
}>;

export default function EditCompanyPage(props: Props) {
	return (
		<>
			<PageBreadcrumb
				trail={[{ label: "Bedrifter", href: "/companies" }, { label: "Administrer bedrift" }]}
			/>
			<Suspense fallback={<CompanyFormSkeleton />}>
				<EditCompany {...props} />
			</Suspense>
		</>
	);
}

async function EditCompany({ params }: Props) {
	const { slug: id } = await params;

	return <EditCompanyForm company_id={id} />;
}
