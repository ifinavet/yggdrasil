import type { ReactNode } from "react";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";

export default function EditJobListingLayout({ children }: Readonly<{ children: ReactNode }>) {
	return (
		<>
			<PageBreadcrumb
				trail={[
					{ label: "Stillingsannonser", href: "/job-listings" },
					{ label: "Rediger stillingsannonse" },
				]}
			/>
			{children}
		</>
	);
}
