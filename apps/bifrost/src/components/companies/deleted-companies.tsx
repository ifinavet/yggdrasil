"use client";

import { api } from "@workspace/backend/convex/api";
import { formatOrgNumber } from "@workspace/shared/semester/org-number";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@workspace/ui/components/dialog";
import { EmptyState } from "@workspace/ui/components/empty-state";
import { FieldError } from "@workspace/ui/components/field";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useMutation, usePaginatedQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";

type DeletedCompany = FunctionReturnType<
	typeof api.deletions.queries.deletedCompanies
>["page"][number];

const PAGE_SIZE = 20;
const DELETED_AT_PATTERN = `${DATE_PATTERNS.shortDateWithYear}, ${DATE_PATTERNS.time}`;

export function DeletedCompanies() {
	return (
		<Dialog>
			<DialogTrigger asChild>
				<Button variant="outline">
					<Trash2 aria-hidden /> Slettede bedrifter
				</Button>
			</DialogTrigger>
			<DialogContent
				closeLabel="Lukk"
				className="max-h-[85dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-xl"
			>
				<DialogHeader>
					<DialogTitle>Slettede bedrifter</DialogTitle>
					<DialogDescription>
						En gjenopprettet bedrift får tilbake stillingsannonsene og arrangementene sine.
					</DialogDescription>
				</DialogHeader>
				<DeletedCompaniesList />
			</DialogContent>
		</Dialog>
	);
}

function DeletedCompaniesList() {
	const { results, status, loadMore } = usePaginatedQuery(
		api.deletions.queries.deletedCompanies,
		{},
		{ initialNumItems: PAGE_SIZE },
	);

	if (status === "LoadingFirstPage") {
		return (
			<div className="grid gap-3">
				<output className="sr-only">Laster slettede bedrifter</output>
				<Skeleton className="h-16" />
				<Skeleton className="h-16" />
				<Skeleton className="h-16" />
			</div>
		);
	}

	if (status === "Exhausted" && results.length === 0) {
		return <EmptyState>Ingen slettede bedrifter.</EmptyState>;
	}

	return (
		<>
			<Box as="ul" tone="plain" divided>
				{results.map((company) => (
					<DeletedCompanyRow key={company.deletionId} company={company} />
				))}
			</Box>
			{status === "Exhausted" ? null : (
				<Button
					variant="outline"
					disabled={status === "LoadingMore"}
					onClick={() => loadMore(PAGE_SIZE)}
				>
					Vis flere
				</Button>
			)}
		</>
	);
}

function DeletedCompanyRow({ company }: Readonly<{ company: DeletedCompany }>) {
	const restore = useMutation(api.deletions.mutations.restoreExpiredDeletion);
	const { pending, error, run } = useAsyncAction();

	return (
		<li className="grid gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
			<div className="min-w-0 text-sm text-muted-foreground">
				<h3 className="text-base font-medium wrap-anywhere text-foreground">{company.name}</h3>
				<p>Org. nr: {formatOrgNumber(String(company.orgNumber))}</p>
				<p>
					Slettet {formatOsloDate(company.deletedAt, DELETED_AT_PATTERN)} av {company.deletedBy}
				</p>
			</div>
			<Button
				variant="outline"
				size="sm"
				aria-disabled={pending}
				className="justify-self-start aria-disabled:opacity-50"
				aria-label={`Gjenopprett ${company.name}`}
				onClick={() =>
					void run(
						() => restore({ deletionId: company.deletionId }),
						() => toast.success(`${company.name} er gjenopprettet`),
						"Kunne ikke gjenopprette bedriften.",
					)
				}
			>
				Gjenopprett
			</Button>
			{error && <FieldError className="sm:col-span-2">{error}</FieldError>}
		</li>
	);
}
