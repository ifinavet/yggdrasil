const BOKMAL =
	"alle alt andre at av bare ble bli blir da de deg dem den denne der dere deres det dette din disse du eller en enn er et etter for fordi fra få får før gjør ha hadde han har hennes her hos hun hva hvem hver hvilke hvilken hvilket hvis hvor hvordan hvorfor ikke ingen inn jeg kan kunne man med meg mer mot må ned noe noen når og også om opp oss over på seg selv sin skal skulle slik som så til under ut uten var ved vi vil ville vår være vært";

const NYNORSK =
	"berre blei dei dykk eg ein eit eitt fleire frå gjer hjå ikkje korleis kva kvar kven kvifor me medan mykje noko nokon nokre vart vere vore";

const ENGLISH =
	"about all also an and any are been but can could did does each from had has have he his how if in into its more my of on or our she should so some than that the their them then there these they this those to was we were what when where which who why will with would you your";

export const STOP_WORDS = new Set([BOKMAL, NYNORSK, ENGLISH].flatMap((words) => words.split(" ")));
