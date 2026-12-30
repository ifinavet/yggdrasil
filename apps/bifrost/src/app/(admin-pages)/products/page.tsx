import { Button } from "@workspace/ui/components/button";
import { ChartColumn, Plus, Tags } from "lucide-react";
import Link from "next/link";
import { PRODUCT_ROUTES } from "@/components/products/product-routes";
import { ProductsBreadcrumb } from "@/components/products/products-breadcrumb";
import { ProductsTable } from "@/components/products/products-table";

export default function Products() {
	return (
		<>
			<ProductsBreadcrumb />
			<div className="mb-4 flex flex-wrap justify-end gap-2">
				<Button asChild variant="outline">
					<Link href={PRODUCT_ROUTES.tag}>
						<Tags className="size-4" /> Merk arrangementer
					</Link>
				</Button>
				<Button asChild variant="outline">
					<Link href="/insight?tab=inntekter">
						<ChartColumn className="size-4" /> Inntekter i Innsikt
					</Link>
				</Button>
				<Button asChild>
					<Link href={PRODUCT_ROUTES.new}>
						<Plus className="size-4" /> Legg til et nytt produkt
					</Link>
				</Button>
			</div>
			<ProductsTable />
		</>
	);
}
