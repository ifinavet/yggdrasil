import type { ReactNode } from "react";
import { PageBreadcrumb } from "../common/page-breadcrumb";
import { PRODUCT_ROUTES } from "./product-routes";

export function ProductsBreadcrumb({ current }: Readonly<{ current?: ReactNode }>) {
	return (
		<PageBreadcrumb
			className="mb-4"
			trail={[
				{ label: "Produkter", href: PRODUCT_ROUTES.list },
				...(current ? [{ label: current }] : []),
			]}
		/>
	);
}
