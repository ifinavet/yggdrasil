import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const merge = extendTailwindMerge({ extend: { theme: { text: ["caption"] } } });

export function cn(...inputs: ClassValue[]) {
	return merge(clsx(inputs));
}
