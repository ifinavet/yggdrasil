"use client";
import { ActionButton, ActionHint } from "@workspace/ui/components/action-button";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@workspace/ui/components/select";
import { useRef } from "react";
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
					className={`admissions-lane [&_h2_span]:text-muted-foreground flex min-h-72 flex-col gap-3 rounded-xl p-3 [&_h2]:flex [&_h2]:justify-between [&_h2]:gap-2 [&_h2]:pb-2 [&_h2]:text-sm [&_h2]:font-semibold ${status === "accepted" ? "bg-emerald-50 dark:bg-emerald-950" : "bg-muted"}`}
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
							<article
								className="admissions-candidate bg-background [&_button>span]:text-muted-foreground rounded-lg border p-3 [&_[data-slot=select-trigger]]:mt-3 [&_button>div]:flex [&_button>div]:w-full [&_button>div]:justify-between [&_button>div]:gap-2 [&_button>div]:text-xs [&_button>span]:text-xs [&_strong]:text-sm [&>button:not([data-slot=select-trigger])]:flex [&>button:not([data-slot=select-trigger])]:w-full [&>button:not([data-slot=select-trigger])]:cursor-pointer [&>button:not([data-slot=select-trigger])]:flex-col [&>button:not([data-slot=select-trigger])]:gap-2 [&>button:not([data-slot=select-trigger])]:text-left"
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
									unstyled
									hint="Les søknad og intervjunotater. Dra kortet eller bruk menyen for å endre vedtak."
									type="button"
									onClick={() => onSelect(c._id)}
								>
									<strong>{c.name}</strong>
									<span>{c.program}</span>
									<div>
										<span>{c.year}. år</span>
										<span>{c.group}</span>
									</div>
								</ActionButton>
								<Select
									value={c.decision}
									disabled={decisionLocked(c) || saving.includes(c._id)}
									onValueChange={(value) => onDecisionChange(c._id, value as Decision)}
								>
									<ActionHint hint="Vedtaket lagres med en gang. For «Tatt opp» må du først lagre et tilbud.">
										<SelectTrigger
											data-slot="select-trigger"
											aria-label={`Flytt ${c.name}`}
											className="w-full"
										>
											<SelectValue />
										</SelectTrigger>
									</ActionHint>
									<SelectContent>
										{decisions.map((d) => (
											<SelectItem key={d} value={d}>
												{decisionLabels[d]}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</article>
						))}
				</section>
			))}
		</div>
	);
}
