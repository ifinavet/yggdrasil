"use client";

import { api } from "@workspace/backend/convex/api";
import type { ResourceFormValues } from "@workspace/shared/resources";
import { useMutation } from "convex/react";
import { useRouter } from "next/navigation";
import ResourceForm from "@/components/resources/resource-form";
import { notifySave } from "@/lib/save-feedback";

export default function NewResourceForm({ folder = "" }: Readonly<{ folder?: string }>) {
	const router = useRouter();

	const defaultValues: ResourceFormValues = {
		title: "",
		content: "",
		excerpt: "",
		tag: folder,
		owner: "",
		reviewed: false,
		favorite: false,
		icon: "",
	};

	const createResource = useMutation(api.pages.mutations.createResource);
	const handleCreateResource = (values: ResourceFormValues, published: boolean) => {
		return notifySave(
			createResource({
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
				title: "Ressurs opprettet!",
				description: "Ressurs opprettet",
				onSuccess: () => router.push("/resources"),
			},
		);
	};

	const onSubmitAndPublish = (values: ResourceFormValues) => handleCreateResource(values, true);
	const onSubmitAndSave = (values: ResourceFormValues) => handleCreateResource(values, false);

	return (
		<ResourceForm
			defaultValues={defaultValues}
			onPrimarySubmitAction={onSubmitAndPublish}
			onSecondarySubmitAction={onSubmitAndSave}
		/>
	);
}
