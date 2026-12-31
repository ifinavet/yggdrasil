import { api } from "@workspace/backend/convex/api";
import { formatOsloDate } from "@workspace/shared/time";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { ConfirmButton } from "@workspace/ui/components/confirm-button";
import { EmptyState } from "@workspace/ui/components/empty-state";
import { ListSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { useMutation, useQuery } from "convex/react";
import { Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { useAssistant } from "./assistant-provider";
import type { ConversationId } from "./use-conversation";

const showActionError = (action: Promise<unknown>) =>
	action.catch((error) => toast.error(getConvexErrorMessage(error)));

export function History() {
	const {
		conversation: { id: openId, open, stop, replaceConversation },
		setView,
	} = useAssistant();
	const conversations = useQuery(api.assistant.conversations.list, {});
	const removeConversation = useMutation(api.assistant.conversations.remove);
	const removeAllConversations = useMutation(api.assistant.conversations.removeAll);

	async function showConversation(id: ConversationId) {
		await open(id);
		setView("conversation");
	}

	async function handleRemove(conversationId: ConversationId) {
		const removal = removeConversation({ conversationId });
		await (conversationId === openId ? replaceConversation(removal) : removal);
	}

	async function handleRemoveAll() {
		await stop();
		await replaceConversation(removeAllConversations({}));
	}

	if (!conversations)
		return (
			<div className="px-(--gutter)">
				<LoadingRegion label="Laster samtalene">
					<ListSkeleton className="border-0 bg-transparent" />
				</LoadingRegion>
			</div>
		);
	if (conversations.length === 0)
		return (
			<div className="px-(--gutter)">
				<EmptyState>Samtalene dine dukker opp her når du har stilt et spørsmål.</EmptyState>
			</div>
		);
	return (
		<>
			<ul className="min-h-0 flex-1 [scrollbar-width:thin] overflow-y-auto px-[calc(var(--gutter)-0.5rem)]">
				{conversations.map(({ _id, title, updatedAt }) => (
					<li key={_id} className="flex items-center gap-1">
						<Button
							variant="ghost"
							className="h-auto min-w-0 flex-1 flex-col items-start gap-0.5 px-2 py-2"
							onClick={() => showActionError(showConversation(_id))}
						>
							<span className="max-w-full truncate">{title}</span>
							<span className="text-xs font-normal text-muted-foreground">
								{formatOsloDate(updatedAt, "d. MMMM 'kl.' HH.mm")}
							</span>
						</Button>
						<ConfirmButton
							trigger={
								<Button variant="ghost" size="icon" aria-label={`Slett ${title}`}>
									<Trash2Icon />
								</Button>
							}
							title="Slette samtalen?"
							description="Den blir borte for godt."
							confirmLabel="Slett"
							isDestructive
							onConfirm={() => showActionError(handleRemove(_id))}
						/>
					</li>
				))}
			</ul>
			<ConfirmButton
				trigger={
					<Button variant="outline" className="mx-(--gutter)">
						Slett alle samtaler
					</Button>
				}
				title="Slette alle samtalene dine?"
				description="De blir borte for godt."
				confirmLabel="Slett alle"
				isDestructive
				onConfirm={() => showActionError(handleRemoveAll())}
			/>
		</>
	);
}
