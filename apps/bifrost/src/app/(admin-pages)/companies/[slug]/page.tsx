import type { Id } from "@workspace/backend/convex/dataModel";
import { Suspense } from "react";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import EditCompanyForm from "./edit-company-form";

type Props = Readonly<{
	params: Promise<{ slug: Id<"companies"> }>;
}>;

export default function EditCompanyPage(props: Props) {
	return (
		<Suspense fallback={null}>
			<EditCompany {...props} />
		</Suspense>
	);
}

async function EditCompany({ params }: Props) {
	const { slug: id } = await params;

	return (
		<>
			<PageBreadcrumb
				trail={[{ label: "Bedrifter", href: "/companies" }, { label: "Administrer bedrift" }]}
			/>
			<EditCompanyForm company_id={id} />
		</>
	);
}
