export type FormField<T> = Readonly<{
	name: string;
	state: { value: T; meta: { errors: readonly unknown[] } };
	handleBlur: () => void;
	handleChange: (updater: T | ((current: T) => T)) => void;
}>;
