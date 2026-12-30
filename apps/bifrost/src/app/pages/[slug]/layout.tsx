import type { ReactNode } from "react";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";

export default function EditPageLayout({ children }: Readonly<{ children: ReactNode }>) {
	return (
		<>
			<PageBreadcrumb trail={[{ label: "Sider", href: "/pages" }, { label: "Redigerer side" }]} />
			{children}
		</>
	);
}
