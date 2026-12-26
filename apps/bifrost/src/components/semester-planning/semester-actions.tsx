"use client";

import { createContext, type ReactNode, useContext } from "react";
import { createPortal } from "react-dom";

export const SemesterActionsSlot = createContext<HTMLElement | null>(null);

export function SemesterActions({ children }: Readonly<{ children: ReactNode }>) {
	const slot = useContext(SemesterActionsSlot);
	return slot ? createPortal(children, slot) : null;
}
