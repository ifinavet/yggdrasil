import { useCallback, useLayoutEffect, useState } from "react";

export type StoredValue<T> = Readonly<{
	key: string;
	fallback: T;
	parse: (entry: string) => T;
	serialize: (value: T) => string;
}>;

function readStoredValue<T>({ key, fallback, parse }: StoredValue<T>) {
	try {
		const entry = localStorage.getItem(key);
		return entry === null ? fallback : parse(entry);
	} catch {
		return fallback;
	}
}

export function useStoredState<T>(storedValue: StoredValue<T>) {
	const [value, setValue] = useState(storedValue.fallback);
	useLayoutEffect(() => setValue(readStoredValue(storedValue)), [storedValue]);

	const saveValue = useCallback(
		(next: T) => {
			setValue(next);
			try {
				localStorage.setItem(storedValue.key, storedValue.serialize(next));
			} catch {}
		},
		[storedValue],
	);

	return [value, saveValue] as const;
}
