import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { type AddressInfo, createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import {
	type FunctionArgs,
	type FunctionReference,
	type FunctionReturnType,
	type FunctionType,
	getFunctionName,
} from "convex/server";

const HOST = "127.0.0.1";
const INSTANCE_NAME = "search-measurement";
const SIGN_IN_PLACEHOLDER = "https://sign-in.invalid";
const IS_WINDOWS = process.platform === "win32";
const CACHE = IS_WINDOWS
	? (process.env.LOCALAPPDATA ?? join(homedir(), "AppData/Local"))
	: join(homedir(), ".cache");
const BINARIES = join(CACHE, "convex/binaries");
const BINARY_NAME = IS_WINDOWS ? "convex-local-backend.exe" : "convex-local-backend";
const PACKAGE_ROOT = join(import.meta.dirname, "../..");
const SLOW_MACHINE_LIMITS = {
	ISOLATE_ANALYZE_USER_TIMEOUT_SECONDS: "60",
	DATABASE_UDF_USER_TIMEOUT_SECONDS: "60",
};
const START_ATTEMPTS = 300;
const START_INTERVAL_MS = 200;

const runFile = promisify(execFile);

async function findBinary() {
	const versions = await readdir(BINARIES).catch(() => []);
	const newest = versions.sort().at(-1);
	if (!newest)
		throw new Error(
			`Found no local Convex backend in ${BINARIES}. The Convex CLI downloads it the first time a local deployment starts.`,
		);
	return join(BINARIES, newest, BINARY_NAME);
}

async function findFreePorts(count: number) {
	const servers = Array.from({ length: count }, () => createServer().listen(0, HOST));
	await Promise.all(servers.map((server) => once(server, "listening")));
	const ports = servers.map((server) => (server.address() as AddressInfo).port);
	await Promise.all(
		servers.map((server) => {
			server.close();
			return once(server, "close");
		}),
	);
	return ports;
}

async function awaitServer(url: string) {
	for (let attempt = 0; attempt < START_ATTEMPTS; attempt++) {
		const response = await fetch(`${url}/instance_name`).catch(() => null);
		if (response?.ok && (await response.text()) === INSTANCE_NAME) return;
		await new Promise((resolve) => setTimeout(resolve, START_INTERVAL_MS));
	}
	throw new Error("The local Convex backend did not start.");
}

export type LocalBackend = Awaited<ReturnType<typeof startLocalBackend>>;

export async function startLocalBackend() {
	const binary = await findBinary();
	const directory = await mkdtemp(join(tmpdir(), "convex-search-"));
	const storage = join(directory, "storage");
	const envFile = join(directory, "deployment.env");
	const secret = randomBytes(32).toString("hex");
	const identity = ["--instance-name", INSTANCE_NAME, "--instance-secret", secret];
	const [port, sitePort] = await findFreePorts(2);
	const url = `http://${HOST}:${port}`;
	const { stdout } = await runFile(binary, ["keygen", "admin-key", ...identity]);
	const adminKey = stdout.trim();
	await mkdir(storage);
	await writeFile(
		envFile,
		`CONVEX_SELF_HOSTED_URL=${url}\nCONVEX_SELF_HOSTED_ADMIN_KEY=${adminKey}\n`,
		{ mode: 0o600 },
	);

	const cleanEnvironment = Object.fromEntries(
		Object.entries(process.env).filter(([name]) => !name.startsWith("CONVEX_")),
	);
	const server = spawn(
		binary,
		[
			`--interface=${HOST}`,
			`--port=${port}`,
			`--site-proxy-port=${sitePort}`,
			...identity,
			`--local-storage=${storage}`,
			"--disable-beacon",
			join(directory, "data.sqlite3"),
		],
		{ stdio: "ignore", env: { ...cleanEnvironment, ...SLOW_MACHINE_LIMITS } },
	);

	async function stop() {
		if (server.exitCode === null && server.kill()) await once(server, "exit");
		await rm(directory, { recursive: true, force: true });
	}

	const runCli = (...args: string[]) =>
		runFile(process.execPath, ["node_modules/convex/bin/main.js", ...args, "--env-file", envFile], {
			cwd: PACKAGE_ROOT,
			env: cleanEnvironment,
		});

	async function importTable(table: string, rows: readonly object[]) {
		const file = join(directory, `${table}.json`);
		await writeFile(file, JSON.stringify(rows));
		await runCli("import", "--table", table, "--format", "jsonArray", "--yes", file);
	}

	async function callFunction<Reference extends FunctionReference<FunctionType, "internal">>(
		reference: Reference,
		args: FunctionArgs<Reference>,
	): Promise<FunctionReturnType<Reference>> {
		const response = await fetch(`${url}/api/function`, {
			method: "POST",
			headers: { Authorization: `Convex ${adminKey}`, "Content-Type": "application/json" },
			body: JSON.stringify({ path: getFunctionName(reference), args, format: "json" }),
		});
		const reply = await response.json();
		if (reply.status !== "success") throw new Error(JSON.stringify(reply));
		return reply.value;
	}

	async function deploy() {
		await awaitServer(url);
		await runCli("env", "set", "CLERK_FRONTEND_API_URL", SIGN_IN_PLACEHOLDER);
		await runCli("deploy", "--yes", "--codegen", "disable", "--typecheck", "disable");
	}

	return { callFunction, deploy, importTable, stop };
}
