import type { ReactNode } from "react";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";

export default function EditResourceLayout({ children }: Readonly<{ children: ReactNode }>) {
	return (
		<>
			<PageBreadcrumb
				trail={[{ label: "Ressurser", href: "/resources" }, { label: "Redigerer ressurs" }]}
			/>
			{children}
		</>
	);
}
