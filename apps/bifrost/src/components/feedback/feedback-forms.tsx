"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { defaultFeedbackFields } from "@workspace/shared/feedback";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { ListSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { OptionSelect } from "@workspace/ui/components/option-select";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@workspace/ui/components/tabs";
import { cn } from "@workspace/ui/lib/utils";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ArrowLeftIcon, EyeIcon, EyeOffIcon, PlusIcon } from "lucide-react";
import { type ReactNode, type Ref, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { toast } from "sonner";
import { FeedbackFormEditor } from "./feedback-form-editor";
import { GiftCardDraw } from "./gift-card-draw";
import { JobListingOrderSettingsPanel } from "./job-listing-order-settings";
import { QuestionCard } from "./question-card";

type FeedbackFormSummary = FunctionReturnType<
	typeof api.feedback.forms.queries.getFeedbackForms
>["page"][number];

type FormsTab = "feedback" | "jobListing" | "draw";

const newFormName = "Nytt skjema";
const draftVersion = "draft";

function renderFormStatus(form: FeedbackFormSummary) {
	const published = form.publishedVersion && !form.hasDraft;
	if (!form.isDefault) return <>{published ? "Publisert" : "Upublisert"}</>;
	return (
		<>
			<span className="font-medium text-primary">Standard</span>,{" "}
			{published ? "publisert" : "upublisert"}
		</>
	);
}

function formatVisibilityHint(form: FeedbackFormSummary) {
	if (form.isDefault) return "Standardskjemaet kan ikke skjules.";
	if (form.isHidden) return "Skjemaet kan ikke velges på arrangementer.";
	return "Et skjult skjema kan ikke velges på arrangementer.";
}

export function FeedbackForms({ intro }: Readonly<{ intro: ReactNode }>) {
	const {
		results: loadedForms,
		status,
		loadMore,
	} = usePaginatedQuery(api.feedback.forms.queries.getFeedbackForms, {}, { initialNumItems: 20 });
	const feedbackForms = [...loadedForms].sort(
		(first, second) => Number(second.isDefault) - Number(first.isDefault),
	);
	const [selectedFormId, setSelectedFormId] = useState<Id<"feedbackForms">>();
	const [createdFormId, setCreatedFormId] = useState<Id<"feedbackForms">>();
	const [creating, setCreating] = useState(false);
	const [showsEditor, setShowsEditor] = useState(false);
	const backButton = useRef<HTMLButtonElement>(null);
	const openRow = useRef<HTMLButtonElement>(null);
	const saveDraft = useMutation(api.feedback.forms.mutations.saveDraft);
	const [tab, setTab] = useState<FormsTab>("feedback");
	const openFormId =
		selectedFormId ??
		feedbackForms.find((feedbackForm) => feedbackForm.isDefault)?._id ??
		feedbackForms[0]?._id;
	const openForm = feedbackForms.find((feedbackForm) => feedbackForm._id === openFormId);

	function openEditor(formId: Id<"feedbackForms">) {
		flushSync(() => {
			setSelectedFormId(formId);
			setShowsEditor(true);
		});
		backButton.current?.focus();
	}

	function closeEditor() {
		flushSync(() => setShowsEditor(false));
		openRow.current?.focus();
	}

	async function createForm() {
		setCreating(true);
		try {
			const formId = await saveDraft({ name: newFormName, fields: defaultFeedbackFields });
			setCreatedFormId(formId);
			openEditor(formId);
		} catch (error) {
			toast.error(getConvexErrorMessage(error, "Kunne ikke opprette skjemaet."));
		} finally {
			setCreating(false);
		}
	}

	return (
		<div className="@container -m-4">
			<div className="flex min-h-[calc(100svh-4.5rem)]">
				<div
					className={cn(
						"flex min-w-0 flex-1 flex-col gap-8 px-4 py-6 @4xl:flex @4xl:px-10 @4xl:py-10",
						tab === "feedback" && showsEditor && "hidden",
					)}
				>
					{intro}
					<Tabs value={tab} onValueChange={(value) => setTab(value as FormsTab)}>
						<div className="flex flex-wrap-reverse items-end justify-between gap-y-4 border-b">
							<TabsList
								variant="underline"
								className="-mb-px max-w-full [scrollbar-width:none] overflow-x-auto border-b-0 pb-px @max-md:gap-0 @max-md:*:px-2"
							>
								<TabsTrigger value="feedback">Tilbakemeldinger</TabsTrigger>
								<TabsTrigger value="jobListing">Stillingsannonse</TabsTrigger>
								<TabsTrigger value="draw">Trekning</TabsTrigger>
							</TabsList>
							{tab === "feedback" && (
								<Button className="mb-2" disabled={creating} onClick={() => void createForm()}>
									<PlusIcon />
									Nytt skjema
								</Button>
							)}
						</div>
					</Tabs>
					{tab === "jobListing" && <JobListingOrderSettingsPanel />}
					{tab === "draw" && <GiftCardDraw />}
					{tab === "feedback" && (
						<FeedbackFormList
							forms={feedbackForms}
							status={status}
							openFormId={openFormId}
							openRow={openRow}
							onSelect={openEditor}
							onLoadMore={() => loadMore(20)}
						/>
					)}
				</div>
				{tab === "feedback" && (
					<aside
						className={cn(
							"min-w-0 flex-1 flex-col bg-background @4xl:sticky @4xl:top-0 @4xl:flex @4xl:h-[calc(100svh-4.5rem)] @4xl:flex-none @4xl:basis-[min(620px,46vw)] @4xl:overflow-hidden @4xl:border-l",
							showsEditor ? "flex" : "hidden",
						)}
					>
						<Button
							ref={backButton}
							variant="ghost"
							className="mt-3 ml-1 self-start @4xl:hidden"
							onClick={closeEditor}
						>
							<ArrowLeftIcon />
							Alle skjemaer
						</Button>
						{openForm && (
							<FormPanel
								key={openForm._id}
								form={openForm}
								focusName={openForm._id === createdFormId}
							/>
						)}
					</aside>
				)}
			</div>
		</div>
	);
}

function FeedbackFormList({
	forms: feedbackForms,
	status,
	openFormId,
	openRow,
	onSelect,
	onLoadMore,
}: Readonly<{
	forms: FeedbackFormSummary[];
	status: ReturnType<typeof usePaginatedQuery>["status"];
	openFormId: Id<"feedbackForms"> | undefined;
	openRow: Ref<HTMLButtonElement>;
	onSelect: (formId: Id<"feedbackForms">) => void;
	onLoadMore: () => void;
}>) {
	const setHidden = useMutation(api.feedback.forms.mutations.setHidden);

	async function toggleHidden(form: FeedbackFormSummary) {
		try {
			await setHidden({ formId: form._id, isHidden: !form.isHidden });
		} catch (error) {
			toast.error(getConvexErrorMessage(error, "Kunne ikke endre synligheten."));
		}
	}

	return (
		<>
			<Box className="overflow-hidden">
				{status === "LoadingFirstPage" && (
					<LoadingRegion label="Henter skjemaer">
						<ListSkeleton className="rounded-none border-0" />
					</LoadingRegion>
				)}
				{feedbackForms.map((feedbackForm) => (
					<div
						key={feedbackForm._id}
						data-open={feedbackForm._id === openFormId}
						className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 border-t pr-5 first:border-t-0 hover:bg-accent/50 data-[open=true]:bg-accent data-[open=true]:shadow-[inset_2px_0_0_var(--primary)]"
					>
						<button
							ref={feedbackForm._id === openFormId ? openRow : undefined}
							type="button"
							aria-pressed={feedbackForm._id === openFormId}
							onClick={() => onSelect(feedbackForm._id)}
							className="flex min-w-0 cursor-pointer flex-col gap-1 py-[1.1rem] pl-5 text-left"
						>
							<span
								className={cn(
									"truncate font-medium",
									feedbackForm.isHidden && "text-muted-foreground",
								)}
							>
								{feedbackForm.name}
							</span>
							<span className="text-caption text-muted-foreground">
								{renderFormStatus(feedbackForm)}
							</span>
						</button>
						<Button
							variant="ghost"
							size="icon"
							disabled={feedbackForm.isDefault}
							className="text-muted-foreground"
							onClick={() => void toggleHidden(feedbackForm)}
							aria-label={`${feedbackForm.isHidden ? "Vis" : "Skjul"} ${feedbackForm.name}`}
							aria-describedby={`${feedbackForm._id}-visibility`}
							title={formatVisibilityHint(feedbackForm)}
						>
							{feedbackForm.isHidden ? <EyeOffIcon /> : <EyeIcon />}
						</Button>
						<span id={`${feedbackForm._id}-visibility`} className="sr-only">
							{formatVisibilityHint(feedbackForm)}
						</span>
					</div>
				))}
			</Box>
			{status === "CanLoadMore" && (
				<Button variant="outline" className="self-start" onClick={onLoadMore}>
					Hent flere skjemaer
				</Button>
			)}
		</>
	);
}

function FormPanel({
	form,
	focusName,
}: Readonly<{ form: FeedbackFormSummary; focusName: boolean }>) {
	const [versionId, setVersionId] = useState<string>(draftVersion);
	const draft = useQuery(api.feedback.forms.queries.getDraft, { formId: form._id });
	const versions = useQuery(api.feedback.forms.queries.getVersions, { formId: form._id });
	const latestVersion = useQuery(
		api.feedback.forms.queries.getVersion,
		form.publishedVersion ? { versionId: form.publishedVersion._id } : "skip",
	);
	if (!draft || !versions || (form.publishedVersion && !latestVersion))
		return (
			<LoadingRegion label="Henter skjema" className="px-4 py-7 @4xl:px-8">
				<Skeleton className="mb-8 h-8 w-1/2" />
				<ListSkeleton rows={6} />
			</LoadingRegion>
		);
	const fields =
		draft.draftFields ??
		latestVersion?.fields.map(
			({ key, type, label, required, options, allowOther, low, high, placeholder }) => ({
				key,
				type,
				label,
				required,
				options,
				allowOther,
				low,
				high,
				placeholder,
			}),
		) ??
		defaultFeedbackFields;
	const selectedVersion = versions.find((version) => version._id === versionId);

	return (
		<FeedbackFormEditor
			formId={form._id}
			initialValues={{ name: draft.name, fields }}
			hasDraft={form.hasDraft}
			focusName={focusName}
			renderHeader={(nameInput) => (
				<FormPanelHeader
					nameInput={nameInput}
					form={form}
					versions={versions}
					versionId={versionId}
					onVersionChange={setVersionId}
				/>
			)}
			readOnlyContent={
				selectedVersion && (
					<VersionView versionId={selectedVersion._id} number={selectedVersion.number} />
				)
			}
		/>
	);
}

function FormPanelHeader({
	nameInput,
	form,
	versions,
	versionId,
	onVersionChange,
}: Readonly<{
	nameInput: ReactNode;
	form: FeedbackFormSummary;
	versions: FunctionReturnType<typeof api.feedback.forms.queries.getVersions>;
	versionId: string;
	onVersionChange: (versionId: string) => void;
}>) {
	return (
		<header className="flex items-center justify-between gap-x-6 gap-y-3 border-b px-4 pt-3 pb-4 @max-4xl:flex-wrap @4xl:px-8 @4xl:pt-7 @4xl:pb-5">
			<div className="flex min-w-0 flex-1 items-center gap-2.5 @max-4xl:contents">
				{nameInput}
				{!form.isDefault && <SetDefaultButton form={form} />}
			</div>
			<OptionSelect
				value={versionId}
				onChange={onVersionChange}
				options={[draftVersion, ...versions.map((version) => version._id)]}
				optionLabel={(id) => {
					const version = versions.find((candidate) => candidate._id === id);
					if (!version) return "Utkast";
					return `Versjon ${version.number}, ${formatOsloDate(version.publishedAt, DATE_PATTERNS.shortDateWithYear)}`;
				}}
				aria-label="Versjon"
				align="end"
				className="w-fit shrink-0 bg-card @max-4xl:ml-auto"
			/>
		</header>
	);
}

function setDefaultBlocker(form: FeedbackFormSummary): string | undefined {
	if (form.isHidden) return "Vis skjemaet før det settes som standard.";
	if (!form.publishedVersion) return "Publiser skjemaet før det settes som standard.";
	return undefined;
}

function SetDefaultButton({ form }: Readonly<{ form: FeedbackFormSummary }>) {
	const setDefault = useMutation(api.feedback.forms.mutations.setDefault);
	const [saving, setSaving] = useState(false);
	const blocker = setDefaultBlocker(form);
	const saveDefault = async () => {
		setSaving(true);
		try {
			await setDefault({ formId: form._id });
			toast.success("Standardskjema oppdatert");
		} catch (error) {
			toast.error(getConvexErrorMessage(error, "Kunne ikke endre standardskjema."));
		} finally {
			setSaving(false);
		}
	};

	return (
		<Button
			variant="outline"
			className="shrink-0"
			disabled={saving || blocker !== undefined}
			title={blocker}
			onClick={() => void saveDefault()}
		>
			Sett som standard
		</Button>
	);
}

function VersionView({
	versionId,
	number,
}: Readonly<{ versionId: Id<"formVersions">; number: number }>) {
	const version = useQuery(api.feedback.forms.queries.getVersion, { versionId });
	const [openKey, setOpenKey] = useState<string>();
	return (
		<section className="flex min-h-0 flex-1 flex-col gap-2 px-4 py-5 @4xl:overflow-y-auto @4xl:px-8 @4xl:py-6">
			<p className="mb-2 text-sm text-muted-foreground">
				Skrivebeskyttet. Slik så skjemaet ut for dem som fikk versjon {number}.
			</p>
			{!version && (
				<LoadingRegion label="Henter skjema">
					<ListSkeleton rows={6} />
				</LoadingRegion>
			)}
			<ol className="flex flex-col gap-2">
				{version?.fields.map((question, index) => (
					<QuestionCard
						key={question.key}
						question={question}
						index={index}
						readOnly
						isOpen={openKey === question.key}
						onToggle={() => setOpenKey(openKey === question.key ? undefined : question.key)}
					/>
				))}
			</ol>
		</section>
	);
}
