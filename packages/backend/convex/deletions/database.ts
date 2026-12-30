import type {
	GenericTableInfo,
	NamedTableInfo,
	OrderedQuery,
	Query,
	QueryInitializer,
	TableNamesInDataModel,
} from "convex/server";
import type { DataModel, Id, TableNames } from "../_generated/dataModel";
import type { DatabaseReader, DatabaseWriter } from "../_generated/server";
import {
	type GuardedTable,
	NEVER_HARD_DELETED,
	SOFT_DELETED_TABLES,
	type SoftDeletedTable,
} from "./tables";

type HardDeletableTable = Exclude<TableNames, GuardedTable>;

export type GuardedDatabaseWriter = Omit<DatabaseWriter, "delete"> & {
	delete<Table extends HardDeletableTable>(id: Id<Table>): Promise<void>;
	delete<Table extends HardDeletableTable>(table: Table, id: Id<Table>): Promise<void>;
};

const unfiltered = new WeakMap<object, DatabaseReader | DatabaseWriter>();

function isSoftDeletedTable(table: string): table is SoftDeletedTable {
	return (SOFT_DELETED_TABLES as readonly string[]).includes(table);
}

function findTable<Table extends TableNames>(
	db: DatabaseReader,
	id: string,
	tables: readonly Table[],
): Table | undefined {
	return tables.find((table) => db.normalizeId(table, id) !== null);
}

function filterLiveRows<Info extends GenericTableInfo, Q extends OrderedQuery<Info>>(query: Q): Q {
	return query.filter((q) => q.eq(q.field("deletedAt"), undefined));
}

function wrapLiveQuery<Info extends GenericTableInfo>(
	source: QueryInitializer<Info>,
): QueryInitializer<Info> {
	const scanLiveRows = (): Query<Info> => filterLiveRows<Info, Query<Info>>(source.fullTableScan());
	const query: Omit<QueryInitializer<Info>, "filter"> & Pick<OrderedQuery<Info>, "filter"> = {
		fullTableScan: scanLiveRows,
		withIndex: (name, range) => filterLiveRows<Info, Query<Info>>(source.withIndex(name, range)),
		withSearchIndex: (name, search) =>
			filterLiveRows<Info, OrderedQuery<Info>>(source.withSearchIndex(name, search)),
		order: (order) => scanLiveRows().order(order),
		filter: (predicate) => scanLiveRows().filter(predicate) as never,
		paginate: (options) => scanLiveRows().paginate(options),
		collect: () => scanLiveRows().collect(),
		take: (count) => scanLiveRows().take(count),
		first: () => scanLiveRows().first(),
		unique: () => scanLiveRows().unique(),
		[Symbol.asyncIterator]: () => scanLiveRows()[Symbol.asyncIterator](),
	};
	return query as QueryInitializer<Info>;
}

function wrapLiveReader(db: DatabaseReader): DatabaseReader {
	const reader = {
		system: db.system,
		normalizeId: db.normalizeId.bind(db),
		query<Table extends TableNamesInDataModel<DataModel>>(
			table: Table,
		): QueryInitializer<NamedTableInfo<DataModel, Table>> {
			const source = db.query(table);
			return isSoftDeletedTable(table) ? wrapLiveQuery(source) : source;
		},
		async get(...args: [Id<TableNames>] | [TableNames, Id<TableNames>]) {
			const id = args.length === 2 ? args[1] : args[0];
			const row = args.length === 2 ? await db.get(args[0], args[1]) : await db.get(args[0]);
			const hidden =
				row !== null &&
				"deletedAt" in row &&
				row.deletedAt !== undefined &&
				findTable(db, id, SOFT_DELETED_TABLES) !== undefined;
			return hidden ? null : row;
		},
	};
	return reader as DatabaseReader;
}

export function guardDatabaseReader(db: DatabaseReader): DatabaseReader {
	const reader = wrapLiveReader(db);
	unfiltered.set(reader, db);
	return reader;
}

export function guardDatabaseWriter(db: DatabaseWriter): GuardedDatabaseWriter {
	const reader = wrapLiveReader(db);

	async function requireLive(id: string) {
		if (findTable(db, id, SOFT_DELETED_TABLES) === undefined) return;
		if ((await reader.get(id as Id<SoftDeletedTable>)) === null) {
			throw new Error(`Update on nonexistent document ID ${id}`);
		}
	}

	const writer = {
		...reader,
		vars: db.vars,
		insert: db.insert.bind(db),
		async patch(...args: [string, unknown] | [string, string, unknown]) {
			await requireLive(args.length === 3 ? args[1] : args[0]);
			await (db.patch as (...args: unknown[]) => Promise<void>)(...args);
		},
		async replace(...args: [string, unknown] | [string, string, unknown]) {
			await requireLive(args.length === 3 ? args[1] : args[0]);
			await (db.replace as (...args: unknown[]) => Promise<void>)(...args);
		},
		async delete(...args: [string] | [string, string]) {
			const id = args.length === 2 ? args[1] : args[0];
			const table = findTable(db, id, NEVER_HARD_DELETED);
			if (table !== undefined) {
				throw new Error(
					`Rows in ${table} must be deleted with softDelete() from deletions/softDelete.ts, or with purge() from deletions/database.ts for privacy and housekeeping.`,
				);
			}
			await db.delete(id as Id<TableNames>);
		},
	} as unknown as GuardedDatabaseWriter;
	unfiltered.set(writer, db);
	return writer;
}

export function withDeleted(ctx: { db: DatabaseReader }): DatabaseReader {
	return unfiltered.get(ctx.db) ?? ctx.db;
}

export async function purge(
	ctx: { db: GuardedDatabaseWriter },
	id: Id<GuardedTable>,
): Promise<void> {
	await getUnfilteredWriter(ctx).delete(id);
}

export function getUnfilteredWriter(ctx: { db: GuardedDatabaseWriter }): DatabaseWriter {
	return (unfiltered.get(ctx.db) ?? ctx.db) as DatabaseWriter;
}
