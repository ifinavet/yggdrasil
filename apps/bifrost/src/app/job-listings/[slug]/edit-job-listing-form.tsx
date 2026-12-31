"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import {
	DATE_PATTERNS,
	formatOsloDate,
	getLatestListingDeadline,
	getListingPublishTime,
} from "@workspace/shared/time";
import { useUndoableDelete } from "@workspace/ui/hooks/use-undoable-delete";
import { useMutation, useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { usePostHog } from "posthog-js/react";
import { toast } from "sonner";
import { ArchivedListingDetails } from "@/components/job-listings/archived-listing-details";
import JobListingFormSkeleton from "@/components/job-listings/job-listing-form-skeleton";
import JobListingForm from "@/components/job-listings/job-listings-form/job-listing-form";
import { toJobListingMutationArgs } from "@/components/job-listings/job-listings-form/to-job-listing-mutation-args";
import type { JobListingFormValues } from "@/constants/schemas/job-listing-form-schema";

export default function EditJobListingForm({
	listingId,
}: Readonly<{ listingId: Id<"jobListings"> }>) {
	const jobListing = useQuery(api.jobListings.queries.getById, { id: listingId });
	const company = useQuery(
		api.companies.queries.getById,
		jobListing ? { id: jobListing.company } : "skip",
	);

	const postHog = usePostHog();

	const router = useRouter();

	const updateJobListing = useMutation(api.jobListings.mutations.update);
	const handleUpdate = (values: JobListingFormValues, published: boolean) =>
		updateJobListing({ id: listingId, ...toJobListingMutationArgs(values, published) })
			.then(() => {
				toast.success("Stillingsannonse oppdatert!", {
					description: `Annonse oppdatert ${formatOsloDate(Date.now(), DATE_PATTERNS.fullDateTime)}`,
				});
				router.push("/job-listings");
			})
			.catch((error) => {
				toast.error("Det har skjedd en feil!");

				postHog.captureException(error, { site: "bifrost" });
			});

	const deleteJobListing = useMutation(api.jobListings.mutations.remove);
	const undoableDelete = useUndoableDelete();
	const handleDelete = (id: Id<"jobListings">, title: string) =>
		undoableDelete(`Stillingsannonsen «${title}» er slettet`, () => deleteJobListing({ id }))
			.then(() => {
				router.push("/job-listings");
			})
			.catch((error) => {
				toast.error("Det har skjedd en feil!");

				postHog.captureException(error, { site: "bifrost" });
			});

	if (!jobListing || !company) {
		return <JobListingFormSkeleton hasDeleteButton />;
	}

	if (jobListing.importKey !== undefined)
		return <ArchivedListingDetails listing={jobListing} companyName={company.name} />;

	const defaultValues: JobListingFormValues = {
		title: jobListing.title,
		teaser: jobListing.teaser,
		description: jobListing.description,
		deadline: new Date(jobListing.deadline),
		type: jobListing.type,
		company: {
			id: jobListing.company,
			name: company.name,
		},
		contacts: jobListing.contacts.map((contact) => ({
			id: contact.id,
			name: contact.name,
			email: contact.email ?? undefined,
			phone: contact.phone ?? undefined,
		})),
		applicationUrl: jobListing.applicationUrl,
	};

	const publishedAt = getListingPublishTime(jobListing) ?? Date.now();
	const latestDeadline = new Date(getLatestListingDeadline(publishedAt));

	const handlePrimaryFormSubmit = (values: JobListingFormValues) => handleUpdate(values, true);

	const handleSecondaryFormSubmit = (values: JobListingFormValues) => handleUpdate(values, false);

	const handleTertiaryFormSubmit = () => handleDelete(jobListing._id, jobListing.title);

	return (
		<JobListingForm
			defaultValues={defaultValues}
			latestDeadline={latestDeadline}
			onPrimarySubmitAction={handlePrimaryFormSubmit}
			onSecondarySubmitAction={handleSecondaryFormSubmit}
			onTertiarySubmitAction={handleTertiaryFormSubmit}
		/>
	);
}
