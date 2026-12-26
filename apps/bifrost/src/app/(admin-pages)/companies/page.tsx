import { Button } from "@workspace/ui/components/button";
import { Plus } from "lucide-react";
import Link from "next/link";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import CompaniesGrid from "@/components/companies/companies-grid";

export default function Companies() {
	return (
		<div>
			<PageBreadcrumb trail={[{ label: "Bedrifter" }]} />

			<div className="mb-4 flex justify-end">
				<Button asChild>
					<Link href="/companies/create-company">
						<Plus className="size-4" /> Legg til en ny bedrift
					</Link>
				</Button>
			</div>

			<CompaniesGrid />
		</div>
	);
}
