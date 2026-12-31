// @vitest-environment jsdom
import { DAY_MS } from "@workspace/shared/time";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePeriodRefresh } from "./use-period-refresh";

const now = Date.UTC(2026, 7, 1);
let container: HTMLDivElement;
let root: Root;

function Clock({ period }: Readonly<{ period: Parameters<typeof usePeriodRefresh>[0] }>) {
	const [currentTime, setCurrentTime] = useState(() => Date.now());
	usePeriodRefresh(period, currentTime, setCurrentTime);
	return <time>{(currentTime - now) / DAY_MS}</time>;
}

const render = (startDay: number, endDay: number) => {
	const period = {
		applicationStartAt: now + startDay * DAY_MS,
		applicationEndAt: now + endDay * DAY_MS - 1,
	};
	act(() => root.render(<Clock period={period} />));
};
const advanceDays = (days: number) => {
	for (let day = 0; day < days; day++)
		act(() => {
			vi.advanceTimersByTime(DAY_MS);
		});
};

beforeEach(() => {
	Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
	vi.useFakeTimers({ now });
	container = document.body.appendChild(document.createElement("div"));
	root = createRoot(container);
});

afterEach(() => {
	act(() => root.unmount());
	container.remove();
	vi.useRealTimers();
});

describe("usePeriodRefresh", () => {
	it("start and end", () => {
		render(2, 5);
		advanceDays(1);
		expect(container.textContent).toBe("0");
		advanceDays(1);
		expect(container.textContent).toBe("2");
		advanceDays(2);
		expect(container.textContent).toBe("2");
		advanceDays(1);
		expect(container.textContent).toBe("5");
		expect(vi.getTimerCount()).toBe(0);
	});

	it("start further away than the longest timer", () => {
		render(60, 70);
		act(() => {
			vi.advanceTimersToNextTimer();
		});
		expect(Date.now() - now).toBe(2_147_483_647);
		advanceDays(36);
		expect(Number(container.textContent)).toBeGreaterThanOrEqual(60);
	});

	it("no period or period in the past", () => {
		act(() => root.render(<Clock period={null} />));
		expect(vi.getTimerCount()).toBe(0);
		render(-5, -2);
		expect(vi.getTimerCount()).toBe(0);
	});
});
