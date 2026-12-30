import { parseCompanyDraft } from "@/components/companies/company-draft";
import CreateCompanyForm from "./create-company-form";

export default async function CreateCompany({
	searchParams,
}: Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>) {
	const draft = parseCompanyDraft(await searchParams);

	return <CreateCompanyForm draft={draft} />;
}
