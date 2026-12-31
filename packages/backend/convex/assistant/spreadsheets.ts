"use node";

import { parseCsv } from "@workspace/shared/files/csv";
import { formatDay } from "@workspace/shared/time";
import readSpreadsheet, { type CellValue } from "read-excel-file/universal-single-thread";
import { removePasswordCells } from "../lib/redaction";
import {
	ALLOWED_COLUMNS,
	isExcludedName,
	isReadInFull,
	KEY_COLUMNS,
	UNNAMED_RESPONSIBLE_COLUMN,
} from "./scope";

function formatCell(cell: CellValue | null) {
	if (cell === null) return "";
	if (typeof cell === "boolean") return cell ? "ja" : "nei";
	if (typeof cell === "number") return String(Math.round(cell * 100) / 100);
	if (cell instanceof Date) return formatDay(cell.toISOString().slice(0, 10), "numeric");
	return String(cell).replaceAll(/\s+/g, " ").trim();
}

const formatRow = (cells: readonly string[]) =>
	cells
		.slice(
			0,
			cells.reduce((end, cell, index) => (cell ? index + 1 : end), 0),
		)
		.join(" | ");

function countAnswers(answers: readonly string[]) {
	const counts = new Map<string, number>();
	for (const answer of answers) counts.set(answer, (counts.get(answer) ?? 0) + 1);
	const parts = [...counts].map(([answer, count]) => `${answer || "tomt"}: ${count}`);
	return `Svar, antall: ${parts.join(", ")}`;
}

const findKeyColumn = (row: readonly string[]) =>
	KEY_COLUMNS.find((column) => row.includes(column));

function readAllowedColumns(rows: readonly string[][]) {
	const start = rows.findIndex(
		(row) => findKeyColumn(row) && row.filter((cell) => ALLOWED_COLUMNS.has(cell)).length > 1,
	);
	const header = rows[start];
	if (!header) return [];
	const key = header.indexOf(findKeyColumn(header) ?? "");
	const answer = header.indexOf("Svar");
	const body = rows.slice(start + 1).filter((row) => row[key]);
	const names = header.map((name) => (name === UNNAMED_RESPONSIBLE_COLUMN ? "Ansvarlig" : name));
	const lines = [names, ...body].map((row) =>
		formatRow(row.filter((_, index) => ALLOWED_COLUMNS.has(header[index] ?? ""))),
	);
	return answer < 0 ? lines : [countAnswers(body.map((row) => row[answer] ?? "")), ...lines];
}

type Sheet = Readonly<{ sheet: string; data: (CellValue | null)[][] }>;
type ReadRows = (rows: readonly string[][]) => string[];

const readAllColumns: ReadRows = (rows) => rows.map(formatRow);

const formatSheets = (sheets: readonly Sheet[], readRows: ReadRows) =>
	sheets
		.map(({ sheet, data }) => ({
			sheet,
			lines: readRows(removePasswordCells(data.map((row) => row.map(formatCell)))).filter(Boolean),
		}))
		.filter(({ lines }) => lines.length > 0)
		.map(({ sheet, lines }) => `## ${sheet}\n${lines.join("\n")}`)
		.join("\n\n");

export async function readSpreadsheetText(title: string, file: ArrayBuffer) {
	const sheets = await readSpreadsheet(file);
	return formatSheets(
		sheets.filter(({ sheet }) => !isExcludedName(sheet)),
		isReadInFull(title) ? readAllColumns : readAllowedColumns,
	);
}

export const readAllSpreadsheetText = async (file: ArrayBuffer) =>
	formatSheets(await readSpreadsheet(file), readAllColumns);

export const readCsvText = (text: string) =>
	readAllColumns(removePasswordCells(parseCsv(text).map((row) => row.map(formatCell)))).join("\n");
