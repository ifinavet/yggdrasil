import { describe, expect, it } from "vitest";
import { folderNames, getFolderDetails } from "@/constants/resource-constants";
import { buildSheets, createFolderArt } from "./folder-art";

const PATH = /^(?:[MLCZ]|-?\d+(?:\.\d)?|,)+$/;
const newFolders = ["Annet", "Turer", "Æresmedlemmer", "🎉", "constructor", "", "Å".repeat(200)];

describe("getFolderDetails", () => {
	it("gives every known folder its own color and wave", () => {
		const arts = folderNames.map((name) => getFolderDetails(name).art);
		expect(new Set(arts.map(({ hue }) => hue)).size).toBe(folderNames.length);
		expect(new Set(arts.map(({ wave }) => wave)).size).toBe(folderNames.length);
	});

	it.each(newFolders)("gives the new folder %j a color no known folder has", (name) => {
		const { art } = getFolderDetails(name);
		expect(art).toEqual(createFolderArt(name));
		const distances = folderNames.map((folderName) => {
			const distance = Math.abs(getFolderDetails(folderName).art.hue - art.hue);
			return Math.min(distance, 360 - distance);
		});
		expect(Math.min(...distances)).toBeGreaterThanOrEqual(25);
	});

	it("spreads new folders over every spare color and wave", () => {
		const arts = Array.from({ length: 200 }, (_, index) => createFolderArt(`Mappe ${index}`));
		expect(new Set(arts.map(({ hue, wave }) => `${hue} ${wave}`)).size).toBe(32);
	});
});

describe("buildSheets", () => {
	it.each([...folderNames, ...newFolders])("draws valid paths for %j", (name) => {
		const { wave } = getFolderDetails(name).art;
		for (let index = 0; index < 50; index++) {
			for (const { layers, threads, edges } of buildSheets(wave, `${name}${index}`)) {
				for (const path of [...layers, threads, edges]) expect(path).toMatch(PATH);
			}
		}
	});

	it("repeats the same picture for the same seed and varies it between seeds", () => {
		expect(buildSheets("arch", "a")).toEqual(buildSheets("arch", "a"));
		expect(buildSheets("arch", "a")).not.toEqual(buildSheets("arch", "b"));
	});
});
