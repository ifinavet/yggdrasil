"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { convexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { useMutation } from "convex/react";
import { ArrowRightLeft, UserRoundMinus } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import InternalMemberSelect from "@/components/common/forms/internal-member-select";
import { type ActiveMember, boardMemberFields } from "./members";

const ACTIONS = {
	transfer: { title: "Hvem skal overta vervet?", confirm: "Overfør", done: "er overført" },
	vacate: { title: "Fjerne fra styret?", confirm: "Fjern", done: "er ledig" },
} as const;

export function PositionActions({
	member,
	onDone,
}: Readonly<{ member: ActiveMember; onDone: () => void }>) {
	const labelId = useId();
	const saveBoardMember = useMutation(api.users.organization.mutations.upsertBoardMember);
	const vacatePosition = useMutation(api.users.organization.mutations.vacatePosition);
	const [action, setAction] = useState<keyof typeof ACTIONS>();
	const [successor, setSuccessor] = useState<Id<"users"> | null>(null);
	const [saving, setSaving] = useState(false);

	if (!action) {
		return (
			<div className="flex gap-2 max-sm:w-full [&>*]:h-10 max-sm:[&>*]:flex-1">
				<Button variant="outline" onClick={() => setAction("transfer")}>
					<ArrowRightLeft aria-hidden />
					Overfør vervet
				</Button>
				<Button variant="outline" onClick={() => setAction("vacate")}>
					<UserRoundMinus aria-hidden />
					Fjern fra styret
				</Button>
			</div>
		);
	}

	const { title, confirm, done } = ACTIONS[action];
	const save = async () => {
		setSaving(true);
		try {
			if (action === "vacate") await vacatePosition({ id: member._id });
			else if (successor)
				await saveBoardMember({ ...boardMemberFields(member), userId: successor });
			toast.success(`${member.position} ${done}`);
			onDone();
		} catch (error) {
			toast.error("Kunne ikke endre vervet", {
				description: convexErrorMessage(error, "Prøv igjen om litt."),
			});
		} finally {
			setSaving(false);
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
				</p>
			</div>
			{action === "transfer" && (
				<InternalMemberSelect
					labelId={labelId}
					value={successor}
					onChange={setSuccessor}
					exclude={new Set([member.userId])}
					className="sm:w-full"
				/>
			)}
			<div className="flex gap-2 [&>*]:h-10 [&>*]:flex-1">
				<Button disabled={saving || (action === "transfer" && !successor)} onClick={save}>
					{confirm}
				</Button>
				<Button variant="ghost" onClick={() => setAction(undefined)}>
					Avbryt
				</Button>
			</div>
		</div>
	);
}
