import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import NewPageForm from "./new-page-form";

export default function NewResourcePage() {
	return (
		<>
			<PageBreadcrumb trail={[{ label: "Sider", href: "/pages" }, { label: "Ny side" }]} />

			<NewPageForm />
		</>
	);
}
