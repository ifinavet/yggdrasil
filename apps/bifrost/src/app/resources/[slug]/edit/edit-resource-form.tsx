"use client";

import { useConvexAuth } from "@workspace/auth/convex";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { formatOsloToday } from "@workspace/shared/time";
import { useMutation, useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { usePostHog } from "posthog-js/react";
import { toast } from "sonner";
import ResourceForm from "@/components/resources/resource-form";
import { ResourceFormSkeleton } from "@/components/resources/resource-form-skeleton";
import type { ResourceFormValues } from "@/constants/schemas/resource-form-schema";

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
		await updateResource({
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
		})
			.then(() => {
				toast.success("Ressurs oppdatert!", {
					description: `Ressurs oppdatert, ${formatOsloToday()}`,
				});

				posthog.capture("bifrost-resource_updated", {
					resource_id: id,
					resource_published: published,
				});

				router.push(`/resources/${id}`);
			})
			.catch((error) => {
				console.error("Noe gikk galt!", error);

				toast.error("Noe gikk galt!", {
					description: error.message,
				});

				posthog.captureException("bifrost-resource_update_error", {
					site: "bifrost",
					error,
				});
			});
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
