"use client";
import { ActionButton, ActionHint } from "@workspace/ui/components/action-button";
import { Box } from "@workspace/ui/components/box";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@workspace/ui/components/select";
import { type ComponentProps, useRef } from "react";
import { type Candidate, type Decision, decisionLabels, decisionLocked, decisions } from "../model";
export function SelectionBoard({
	candidates,
	saving = [],
	onSelect,
	onDecisionChange,
}: Readonly<{
	candidates: Candidate[];
	saving?: string[];
	onSelect: (id: string) => void;
	onDecisionChange: (id: string, decision: Decision) => void;
}>) {
	const dragging = useRef<string | null>(null);
	return (
		<div className="admissions-board grid min-w-0 grid-cols-[repeat(4,minmax(240px,1fr))] items-start gap-4 overflow-x-auto pb-3">
			{decisions.map((status) => (
				<section
					className={`admissions-lane flex min-h-72 flex-col gap-3 rounded-xl p-3 [&_h2]:flex [&_h2]:justify-between [&_h2]:gap-2 [&_h2]:pb-2 [&_h2]:text-sm [&_h2]:font-semibold [&_h2_span]:text-muted-foreground ${status === "accepted" ? "bg-success-surface" : "bg-muted"}`}
					key={status}
					onDragOver={(e) => e.preventDefault()}
					onDrop={(e) => {
						e.preventDefault();
						if (dragging.current) {
							onDecisionChange(dragging.current, status);
							dragging.current = null;
						}
					}}
					aria-label={decisionLabels[status]}
				>
					<h2>
						{decisionLabels[status]}
						<span>{candidates.filter((c) => c.decision === status).length}</span>
					</h2>
					{candidates
						.filter((c) => c.decision === status)
						.map((c) => (
							<Box
								as="article"
								tone="plain"
								className="admissions-candidate bg-background p-3"
								key={c._id}
								aria-busy={saving.includes(c._id)}
								draggable={!decisionLocked(c) && !saving.includes(c._id)}
								onDragStart={() => {
									dragging.current = c._id;
								}}
								onDragEnd={() => {
									dragging.current = null;
								}}
							>
								<ActionButton
									variant="ghost"
									className="h-auto w-full flex-col items-stretch p-0 text-left wrap-anywhere whitespace-normal"
									hint="Les søknad og intervjunotater. Dra kortet eller bruk menyen for å endre vedtak."
									type="button"
									onClick={() => onSelect(c._id)}
								>
									<strong>{c.name}</strong>
									<span className="text-xs text-muted-foreground">{c.program}</span>
									<div className="flex w-full justify-between gap-2 text-xs">
										<span>{c.year}. år</span>
										<span>{c.group}</span>
									</div>
								</ActionButton>
								<DecisionSelect
									candidate={c}
									disabled={saving.includes(c._id)}
									onChange={(value) => onDecisionChange(c._id, value)}
									aria-label={`Flytt ${c.name}`}
									className="mt-3 w-full"
								/>
							</Box>
						))}
				</section>
			))}
		</div>
	);
}

export function DecisionSelect({
	candidate,
	disabled,
	onChange,
	...trigger
}: Readonly<{
	candidate: Candidate;
	disabled: boolean;
	onChange: (value: Decision) => void;
}> &
	Pick<
		ComponentProps<typeof SelectTrigger>,
		"className" | "id" | "aria-label" | "aria-describedby"
	>) {
	return (
		<Select
			value={candidate.decision}
			disabled={disabled || decisionLocked(candidate)}
			onValueChange={onChange}
		>
			<ActionHint hint="Vedtaket lagres med en gang. For «Tatt opp» må du først lagre et tilbud.">
				<SelectTrigger {...trigger}>
					<SelectValue />
				</SelectTrigger>
			</ActionHint>
			<SelectContent>
				{decisions.map((decision) => (
					<SelectItem key={decision} value={decision}>
						{decisionLabels[decision]}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}
