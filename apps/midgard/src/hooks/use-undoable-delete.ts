import { api } from "@workspace/backend/convex/api";
import { useUndoableDelete as useUndoToast } from "@workspace/ui/hooks/use-undoable-delete";
import { useMutation } from "convex/react";

export function useUndoableDelete() {
	return useUndoToast(useMutation(api.deletions.mutations.undo));
}
