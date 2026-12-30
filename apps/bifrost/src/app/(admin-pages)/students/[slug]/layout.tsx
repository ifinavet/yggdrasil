import { Heading } from "@workspace/ui/components/title";
import type { ReactNode } from "react";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";

export default function StudentLayout({ children }: Readonly<{ children: ReactNode }>) {
	return (
		<>
			<PageBreadcrumb
				trail={[{ label: "Studenter", href: "/students" }, { label: "Administer student" }]}
			/>
			<Heading as="h3">Administer student</Heading>
			{children}
		</>
	);
}
