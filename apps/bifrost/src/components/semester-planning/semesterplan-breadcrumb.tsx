import { type BreadcrumbStep, PageBreadcrumb } from "../common/page-breadcrumb";

/** Hjem › Semesterplan › each step of `trail`; the last step is the current page. */
export function SemesterplanBreadcrumb({ trail = [] }: Readonly<{ trail?: BreadcrumbStep[] }>) {
	return (
		<PageBreadcrumb
			className="mb-4"
			trail={[{ label: "Semesterplan", href: "/semesterplan" }, ...trail]}
		/>
	);
}
