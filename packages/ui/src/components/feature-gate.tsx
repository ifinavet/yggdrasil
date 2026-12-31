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
	const isEnabled = useFeatureEnabled(feature);
	const isHydrated = useHydrated();

	if (featureFlags[feature].uiEnabled) return children;
	if (!isHydrated) return null;
	return isEnabled ? children : fallback;
}
