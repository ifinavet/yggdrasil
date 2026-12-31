import {
	buildMeetingDates,
	getHolidayName,
	meetingSettingsSchema,
	suggestDates,
} from "@workspace/shared/board-meetings";
import { describe, expect, it } from "vitest";

describe("getHolidayName", () => {
	it.each([
		["2027-01-01", "1. nyttårsdag"],
		["2027-03-20", undefined],
		["2027-03-21", "påskeuken"],
		["2027-03-28", "påskeuken"],
		["2027-03-29", "påskeuken"],
		["2027-03-30", undefined],
		["2027-05-01", "1. mai"],
		["2027-05-06", "Kristi himmelfartsdag"],
		["2027-05-16", "1. pinsedag"],
		["2027-05-17", "17. mai"],
		["2028-05-25", "Kristi himmelfartsdag"],
		["2028-06-05", "2. pinsedag"],
		["2027-12-22", undefined],
		["2027-12-23", "juleferien"],
		["2027-12-31", "juleferien"],
	])("%s is %s", (date, name) => {
		expect(getHolidayName(date)).toBe(name);
	});
});

describe("buildMeetingDates", () => {
	const spring = { firstDate: "2027-01-12", lastDate: "2027-05-18" };

	it.each([
		{ intervalWeeks: 1, count: 19 },
		{ intervalWeeks: 2, count: 10 },
		{ intervalWeeks: 4, count: 5 },
	])("every $intervalWeeks weeks gives $count meetings", ({ intervalWeeks, count }) => {
		const dates = buildMeetingDates({ ...spring, intervalWeeks });
		expect(dates).toHaveLength(count);
		expect(dates[0]).toBe("2027-01-12");
	});

	it("keeps the weekday across the change to summer time", () => {
		const dates = buildMeetingDates({ ...spring, intervalWeeks: 2 });
		expect(dates).toContain("2027-03-23");
		expect(dates).toContain("2027-04-06");
	});
});

describe("suggestDates", () => {
	const free = { today: "2027-01-08", meetingDates: [], findCollision: getHolidayName };

	it("offers a week before, a week after and the next day in date order", () => {
		expect(suggestDates("2027-02-09", free)).toEqual(["2027-02-02", "2027-02-10", "2027-02-16"]);
	});

	it("skips Easter, weekends and days close to other meetings", () => {
		const bookedDates = ["2027-03-09", "2027-04-06"];
		expect(suggestDates("2027-03-23", { ...free, meetingDates: bookedDates })).toEqual([
			"2027-03-16",
			"2027-03-30",
			"2027-03-31",
		]);
	});

	it("never offers today or earlier", () => {
		const options = suggestDates("2027-02-09", { ...free, today: "2027-02-09" });
		expect(options.every((date) => date > "2027-02-09")).toBe(true);
	});

	it("returns nothing when every day is closed", () => {
		expect(suggestDates("2027-02-09", { ...free, findCollision: () => "eksamen" })).toEqual([]);
	});
});

describe("meetingSettingsSchema", () => {
	const settings = {
		firstDate: "2027-01-12",
		lastDate: "2027-05-18",
		intervalWeeks: 2,
		time: "07:30",
		room: "Awk",
		noticeDays: 7,
		channel: { id: "C1", name: "styret" },
		template: { id: "D1", name: "Mal-styremøte" },
	};

	it("accepts the current routine", () => {
		expect(meetingSettingsSchema.safeParse(settings).success).toBe(true);
	});

	it.each([
		["firstDate", { firstDate: "2027-13-01" }],
		["firstDate", { firstDate: "2027-01-09" }],
		["lastDate", { lastDate: "2027-01-11" }],
		["lastDate", { lastDate: "2028-05-18" }],
		["intervalWeeks", { intervalWeeks: 0 }],
		["time", { time: "25:00" }],
		["room", { room: "  " }],
		["room", { room: "x".repeat(61) }],
		["noticeDays", { noticeDays: 400 }],
		["channel", { channel: { id: "", name: "" } }],
		["template", { template: { id: "", name: "" } }],
	])("refuses a wrong %s", (field, change) => {
		const result = meetingSettingsSchema.safeParse({ ...settings, ...change });
		expect(result.error?.issues.map(({ path }) => path.join("."))).toContain(field);
	});
});
