import { type BreadcrumbStep, PageBreadcrumb } from "../common/page-breadcrumb";

export function SemesterplanBreadcrumb({ trail = [] }: Readonly<{ trail?: BreadcrumbStep[] }>) {
	return (
		<PageBreadcrumb
			className="mb-4"
			trail={[{ label: "Semesterplan", href: "/semesterplan" }, ...trail]}
		/>
	);
}
