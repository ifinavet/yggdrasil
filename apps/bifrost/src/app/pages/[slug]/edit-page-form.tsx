"use client";

import { api } from "@workspace/backend/convex/api";
import { type Preloaded, useMutation, usePreloadedQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { usePostHog } from "posthog-js/react";
import PageForm from "@/components/pages/page-form";
import type { PageFormValues } from "@/constants/schemas/page-form-schema";
import { notifySave } from "@/lib/save-feedback";

export default function EditPageForm({
	preloadedPage,
}: Readonly<{
	preloadedPage: Preloaded<typeof api.pages.queries.getExternalPageById>;
}>) {
	const router = useRouter();

	const posthog = usePostHog();

	const page = usePreloadedQuery(preloadedPage);

	const defaultValues: PageFormValues = {
		title: page.title,
		content: page.content,
	};

	const updatePage = useMutation(api.pages.mutations.updateExternalPage);
	const handleUpdatePage = (values: PageFormValues, published: boolean) => {
		return notifySave(
			updatePage({
				id: page._id,
				title: values.title,
				content: values.content,
				published: published,
			}),
			{
				title: "Siden ble oppdatert!",
				description: "Side oppdatert",
				onSuccess: () => {
					posthog.capture("bifrost-page_updated", {
						page_id: page._id,
						page_published: published,
					});

					router.push("/pages");
				},
				onError: (error) => {
					posthog.captureException(error, {
						site: "bifrost",
						error_name: "bifrost-page_update_error",
					});
				},
			},
		);
	};

	const onSubmitAndPublish = (values: PageFormValues) => handleUpdatePage(values, true);

	const onSubmitAndSave = (values: PageFormValues) => handleUpdatePage(values, page.published);

	const onSubmitAndUnpublish = () => handleUpdatePage(defaultValues, false);

	return (
		<PageForm
			defaultValues={defaultValues}
			onPrimarySubmitAction={onSubmitAndPublish}
			onSecondarySubmitAction={onSubmitAndSave}
			onTertiarySubmitAction={onSubmitAndUnpublish}
		/>
	);
}
