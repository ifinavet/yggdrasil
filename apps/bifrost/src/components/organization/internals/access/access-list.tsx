"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { convexErrorMessage } from "@workspace/shared/utils";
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
	accountStatus,
	driftText,
	missingIntegrations,
	prefillFromDrift,
} from "./access-status";

const SHOWN_ROWS = 3;
const SHOWN_ROWS_ON_MOBILE = 1;
const TONES_BY_URGENCY: readonly AccessTone[] = ["failed", "todo", "waiting", "working"];

const urgency = (account: AccessAccount) => TONES_BY_URGENCY.indexOf(accountStatus(account).tone);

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

function formatList(items: readonly string[]) {
	if (items.length <= 1) return items.join("");
	return `${items.slice(0, -1).join(", ")} og ${items.at(-1)}`;
}

function refusal(error: unknown) {
	return convexErrorMessage(error, "Prøv igjen om litt.");
}

function Row({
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

function AccountRow({ account, guided }: Readonly<{ account: AccessAccount; guided: boolean }>) {
	const status = accountStatus(account);
	const [pending, setPending] = useState<AccessAction>();
	const retry = useMutation(api.iam.mutations.retry);
	const cancel = useMutation(api.iam.mutations.cancelOnboarding);
	const markSlackDeactivated = useMutation(api.iam.mutations.markSlackDeactivated);
	const confirmGoogle = useMutation(api.iam.mutations.confirmGoogleAccount);
	const run: Record<AccessAction, (args: { accountId: Id<"memberAccounts"> }) => Promise<unknown>> =
		{
			retry,
			confirmGoogle,
			cancel,
			slackDeactivated: markSlackDeactivated,
		};

	const act = (action: AccessAction) => {
		setPending(action);
		run[action]({ accountId: account._id })
			.catch((error) =>
				toast.error(`Kunne ikke ${ACTION_LABELS[action].toLowerCase()}`, {
					description: refusal(error),
				}),
			)
			.finally(() => setPending(undefined));
	};

	return (
		<Row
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
						disabled={pending !== undefined}
						onClick={() => act(action)}
					>
						{ACTION_LABELS[action]}
					</Button>
				);
				return guided && action === "slackDeactivated" ? (
					<GuideHint key={action} step="slack">
						{button}
					</GuideHint>
				) : (
					button
				);
			})}
		</Row>
	);
}

function DriftRow({
	drift,
	domain,
	groups,
}: Readonly<{ drift: AccessDrift; domain: string | null; groups: readonly string[] }>) {
	const ignore = useMutation(api.iam.mutations.ignoreDrift);
	const [ignoring, setIgnoring] = useState(false);
	const [adding, setAdding] = useState(false);
	const prefill = prefillFromDrift(drift);

	if (adding && prefill) {
		return (
			<li className="p-4">
				<OnboardMemberForm
					prefill={prefill}
					domain={domain}
					groups={groups}
					onClose={() => setAdding(false)}
				/>
			</li>
		);
	}

	return (
		<Row
			title={drift.name || drift.email}
			detail={drift.name ? drift.email : undefined}
			status={<Status tone="todo" icon={UserRoundSearch} text={driftText(drift)} />}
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
				disabled={ignoring}
				aria-label={`Ignorer ${drift.email}`}
				onClick={() => {
					setIgnoring(true);
					ignore({ email: drift.email }).catch((error) => {
						toast.error("Kunne ikke ignorere", { description: refusal(error) });
						setIgnoring(false);
					});
				}}
			>
				Ignorer
			</Button>
		</Row>
	);
}

export function CheckNowButton({ disabled }: Readonly<{ disabled: boolean }>) {
	const checkNow = useMutation(api.iam.mutations.checkNow);
	const [checking, setChecking] = useState(false);

	return (
		<Button
			variant="outline"
			className="max-sm:h-11"
			disabled={disabled || checking}
			onClick={() => {
				setChecking(true);
				checkNow({})
					.then(() =>
						toast.success("Sjekker Google og Slack", {
							description: "Koblingene oppdateres om noen sekunder.",
						}),
					)
					.catch((error) =>
						toast.error("Kunne ikke starte sjekken", { description: refusal(error) }),
					)
					.finally(() => setChecking(false));
			}}
		>
			<RefreshCw aria-hidden className={cn("size-4", checking && "motion-safe:animate-spin")} />
			Sjekk Google og Slack nå
		</Button>
	);
}

export function AccessList({
	overview,
	groups,
}: Readonly<{ overview: AccessOverview; groups: readonly string[] }>) {
	const missing = missingIntegrations(overview);
	const [expanded, setExpanded] = useState(false);
	const guidedAccountId = overview.accounts.find((account) =>
		accountStatus(account).actions.includes("slackDeactivated"),
	)?._id;
	const isMobile = useIsMobile();
	const shown = isMobile ? SHOWN_ROWS_ON_MOBILE : SHOWN_ROWS;
	const accounts = overview.accounts
		.slice()
		.sort((a, b) => urgency(a) - urgency(b))
		.map((account) => ({
			urgent: urgency(account) < TONES_BY_URGENCY.indexOf("waiting"),
			row: (
				<AccountRow key={account._id} account={account} guided={account._id === guidedAccountId} />
			),
		}));
	const rows = [
		...accounts.filter(({ urgent }) => urgent).map(({ row }) => row),
		...overview.drift.map((drift) => (
			<DriftRow key={drift._id} drift={drift} domain={overview.domain} groups={groups} />
		)),
		...accounts.filter(({ urgent }) => !urgent).map(({ row }) => row),
	];

	return (
		<>
			{overview.googleConnectionError && (
				<Note tone="bad" role="alert">
					<p>Google Workspace kan ikke kobles til</p>
					<p className="mt-1 max-w-prose font-normal">
						Kontroller Google-oppsettet og bruk «Sjekk Google og Slack nå» for å teste igjen.
					</p>
					<details className="mt-2 font-normal">
						<summary className="cursor-pointer">Tekniske detaljer</summary>
						<p className="mt-2 max-w-prose break-words whitespace-pre-wrap">
							{overview.googleConnectionError}
						</p>
					</details>
				</Note>
			)}
			{missing.length > 0 && (
				<Note tone="warn">
					{formatList(missing)} er ikke koblet til ennå. Bifrost legger fortsatt til personen, men
					kontoene der må du opprette og fjerne selv.
				</Note>
			)}
			{rows.length > 0 && (
				<section className="grid gap-2">
					<h3 id="access-followup" className="flex gap-2 text-sm font-medium">
						<span>Trenger oppfølging</span>
						<span className="font-normal text-muted-foreground tabular-nums">{rows.length}</span>
					</h3>
					<ul aria-labelledby="access-followup" className="divide-y rounded-lg border bg-card">
						{expanded ? rows : rows.slice(0, shown)}
					</ul>
					{rows.length > shown && (
						<Button
							variant="ghost"
							size="sm"
							className="w-fit text-muted-foreground max-sm:h-10"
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
