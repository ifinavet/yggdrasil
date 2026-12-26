import type { Attrs, Node } from "@tiptap/pm/model";
import type { Editor } from "@tiptap/react";

export const MAX_FILE_SIZE = 5 * 1024 * 1024;

export const isMarkInSchema = (markName: string, editor: Editor | null): boolean => {
	if (!editor?.schema) return false;
	return editor.schema.spec.marks.get(markName) !== undefined;
};

export const isNodeInSchema = (nodeName: string, editor: Editor | null): boolean => {
	if (!editor?.schema) return false;
	return editor.schema.spec.nodes.get(nodeName) !== undefined;
};

export function getActiveMarkAttrs(editor: Editor | null, markName: string): Attrs | null {
	if (!editor) return null;
	const { state } = editor;
	const marks = state.storedMarks || state.selection.$from.marks();
	const mark = marks.find((mark) => mark.type.name === markName);

	return mark?.attrs ?? null;
}

export function isEmptyNode(node?: Node | null): boolean {
	return !!node && node.content.size === 0;
}

export function cn(...classes: (string | boolean | undefined | null)[]): string {
	return classes.filter(Boolean).join(" ");
}

export function findNodePosition(props: {
	editor: Editor | null;
	node?: Node | null;
	nodePos?: number | null;
}): { pos: number; node: Node } | null {
	const { editor, node, nodePos } = props;

	if (!editor?.state?.doc) return null;

	const hasValidNode = node !== undefined && node !== null;
	const hasValidPos = nodePos !== undefined && nodePos !== null;

	if (!hasValidNode && !hasValidPos) {
		return null;
	}

	if (hasValidPos) {
		try {
			const nodeAtPos = editor.state.doc.nodeAt(nodePos);
			if (nodeAtPos) {
				return { pos: nodePos, node: nodeAtPos };
			}
		} catch (error) {
			console.error("Error checking node at position:", error);
			return null;
		}
	}

	let foundPos = -1;
	let foundNode: Node | null = null;

	editor.state.doc.descendants((currentNode, pos) => {
		if (currentNode === node) {
			foundPos = pos;
			foundNode = currentNode;
			return false;
		}
		return true;
	});

	return foundPos !== -1 && foundNode !== null ? { pos: foundPos, node: foundNode } : null;
}

export const handleImageUpload = async (
	file: File,
	onProgress?: (event: { progress: number }) => void,
	abortSignal?: AbortSignal,
): Promise<string> => {
	if (!file) {
		throw new Error("No file provided");
	}

	if (file.size > MAX_FILE_SIZE) {
		throw new Error(`File size exceeds maximum allowed (${MAX_FILE_SIZE / (1024 * 1024)}MB)`);
	}

	for (let progress = 0; progress <= 100; progress += 10) {
		if (abortSignal?.aborted) {
			throw new Error("Upload cancelled");
		}
		await new Promise((resolve) => setTimeout(resolve, 500));
		onProgress?.({ progress });
	}

	return "/images/placeholder-image.png";
};

export const convertFileToBase64 = (file: File, abortSignal?: AbortSignal): Promise<string> => {
	if (!file) {
		return Promise.reject(new Error("No file provided"));
	}

	return new Promise((resolve, reject) => {
		const reader = new FileReader();

		const abortHandler = () => {
			reader.abort();
			reject(new Error("Upload cancelled"));
		};

		if (abortSignal) {
			abortSignal.addEventListener("abort", abortHandler);
		}

		reader.onloadend = () => {
			if (abortSignal) {
				abortSignal.removeEventListener("abort", abortHandler);
			}

			if (typeof reader.result === "string") {
				resolve(reader.result);
			} else {
				reject(new Error("Failed to convert File to base64"));
			}
		};

		reader.onerror = (error) => reject(new Error(`File reading error: ${error}`));
		reader.readAsDataURL(file);
	});
};
