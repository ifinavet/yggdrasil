import { DAY_MS, MINUTE_MS } from "@workspace/shared/time";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { watchUntilPassed } from "./use-has-passed";

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

it("reports a moment that has already passed at once", () => {
	const onChange = vi.fn();
	watchUntilPassed(Date.now(), onChange);
	expect(onChange.mock.calls).toEqual([[true]]);
	expect(vi.getTimerCount()).toBe(0);
});

it("reports a moment further away than a timer can wait, exactly when it comes", () => {
	const onChange = vi.fn();
	watchUntilPassed(Date.now() + 60 * DAY_MS, onChange);
	vi.advanceTimersByTime(60 * DAY_MS - 1);
	expect(onChange).toHaveBeenLastCalledWith(false);
	vi.advanceTimersByTime(1);
	expect(onChange).toHaveBeenLastCalledWith(true);
});

it("stops watching when asked to", () => {
	const onChange = vi.fn();
	watchUntilPassed(Date.now() + MINUTE_MS, onChange)();
	vi.advanceTimersByTime(MINUTE_MS);
	expect(onChange.mock.calls).toEqual([[false]]);
});
