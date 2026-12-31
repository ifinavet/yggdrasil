import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { Fold } from "@workspace/ui/components/fold";
import { cn } from "@workspace/ui/lib/utils";
import {
	CalendarDays,
	CircleCheck,
	CircleMinus,
	CircleUserRound,
	Lightbulb,
	type LucideIcon,
	TriangleAlert,
	Zap,
} from "lucide-react";
import type { EventStep, StepKind } from "./event-steps";
import { type StepControls, StepPopover, StepShortcut } from "./step-popover";

const KINDS: Record<StepKind, { icon: LucideIcon; label: string; tone: string; isQuiet: boolean }> =
	{
		done: {
			icon: CircleCheck,
			label: "Ferdig",
			tone: "text-success-surface-foreground",
			isQuiet: true,
		},
		missing: {
			icon: TriangleAlert,
			label: "Må gjøres nå",
			tone: "text-warning-surface-foreground",
			isQuiet: false,
		},
		manual: {
			icon: CircleUserRound,
			label: "Må gjøres",
			tone: "text-primary-text",
			isQuiet: false,
		},
		automatic: { icon: Zap, label: "Automatisk", tone: "text-muted-foreground", isQuiet: true },
		advice: { icon: Lightbulb, label: "Råd", tone: "text-muted-foreground", isQuiet: true },
		day: {
			icon: CalendarDays,
			label: "Arrangementsdagen",
			tone: "text-primary-text",
			isQuiet: false,
		},
		skipped: {
			icon: CircleMinus,
			label: "Ikke gjort",
			tone: "text-muted-foreground",
			isQuiet: true,
		},
	};

type StepsProps = Readonly<{ steps: readonly EventStep[]; controls: StepControls }>;

const isPastStep = ({ kind }: EventStep) => kind === "done" || kind === "skipped";

function StepLine({ step, controls }: Readonly<{ step: EventStep; controls: StepControls }>) {
	const { icon: Icon, label, tone, isQuiet } = KINDS[step.kind];
	const isMissing = step.kind === "missing";
	return (
		<li className="group/step relative flex items-center gap-2">
			<span
				aria-hidden
				className="absolute top-8.5 -bottom-1.5 left-2.5 w-px -translate-x-1/2 bg-border group-last/step:hidden"
			/>
			<StepPopover step={step} controls={controls}>
				<button
					type="button"
					className="flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-md text-left text-sm outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 max-sm:min-h-11"
				>
					<Icon aria-hidden className={cn("size-5 shrink-0", tone)} />
					<span className="sr-only">{label}</span>
					<span
						className={cn(
							"min-w-0 flex-1",
							isMissing && "font-medium",
							isQuiet && "text-muted-foreground",
						)}
					>
						{step.title}
					</span>
					{step.at !== undefined && (
						<span className="text-xs text-muted-foreground tabular-nums">
							{formatOsloDate(step.at, DATE_PATTERNS.shortDate)}
						</span>
					)}
				</button>
			</StepPopover>
			{!isPastStep(step) && <StepShortcut step={step} controls={controls} isPrimary={isMissing} />}
		</li>
	);
}

const StepLines = ({ steps, controls }: StepsProps) => (
	<ol>
		{steps.map((step) => (
			<StepLine key={step.id} step={step} controls={controls} />
		))}
	</ol>
);

function formatPastSteps(steps: readonly EventStep[]) {
	const doneCount = steps.filter(({ kind }) => kind === "done").length;
	const skippedCount = steps.length - doneCount;
	return [
		...(doneCount > 0 ? [`${doneCount} gjort`] : []),
		...(skippedCount > 0 ? [`${skippedCount} ikke gjort`] : []),
	].join(", ");
}

export function StepTimeline({ steps, controls }: StepsProps) {
	const pastSteps = steps.filter(isPastStep);
	const openSteps = steps.filter((step) => !isPastStep(step));
	const urgentSteps = openSteps.filter(({ kind }) => kind === "missing");
	const nextSteps = urgentSteps.length > 0 ? urgentSteps : openSteps.slice(0, 1);
	const collapsedSteps = steps.filter((step) => !nextSteps.includes(step));
	return (
		<>
			<div className="grid gap-2 max-xl:hidden">
				<StepLines steps={openSteps} controls={controls} />
				{pastSteps.length > 0 && (
					<Fold variant="inline" title={formatPastSteps(pastSteps)}>
						<div className="-ml-5.5">
							<StepLines steps={pastSteps} controls={controls} />
						</div>
					</Fold>
				)}
			</div>
			<div className="grid gap-1 xl:hidden">
				<StepLines steps={nextSteps} controls={controls} />
				<Fold variant="inline" title="Alle steg">
					<div className="-ml-5.5">
						<StepLines steps={collapsedSteps} controls={controls} />
					</div>
				</Fold>
			</div>
		</>
	);
}
