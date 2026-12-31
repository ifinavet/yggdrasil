"use client";

import { useConvexAuth } from "@workspace/auth/convex";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import type { ResourceFormValues } from "@workspace/shared/resources";
import { useMutation, useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { usePostHog } from "posthog-js/react";
import ResourceForm from "@/components/resources/resource-form";
import { ResourceFormSkeleton } from "@/components/resources/resource-form-skeleton";
import { notifySave } from "@/lib/save-feedback";

export default function EditResourceForm({ id }: Readonly<{ id: Id<"resources"> }>) {
	const router = useRouter();

	const posthog = usePostHog();

	const { isAuthenticated } = useConvexAuth();
	const resource = useQuery(api.pages.queries.getResourceById, isAuthenticated ? { id } : "skip");
	const updateResource = useMutation(api.pages.mutations.updateResource);

	if (!resource) {
		return <ResourceFormSkeleton />;
	}

	const defaultValues: ResourceFormValues = {
		title: resource.title,
		content: resource.content,
		excerpt: resource.excerpt,
		tag: resource.tag ?? "",
		owner: resource.owner ?? "",
		reviewed: false,
		favorite: resource.favorite ?? false,
		icon: resource.icon ?? "",
	};
	const handleUpdateResource = async (values: ResourceFormValues, published: boolean) => {
		await notifySave(
			updateResource({
				id,
				title: values.title,
				excerpt: values.excerpt,
				content: values.content,
				tag: values.tag,
				owner: values.owner || undefined,
				reviewed: values.reviewed,
				favorite: values.favorite,
				icon: values.icon,
				published,
			}),
			{
				title: "Ressurs oppdatert!",
				description: "Ressurs oppdatert",
				onSuccess: () => {
					posthog.capture("bifrost-resource_updated", {
						resource_id: id,
						resource_published: published,
					});

					router.push(`/resources/${id}`);
				},
				onError: (error) => {
					posthog.captureException(error, {
						site: "bifrost",
						error_name: "bifrost-resource_update_error",
					});
				},
			},
		);
	};

	const onSubmitAndPublish = (values: ResourceFormValues) => handleUpdateResource(values, true);

	const onSubmitAndSave = (values: ResourceFormValues) =>
		handleUpdateResource(values, resource.published);

	const onSubmitAndUnpublish = () => handleUpdateResource(defaultValues, false);

	return (
		<ResourceForm
			defaultValues={defaultValues}
			onPrimarySubmitAction={onSubmitAndPublish}
			onSecondarySubmitAction={onSubmitAndSave}
			onTertiarySubmitAction={onSubmitAndUnpublish}
		/>
	);
}
