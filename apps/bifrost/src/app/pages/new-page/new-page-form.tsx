"use client";

import { api } from "@workspace/backend/convex/api";
import { formatOsloToday } from "@workspace/shared/time";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { useMutation } from "convex/react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import PageForm from "@/components/pages/page-form";
import type { PageFormValues } from "@/constants/schemas/page-form-schema";

export default function NewPageForm() {
	const router = useRouter();

	const defaultValues: PageFormValues = {
		title: "",
		content: "",
	};

	const createPage = useMutation(api.pages.mutations.createExternalPage);
	const handleCreatePage = (values: PageFormValues, published: boolean) => {
		return createPage({ title: values.title, content: values.content, published })
			.then(() => {
				toast.success("Siden har blitt opprettet!", {
					description: `Side opprettet, ${formatOsloToday()}`,
				});
				router.push("/pages");
			})
			.catch((error) => {
				console.error(error);
				console.error("Noe gikk galt!");
				toast.error("Noe gikk galt!", {
					description: getConvexErrorMessage(error),
				});
			});
	};
	const onSubmitAndPublish = (values: PageFormValues) => {
		return handleCreatePage(values, true);
	};

	const onSubmitAndSave = (values: PageFormValues) => {
		return handleCreatePage(values, false);
	};

	return (
		<PageForm
			defaultValues={defaultValues}
			onPrimarySubmitAction={onSubmitAndPublish}
			onSecondarySubmitAction={onSubmitAndSave}
		/>
	);
}
