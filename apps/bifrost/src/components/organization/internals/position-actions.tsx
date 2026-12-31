"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { getBoardTermEnd } from "@workspace/shared/organization/term";
import { formatDay } from "@workspace/shared/time";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { useMutation } from "convex/react";
import { ArrowRightLeft, UserRoundMinus } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import InternalMemberSelect from "@/components/common/forms/internal-member-select";
import { type ActiveMember, buildBoardMemberFields } from "./members";

const ACTIONS = {
	transfer: { title: "Hvem skal overta vervet?", confirm: "Overfør", done: "er overført" },
	vacate: { title: "Fjerne fra styret?", confirm: "Fjern", done: "er ledig" },
} as const;

type Action = keyof typeof ACTIONS;

function focusOnMount(element: HTMLElement | null) {
	element?.focus();
}

function focusFirstButton(element: HTMLElement | null) {
	element?.querySelector("button")?.focus();
}

export function PositionActions({ member }: Readonly<{ member: ActiveMember }>) {
	const labelId = useId();
	const saveBoardMember = useMutation(api.users.organization.mutations.upsertBoardMember);
	const vacatePosition = useMutation(api.users.organization.mutations.vacatePosition);
	const [action, setAction] = useState<Action>();
	const [cancelledAction, setCancelledAction] = useState<Action>();
	const [successor, setSuccessor] = useState<Id<"users"> | null>(null);
	const [isSaving, setIsSaving] = useState(false);

	if (!action) {
		return (
			<div className="flex gap-2 max-sm:w-full [&>*]:h-10 max-sm:[&>*]:flex-1">
				<Button
					ref={cancelledAction === "transfer" ? focusOnMount : undefined}
					variant="outline"
					onClick={() => setAction("transfer")}
				>
					<ArrowRightLeft aria-hidden />
					Overfør vervet
				</Button>
				<Button
					ref={cancelledAction === "vacate" ? focusOnMount : undefined}
					variant="outline"
					onClick={() => setAction("vacate")}
				>
					<UserRoundMinus aria-hidden />
					Fjern fra styret
				</Button>
			</div>
		);
	}

	const { title, confirm, done } = ACTIONS[action];
	const save = async () => {
		setIsSaving(true);
		try {
			if (action === "vacate") await vacatePosition({ id: member._id });
			else if (successor)
				await saveBoardMember({ ...buildBoardMemberFields(member), userId: successor });
			toast.success(`${member.position} ${done}`);
		} catch (error) {
			toast.error("Kunne ikke endre vervet", {
				description: getConvexErrorMessage(error, "Prøv igjen om litt."),
			});
		} finally {
			setIsSaving(false);
		}
	};

	return (
		<div className="grid w-full gap-3 sm:max-w-sm">
			<div className="grid gap-1">
				<p id={labelId} className="text-sm font-medium">
					{title}
				</p>
				<p className="text-sm text-pretty text-muted-foreground">
					{member.fullName} blir vanlig medlem uten gruppe.
					{action === "transfer" &&
						` Den nye har vervet til ${formatDay(getBoardTermEnd(Date.now()), "numeric")}. Dette er bare standardperioden, omtrent ett år (2 semestre). Den kan gjøres kortere eller lengre under «Verv til» etterpå.`}
				</p>
			</div>
			{action === "transfer" && (
				<div ref={focusFirstButton}>
					<InternalMemberSelect
						aria-labelledby={labelId}
						value={successor}
						onChange={setSuccessor}
						exclude={new Set([member.userId])}
						className="sm:w-full"
					/>
				</div>
			)}
			<div className="flex gap-2 [&>*]:h-10 [&>*]:flex-1">
				<Button
					disabled={isSaving || (action === "transfer" && !successor)}
					onClick={() => void save()}
				>
					{confirm}
				</Button>
				<Button
					ref={action === "vacate" ? focusOnMount : undefined}
					variant="ghost"
					onClick={() => {
						setCancelledAction(action);
						setAction(undefined);
					}}
				>
					Avbryt
				</Button>
			</div>
		</div>
	);
}
