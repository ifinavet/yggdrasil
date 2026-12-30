import type { ReactNode } from "react";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";

export default function NewEventLayout({ children }: Readonly<{ children: ReactNode }>) {
	return (
		<>
			<PageBreadcrumb
				trail={[{ label: "Arrangementer", href: "/events" }, { label: "Opprett et arrangement" }]}
			/>
			{children}
		</>
	);
}
