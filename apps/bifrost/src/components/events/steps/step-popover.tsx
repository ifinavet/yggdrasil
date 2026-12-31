"use client";

import type { Id } from "@workspace/backend/convex/dataModel";
import { type ChecklistStep, EVENT_CHECKLIST } from "@workspace/shared/events/checklist";
import { ActionButton } from "@workspace/ui/components/action-button";
import { Button } from "@workspace/ui/components/button";
import { Checkbox } from "@workspace/ui/components/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@workspace/ui/components/popover";
import { cn } from "@workspace/ui/lib/utils";
import {
	ArrowRight,
	type LucideIcon,
	Mail,
	Pencil,
	RotateCw,
	TriangleAlert,
	Zap,
} from "lucide-react";
import Link from "next/link";
import { type ReactElement, useId, useRef, useState } from "react";
import { type EventStep, formatStepDate, type StepAction, type StepNote } from "./event-steps";

const NOTE_ICONS: Record<StepNote["kind"], LucideIcon> = {
	error: TriangleAlert,
	automatic: Zap,
};

const ACTION_ICONS: Record<StepAction["id"], LucideIcon> = {
	prepare: Mail,
	review: ArrowRight,
	delivery: Mail,
	reminder: Pencil,
	retry: RotateCw,
	registrations: ArrowRight,
	report: ArrowRight,
	fill: ArrowRight,
};

const TASK_LABELS = new Map<string, string>(
	EVENT_CHECKLIST.flatMap(({ steps }) => steps.map(({ id, label }) => [id, label] as const)),
);

export type StepControls = Readonly<{
	eventId: Id<"events">;
	now: number;
	completedTasks: ReadonlySet<string>;
	helpersLabel: string;
	isSaving: boolean;
	onOpen: (step: EventStep) => void;
	onToggle: (task: ChecklistStep, isCompleted: boolean) => void;
	onAction: (step: EventStep, action: StepAction) => void;
	canActInPlace: boolean;
}>;

function buildActionPath(
	{ eventId, canActInPlace }: Pick<StepControls, "eventId" | "canActInPlace">,
	{ id }: StepAction,
) {
	const path = `/events/${eventId}`;
	if (id === "registrations" || id === "report") return `${path}/${id}`;
	if (canActInPlace) return null;
	return id === "prepare" || id === "review" || id === "delivery" ? `${path}?planning=${id}` : path;
}

function StepTask({
	task,
	controls: { completedTasks, helpersLabel, isSaving, onToggle },
}: Readonly<{ task: ChecklistStep; controls: StepControls }>) {
	const id = useId();
	const isAutomatic = task === "description";
	return (
		<div className="flex min-h-6 items-center gap-2 max-sm:min-h-11">
			<Checkbox
				id={id}
				checked={completedTasks.has(task)}
				disabled={isSaving || isAutomatic}
				className={cn(isAutomatic && "disabled:opacity-100")}
				onCheckedChange={(checked) => onToggle(task, checked === true)}
			/>
			<label
				htmlFor={id}
				className={cn("min-w-0 flex-1", completedTasks.has(task) && "text-muted-foreground")}
			>
				{task === "helpers" ? helpersLabel : TASK_LABELS.get(task)}
			</label>
		</div>
	);
}

export function StepPopover({
	step,
	controls,
	children,
}: Readonly<{ step: EventStep; controls: StepControls; children: ReactElement }>) {
	const [isOpen, setOpen] = useState(false);
	const trigger = useRef<HTMLButtonElement>(null);
	const isActing = useRef(false);
	const performAction = (action: StepAction) => {
		isActing.current = true;
		trigger.current?.focus();
		setOpen(false);
		controls.onAction(step, action);
	};
	const { title, at, tasks = [], notes = [], actions = [] } = step;
	return (
		<Popover
			open={isOpen}
			onOpenChange={(isOpening) => {
				setOpen(isOpening);
				if (isOpening) controls.onOpen(step);
			}}
		>
			<PopoverTrigger ref={trigger} asChild>
				{children}
			</PopoverTrigger>
			<PopoverContent
				aria-label={title}
				collisionPadding={12}
				onCloseAutoFocus={(event) => {
					if (isActing.current) event.preventDefault();
					isActing.current = false;
				}}
				className="grid max-h-(--radix-popover-content-available-height) w-80 max-w-[calc(100vw-1.5rem)] gap-3 overflow-y-auto text-sm"
			>
				{at !== undefined && (
					<p className="text-xs text-muted-foreground tabular-nums">
						{formatStepDate(at, controls.now)}
					</p>
				)}
				{tasks.map((task) => (
					<StepTask key={task} task={task} controls={controls} />
				))}
				{notes.map(({ kind, text }) => {
					const Icon = NOTE_ICONS[kind];
					return (
						<p key={text} className="flex gap-2">
							<Icon
								aria-hidden
								className={cn(
									"mt-0.5 size-4 shrink-0",
									kind === "error" ? "text-destructive" : "text-muted-foreground",
								)}
							/>
							<span className="min-w-0 wrap-anywhere">{text}</span>
						</p>
					);
				})}
				{actions.length > 0 && (
					<div className="flex flex-wrap gap-2">
						{actions.map((action) => (
							<StepActionButton
								key={action.id}
								action={action}
								path={buildActionPath(controls, action)}
								onUse={() => performAction(action)}
							/>
						))}
					</div>
				)}
			</PopoverContent>
		</Popover>
	);
}

function StepActionButton({
	action,
	path,
	onUse,
}: Readonly<{ action: StepAction; path: string | null; onUse: () => void }>) {
	const Icon = ACTION_ICONS[action.id];
	const content = (
		<>
			<Icon aria-hidden />
			{action.label}
		</>
	);
	return path ? (
		<Button asChild variant="outline" size="sm">
			<Link href={path} onClick={onUse}>
				{content}
			</Link>
		</Button>
	) : (
		<Button type="button" variant="outline" size="sm" onClick={onUse}>
			{content}
		</Button>
	);
}

export function StepShortcut({
	step,
	controls,
	isPrimary,
}: Readonly<{ step: EventStep; controls: StepControls; isPrimary: boolean }>) {
	const [action] = step.actions ?? [];
	if (!action) return <span aria-hidden className="size-8 shrink-0 max-sm:size-11" />;
	const path = buildActionPath(controls, action);
	const performAction = () => controls.onAction(step, action);
	const buttonProps = {
		hint: action.label,
		variant: isPrimary ? "default" : "ghost",
		size: "icon-sm",
		className: cn("shrink-0", !isPrimary && "text-muted-foreground"),
	} as const;
	return path ? (
		<ActionButton asChild {...buttonProps}>
			<Link href={path} aria-label={action.label} onClick={performAction}>
				<ArrowRight aria-hidden />
			</Link>
		</ActionButton>
	) : (
		<ActionButton type="button" aria-label={action.label} onClick={performAction} {...buttonProps}>
			<ArrowRight aria-hidden />
		</ActionButton>
	);
}
