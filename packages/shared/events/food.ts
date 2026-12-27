export const FOOD_ITEMS = [
	"pizza",
	"sushi",
	"burritos",
	"taco",
	"wraps",
	"burger",
	"baguettes",
	"asian",
	"salad",
	"cake",
	"coffee_snacks",
	"banh_mi",
	"bagels",
	"poke_bowls",
	"tapas",
	"other",
] as const;
export type FoodItem = (typeof FOOD_ITEMS)[number];

export const FOOD_ITEM_LABELS: Record<FoodItem, string> = {
	pizza: "🍕 Pizza",
	sushi: "🍣 Sushi",
	burritos: "🌯 Burritos",
	taco: "🌮 Taco",
	wraps: "🥙 Wraps",
	burger: "🍔 Burger",
	baguettes: "🥖 Baguetter",
	asian: "🍜 Asiatisk",
	salad: "🥗 Salat",
	cake: "🍰 Kake",
	coffee_snacks: "☕ Kaffe og snacks",
	banh_mi: "🥪 Bánh mì",
	bagels: "🥯 Bagels",
	poke_bowls: "🥣 Pokebowls",
	tapas: "🫒 Tapas",
	other: "🍽️ Annet",
};

export const MAX_FOOD_NAME_LENGTH = 40;
