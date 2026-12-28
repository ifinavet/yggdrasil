import type { Id } from "@workspace/backend/convex/dataModel";
import type { JobListingFormValues } from "@/constants/schemas/job-listing-form-schema";

export function toJobListingMutationArgs(values: JobListingFormValues, published: boolean) {
	return {
		title: values.title,
		teaser: values.teaser,
		description: values.description,
		deadline: values.deadline.getTime(),
		type: values.type,
		company: values.company.id as Id<"companies">,
		contacts: values.contacts.map(({ id, name, email, phone }) => ({
			contactId: id,
			name,
			email,
			phone,
		})),
		applicationUrl: values.applicationUrl,
		published,
	};
}
