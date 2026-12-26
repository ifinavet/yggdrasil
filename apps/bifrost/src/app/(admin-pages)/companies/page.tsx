import { Button } from "@workspace/ui/components/button";
import { Plus } from "lucide-react";
import Link from "next/link";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import CompaniesGrid from "@/components/companies/companies-grid";
import { DeletedCompanies } from "@/components/companies/deleted-companies";

export default function Companies() {
	return (
		<div>
			<PageBreadcrumb trail={[{ label: "Bedrifter" }]} />

			<div className="mb-4 flex flex-wrap justify-end gap-2">
				<DeletedCompanies />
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
