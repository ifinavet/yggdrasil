import Papa from "papaparse";

export const parseCsv = (text: string) => Papa.parse<string[]>(text, { skipEmptyLines: true }).data;
