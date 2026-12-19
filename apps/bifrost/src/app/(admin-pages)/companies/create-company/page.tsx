import {
	Breadcrumb,
	BreadcrumbItem,
	BreadcrumbList,
	BreadcrumbSeparator,
} from "@workspace/ui/components//breadcrumb";
import Link from "next/link";
import { parseCompanyDraft } from "@/components/companies/company-draft";
import CreateCompanyForm from "./create-company-form";

export default async function CreateCompany({
	searchParams,
}: Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>) {
	const draft = parseCompanyDraft(await searchParams);

	return (
		<>
			<Breadcrumb>
				<BreadcrumbList>
					<BreadcrumbItem>
						<Link href="/">Hjem</Link>
					</BreadcrumbItem>
					<BreadcrumbSeparator />
					<BreadcrumbItem>
						<Link href="/companies">Bedrifter</Link>
					</BreadcrumbItem>
					<BreadcrumbSeparator />
					<BreadcrumbItem>Legg til en ny bedrift</BreadcrumbItem>
				</BreadcrumbList>
			</Breadcrumb>
			<CreateCompanyForm draft={draft} />
		</>
	);
}
