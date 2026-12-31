"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { formatList, getConvexErrorMessage } from "@workspace/shared/utils";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { Note } from "@workspace/ui/components/note";
import { useIsMobile } from "@workspace/ui/hooks/use-mobile";
import { cn } from "@workspace/ui/lib/utils";
import { useMutation } from "convex/react";
import {
	ChevronDown,
	CircleAlert,
	ClipboardCheck,
	Clock,
	LoaderCircle,
	type LucideIcon,
	RefreshCw,
	UserRoundSearch,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import { GuideHint } from "../../guide";
import { OnboardMemberForm } from "../onboard-member-form";
import {
	type AccessAccount,
	type AccessAction,
	type AccessDrift,
	type AccessOverview,
	type AccessTone,
	formatDriftText,
	getAccountStatus,
	listMissingIntegrations,
	prefillFromDrift,
} from "./access-status";

const VISIBLE_ROWS = 3;
const VISIBLE_ROWS_MOBILE = 1;
const TONES_BY_URGENCY: readonly AccessTone[] = ["failed", "todo", "waiting", "working"];

const getUrgencyRank = (account: AccessAccount) =>
	TONES_BY_URGENCY.indexOf(getAccountStatus(account).tone);

const TONE_ICONS: Record<AccessTone, LucideIcon> = {
	working: LoaderCircle,
	waiting: Clock,
	failed: CircleAlert,
	todo: ClipboardCheck,
};

const TONE_CLASSES: Record<AccessTone, string> = {
	working: "text-muted-foreground",
	waiting: "text-muted-foreground",
	failed: "text-[color-mix(in_oklab,var(--destructive)_82%,var(--foreground))]",
	todo: "text-[color-mix(in_oklab,var(--warning)_60%,var(--foreground))]",
};

const ACTION_LABELS: Record<AccessAction, string> = {
	retry: "Prøv igjen",
	confirmGoogle: "Bruk eksisterende konto",
	cancel: "Avbryt",
	slackDeactivated: "Slack er deaktivert",
};

function formatRefusal(error: unknown) {
	return getConvexErrorMessage(error, "Prøv igjen om litt.");
}

function AccessRow({
	title,
	detail,
	status,
	children,
}: Readonly<{ title: string; detail?: string; status: ReactNode; children?: ReactNode }>) {
	return (
		<li className="grid gap-x-6 gap-y-2 px-4 py-3 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto] md:items-center">
			<div className="min-w-0">
				<p className="truncate text-sm font-medium">{title}</p>
				{detail && <p className="truncate text-xs text-muted-foreground">{detail}</p>}
			</div>
			{status}
			<div className="flex flex-wrap gap-2 md:justify-end">{children}</div>
		</li>
	);
}

function Status({
	tone,
	icon,
	text,
}: Readonly<{ tone: AccessTone; icon?: LucideIcon; text: string }>) {
	const Icon = icon ?? TONE_ICONS[tone];
	return (
		<p className={cn("flex min-w-0 items-start gap-2 text-sm", TONE_CLASSES[tone])}>
			<Icon
				aria-hidden
				className={cn("mt-0.5 size-4 flex-none", tone === "working" && "motion-safe:animate-spin")}
			/>
			<span className="text-pretty">{text}</span>
		</p>
	);
}

function AccountRow({
	account,
	isGuided,
}: Readonly<{ account: AccessAccount; isGuided: boolean }>) {
	const status = getAccountStatus(account);
	const [pendingAction, setPendingAction] = useState<AccessAction>();
	const retry = useMutation(api.iam.mutations.retry);
	const cancel = useMutation(api.iam.mutations.cancelOnboarding);
	const markSlackDeactivated = useMutation(api.iam.mutations.markSlackDeactivated);
	const confirmGoogle = useMutation(api.iam.mutations.confirmGoogleAccount);
	const actionMutations: Record<
		AccessAction,
		(args: { accountId: Id<"memberAccounts"> }) => Promise<unknown>
	> = {
		retry,
		confirmGoogle,
		cancel,
		slackDeactivated: markSlackDeactivated,
	};

	const runAction = (action: AccessAction) => {
		setPendingAction(action);
		actionMutations[action]({ accountId: account._id })
			.catch((error) =>
				toast.error(`Kunne ikke ${ACTION_LABELS[action].toLowerCase()}`, {
					description: formatRefusal(error),
				}),
			)
			.finally(() => setPendingAction(undefined));
	};

	return (
		<AccessRow
			title={account.name}
			detail={account.workspaceEmail}
			status={<Status tone={status.tone} text={status.text} />}
		>
			{status.actions.map((action) => {
				const button = (
					<Button
						key={action}
						size="sm"
						variant={action === "cancel" ? "ghost" : "outline"}
						disabled={pendingAction !== undefined}
						onClick={() => runAction(action)}
					>
						{ACTION_LABELS[action]}
					</Button>
				);
				return isGuided && action === "slackDeactivated" ? (
					<GuideHint key={action} step="slack">
						{button}
					</GuideHint>
				) : (
					button
				);
			})}
		</AccessRow>
	);
}

function DriftRow({ drift, domain }: Readonly<{ drift: AccessDrift; domain: string | null }>) {
	const ignore = useMutation(api.iam.mutations.ignoreDrift);
	const [isIgnoring, setIsIgnoring] = useState(false);
	const [adding, setAdding] = useState(false);
	const prefill = prefillFromDrift(drift);

	if (adding && prefill) {
		return (
			<li className="p-4">
				<OnboardMemberForm prefill={prefill} domain={domain} onClose={() => setAdding(false)} />
			</li>
		);
	}

	return (
		<AccessRow
			title={drift.name || drift.email}
			detail={drift.name ? drift.email : undefined}
			status={<Status tone="todo" icon={UserRoundSearch} text={formatDriftText(drift)} />}
		>
			{prefill && (
				<Button
					size="sm"
					variant="outline"
					aria-label={`Legg til ${drift.email} som medlem`}
					onClick={() => setAdding(true)}
				>
					Legg til som medlem
				</Button>
			)}
			<Button
				size="sm"
				variant="ghost"
				disabled={isIgnoring}
				aria-label={`Ignorer ${drift.email}`}
				onClick={() => {
					setIsIgnoring(true);
					ignore({ email: drift.email }).catch((error) => {
						toast.error("Kunne ikke ignorere", { description: formatRefusal(error) });
						setIsIgnoring(false);
					});
				}}
			>
				Ignorer
			</Button>
		</AccessRow>
	);
}

export function CheckNowButton({ disabled }: Readonly<{ disabled: boolean }>) {
	const requestReconciliation = useMutation(api.iam.mutations.requestReconciliation);
	const [isChecking, setIsChecking] = useState(false);

	return (
		<Button
			variant="outline"
			disabled={disabled || isChecking}
			onClick={() => {
				setIsChecking(true);
				requestReconciliation({})
					.then(() =>
						toast.success("Sjekker Google og Slack", {
							description: "Koblingene oppdateres om noen sekunder.",
						}),
					)
					.catch((error) =>
						toast.error("Kunne ikke starte sjekken", { description: formatRefusal(error) }),
					)
					.finally(() => setIsChecking(false));
			}}
		>
			<RefreshCw aria-hidden className={cn("size-4", isChecking && "motion-safe:animate-spin")} />
			Sjekk Google og Slack nå
		</Button>
	);
}

export function AccessList({ overview }: Readonly<{ overview: AccessOverview }>) {
	const missingIntegrations = listMissingIntegrations(overview);
	const [expanded, setExpanded] = useState(false);
	const guidedAccountId = overview.accounts.find((account) =>
		getAccountStatus(account).actions.includes("slackDeactivated"),
	)?._id;
	const isMobile = useIsMobile();
	const shown = isMobile ? VISIBLE_ROWS_MOBILE : VISIBLE_ROWS;
	const accounts = overview.accounts
		.slice()
		.sort((a, b) => getUrgencyRank(a) - getUrgencyRank(b))
		.map((account) => ({
			urgent: getUrgencyRank(account) < TONES_BY_URGENCY.indexOf("waiting"),
			row: (
				<AccountRow
					key={account._id}
					account={account}
					isGuided={account._id === guidedAccountId}
				/>
			),
		}));
	const rows = [
		...accounts.filter(({ urgent }) => urgent).map(({ row }) => row),
		...overview.drift.map((drift) => (
			<DriftRow key={drift._id} drift={drift} domain={overview.domain} />
		)),
		...accounts.filter(({ urgent }) => !urgent).map(({ row }) => row),
	];

	return (
		<>
			{overview.googleConnectionError && (
				<Note tone="bad" role="alert">
					<p>Google Workspace kan ikke kobles til</p>
					<p className="mt-1 max-w-prose">
						Kontroller Google-oppsettet og bruk «Sjekk Google og Slack nå» for å teste igjen.
					</p>
					<details className="mt-2">
						<summary className="cursor-pointer">Tekniske detaljer</summary>
						<p className="mt-2 max-w-prose break-words whitespace-pre-wrap">
							{overview.googleConnectionError}
						</p>
					</details>
				</Note>
			)}
			{missingIntegrations.length > 0 && (
				<Note tone="warn">
					{formatList(missingIntegrations)} er ikke koblet til ennå. Bifrost legger fortsatt til
					personen, men kontoene der må du opprette og fjerne selv.
				</Note>
			)}
			{rows.length > 0 && (
				<section className="grid gap-2">
					<h3 id="access-followup" className="flex gap-2 text-sm font-medium">
						<span>Trenger oppfølging</span>
						<span className="font-normal text-muted-foreground tabular-nums">{rows.length}</span>
					</h3>
					<Box as="ul" isDivided aria-labelledby="access-followup">
						{expanded ? rows : rows.slice(0, shown)}
					</Box>
					{rows.length > shown && (
						<Button
							variant="ghost"
							size="sm"
							className="w-fit text-muted-foreground"
							aria-expanded={expanded}
							onClick={() => setExpanded(!expanded)}
						>
							<ChevronDown aria-hidden className={cn(expanded && "rotate-180")} />
							{expanded ? "Vis færre" : `Vis ${rows.length - shown} til`}
						</Button>
					)}
				</section>
			)}
		</>
	);
}
