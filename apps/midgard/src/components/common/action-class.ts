const BASE =
	"rounded-xl text-lg text-balance whitespace-normal text-primary-foreground hover:cursor-pointer";

export const actionClass = {
	go: `${BASE} bg-go hover:bg-go-strong w-3/4 px-6 py-8 text-center font-semibold md:w-1/2`,
	caution: `${BASE} bg-caution hover:bg-caution h-auto w-3/4 py-8 hover:brightness-90`,
	inverse: `${BASE} bg-inverse hover:bg-inverse/90 w-3/4 py-8 text-center`,
	edit: `${BASE} bg-edit text-edit-foreground hover:bg-edit w-3/4 py-8 opacity-100! hover:brightness-90 md:w-1/2`,
	external: `${BASE} bg-external hover:bg-external h-auto w-4/5 py-4 text-center hover:brightness-90 sm:w-3/5 sm:py-6`,
	idle: `${BASE} bg-idle hover:bg-idle h-auto w-3/4 disabled:opacity-100 sm:py-6 md:py-8`,
};
