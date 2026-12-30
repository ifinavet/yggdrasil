"use client";

import { featureFlags, type GatedFeature } from "@workspace/shared/feature-flags";
import { useFeatureEnabled } from "@workspace/ui/hooks/use-feature-enabled";
import { useHydrated } from "@workspace/ui/hooks/use-hydrated";
import type { ReactNode } from "react";

export function FeatureGate({
	feature,
	children,
	fallback = null,
}: Readonly<{ feature: GatedFeature; children: ReactNode; fallback?: ReactNode }>) {
	const enabled = useFeatureEnabled(feature);
	const hydrated = useHydrated();

	if (featureFlags[feature].uiEnabled) return children;
	if (!hydrated) return null;
	return enabled ? children : fallback;
}
