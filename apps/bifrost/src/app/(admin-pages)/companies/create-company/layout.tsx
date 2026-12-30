import type { ReactNode } from "react";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";

export default function CreateCompanyLayout({ children }: Readonly<{ children: ReactNode }>) {
	return (
		<>
			<PageBreadcrumb
				trail={[{ label: "Bedrifter", href: "/companies" }, { label: "Legg til en ny bedrift" }]}
			/>
			{children}
		</>
	);
}
