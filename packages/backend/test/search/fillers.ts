export type Topic = readonly [
	title: string,
	backgrounds: readonly string[],
	decisions: readonly string[],
];

export const BOARD_TOPICS: readonly Topic[] = [
	[
		"Økonomistatus",
		[
			"Økonomiansvarlig gikk gjennom regnskapet så langt. Inntektene ligger {antall} prosent over budsjett, og {antall} fakturaer er ikke betalt.",
			"Vi har brukt mindre enn planlagt på arrangementer. Sparekontoen er uendret siden forrige møte.",
		],
		[
			"Styret tar statusen til etterretning.",
			"Økonomiansvarlig purrer på ubetalte fakturaer før uke {uke}.",
		],
	],
	[
		"Kaffe på kontoret",
		[
			"Kaffen tar slutt midt i uka. Vi bruker nå {kr} kroner i måneden.",
			"Kaffemaskinen lekker, og service koster nesten like mye som en ny.",
		],
		[
			"Kaffebudsjettet settes til {kr} kroner i semesteret.",
			"Kontoransvarlig kjøper ny kaffemaskin for inntil {kr} kroner.",
		],
	],
	[
		"Hyttetur",
		[
			"Sosialansvarlig har funnet to hytter med plass til {antall}. Den ene ligger nær toget.",
			"Det er vanskelig å finne en helg som passer for alle. Hyttetur i eksamensperioden er uaktuelt.",
		],
		[
			"Hytta bestilles til uke {uke}. Egenandelen settes til {kr} kroner.",
			"Sosialgruppa sender ut en avstemning om dato.",
		],
	],
	[
		"Ny skriver",
		[
			"Skriveren på kontoret har stått med feilmelding i {antall} uker.",
			"Vi skriver ut lite, men trenger skriver til navnelapper og skilt.",
		],
		[
			"Styret kjøper ny skriver for inntil {kr} kroner.",
			"Vi bruker skriveren til instituttet inntil videre.",
		],
	],
	[
		"Sofaen på kontoret",
		[
			"Sofaen er slitt og lukter. En ansatt på instituttet gir bort en som er nesten ny.",
			"Kontoret er trangt, og sofaen tar mye plass.",
		],
		["Vi henter sofaen i uke {uke}.", "Kontoransvarlig måler opp og kommer med et forslag."],
	],
	[
		"Opptak av nye interne",
		[
			"Vi fikk {antall} søknader. Flest ønsker seg til bedriftsgruppa.",
			"Intervjuene tok lengre tid enn planlagt, og flere kandidater fikk svar for sent.",
		],
		[
			"Opptaket åpner i uke {uke} og er åpent i to uker.",
			"Hver gruppe stiller med to intervjuere.",
		],
	],
	[
		"Karrieredag",
		[
			"{antall} bedrifter har meldt seg på karrieredagen. Vestibylen er reservert.",
			"Karrieredagen krever flere frivillige enn i fjor, særlig til rigging.",
		],
		["Alle interne setter av dagen i uke {uke}.", "Prosjektgruppa får et budsjett på {kr} kroner."],
	],
	[
		"Bedriftspresentasjoner",
		[
			"Bedriftsansvarlig meldte at {antall} presentasjoner er avtalt. To bedrifter venter på svar om dato.",
			"Flere bedrifter ønsker samme uke. Vi klarer ikke mer enn to kvelder i uka.",
		],
		[
			"Vi holder høyst to presentasjoner i uka.",
			"Bedriftsansvarlig fordeler datoene og svarer bedriftene.",
		],
	],
	[
		"T-skjorter til semesterstart",
		[
			"T-skjortene fra i fjor er i feil størrelser. Det ligger {antall} igjen i esker.",
			"Trykkeriet trenger endelig bestilling i god tid.",
		],
		[
			"Vi bestiller {antall} nye t-skjorter til semesterstart.",
			"Mediegruppa lager nytt trykk innen uke {uke}.",
		],
	],
	[
		"Nettsiden",
		[
			"Webgruppa viste den nye forsiden. Arrangementer ligger nå øverst.",
			"Nettsiden var nede i {antall} minutter forrige uke. Årsaken var et utløpt sertifikat.",
		],
		["Den nye forsiden legges ut i uke {uke}.", "Webgruppa setter opp varsling ved nedetid."],
	],
	[
		"Vaffelsalg",
		[
			"Vaffelsalget gikk med {kr} kroner i overskudd. Køen var lang i lunsjen.",
			"Vi har for få vaffeljern, og sikringen gikk to ganger.",
		],
		["Vi selger vafler annenhver onsdag.", "Sosialansvarlig kjøper to vaffeljern."],
	],
	[
		"Sommerfest",
		[
			"Forslaget er å grille i parken med de andre foreningene.",
			"I fjor kom {antall} til sommerfesten. Maten holdt akkurat.",
		],
		[
			"Sommerfesten holdes i uke {uke} med en ramme på {kr} kroner.",
			"Sosialgruppa spør to andre linjeforeninger om å bli med.",
		],
	],
	[
		"Quizkveld",
		[
			"Quizen samlet {antall} lag. Spørsmålene var for vanskelige.",
			"Vi mangler mikrofon til quizmasteren.",
		],
		[
			"Neste quiz er i uke {uke}.",
			"Mediegruppa lager spørsmålene, og sosialgruppa står for premier.",
		],
	],
	[
		"Podkast",
		[
			"To interne vil starte en podkast om studiehverdagen.",
			"Utstyret koster rundt {kr} kroner, og noe kan lånes av instituttet.",
		],
		[
			"De lager en prøveepisode før styret tar stilling til utstyr.",
			"Saken utsettes til neste møte.",
		],
	],
	[
		"Mentorordning",
		[
			"{antall} studenter har meldt interesse for mentorordningen. Vi mangler mentorer.",
			"Mentorene ønsker faste temaer for samtalene.",
		],
		["Bedriftsgruppa spør tidligere interne om å være mentor.", "Ordningen starter i uke {uke}."],
	],
	[
		"Møteplan",
		[
			"Flere har forelesning på onsdager. Tirsdag passer bedre for de fleste.",
			"Møtene har vart for lenge. Halvparten av tiden går til orienteringer.",
		],
		["Styremøtene flyttes til tirsdager klokka 16.", "Orienteringer sendes skriftlig dagen før."],
	],
	[
		"Samarbeid med andre linjeforeninger",
		[
			"En annen linjeforening ønsker å holde et felles arrangement om informasjonssikkerhet.",
			"Vi delte kostnadene likt sist, og det fungerte godt.",
		],
		["Vi sier ja og deler kostnadene likt.", "Nestleder tar kontakt og avtaler et møte."],
	],
	[
		"Brettspill",
		[
			"Tre brettspill mangler brikker. Det er ønske om flere spill på engelsk.",
			"Brettspillkveldene er godt besøkt av internasjonale studenter.",
		],
		[
			"Sosialgruppa kjøper spill for inntil {kr} kroner.",
			"Vi holder brettspillkveld den første torsdagen i måneden.",
		],
	],
	[
		"Konferanse for studentforeninger",
		[
			"Vi er invitert til en samling for studentforeninger i Trondheim.",
			"Tre fra styret var med i fjor og lærte mye om rekruttering.",
		],
		["Leder og nestleder deltar.", "Vi takker nei i år på grunn av eksamen."],
	],
	[
		"Nyhetsbrev",
		[
			"Nyhetsbrevet åpnes av {antall} prosent. Lange brev leses i liten grad.",
			"Det er uklart hvem som skriver nyhetsbrevet når medieansvarlig er borte.",
		],
		["Nyhetsbrevet sendes den første mandagen i måneden.", "Mediegruppa lager en kortere mal."],
	],
	[
		"Lyd og bilde i auditoriet",
		[
			"Mikrofonen i auditoriet virket ikke under forrige presentasjon.",
			"Projektoren i det store auditoriet er byttet av instituttet, og fjernkontrollen mangler.",
		],
		["Arrangementsansvarlig tester utstyret dagen før.", "Vi melder feilen til driftsavdelingen."],
	],
	[
		"Kjøleskapet",
		[
			"Noen har glemt matbokser i kjøleskapet siden sist semester.",
			"Kjøleskapet er for lite når vi har brus til arrangementer.",
		],
		[
			"Kontoransvarlig vasker kjøleskapet hver fredag.",
			"Vi ser etter et brukt kjøleskap for inntil {kr} kroner.",
		],
	],
	[
		"Fagkveld",
		[
			"Faglig utvalg vil holde en kveld om åpen kildekode.",
			"Oppmøtet på fagkvelder har økt til {antall}.",
		],
		["Fagkvelden holdes i uke {uke}.", "Faglig utvalg får {kr} kroner til mat."],
	],
	[
		"Internundersøkelse",
		[
			"{antall} interne svarte på undersøkelsen. De fleste trives, men mange ønsker tydeligere oppgaver.",
			"Undersøkelsen viser at nye interne savner mer sosialt på tvers av gruppene.",
		],
		[
			"Gruppelederne går gjennom resultatene med gruppene sine.",
			"Vi gjentar undersøkelsen neste semester.",
		],
	],
	[
		"Banner og rollup",
		[
			"Rolluppen har fått en rift, og logoen er den gamle.",
			"Banneret brukes på karrieredagen og ved semesterstart.",
		],
		["Mediegruppa bestiller ny rollup for {kr} kroner.", "Banneret repareres."],
	],
	[
		"Fotballturnering",
		[
			"Foreningen stiller lag i turneringen til studentidretten.",
			"Vi mangler drakter til {antall} spillere.",
		],
		["Vi dekker påmeldingsavgiften på {kr} kroner.", "Laget trener på torsdager."],
	],
	[
		"Budsjett for neste semester",
		[
			"Gruppene har sendt inn ønsker for til sammen {kr} kroner.",
			"Budsjettet bygger på {antall} bedriftspresentasjoner.",
		],
		["Budsjettet vedtas.", "Økonomiansvarlig reviderer budsjettet til neste møte."],
	],
	[
		"Lagring av dokumenter",
		[
			"Dokumentene ligger spredt i mange mapper, og flere har samme navn.",
			"Noen filer eies av tidligere interne.",
		],
		[
			"Hver gruppe rydder i sin egen mappe innen uke {uke}.",
			"Webgruppa flytter eierskapet til fellesområdet.",
		],
	],
	[
		"Semesterstart",
		[
			"Vi skal stå på stand under semesterstart i {antall} timer hver dag.",
			"Nye studenter spør mest om hvordan man blir intern.",
		],
		["Alle grupper stiller med to personer.", "Standen settes opp i vestibylen i uke {uke}."],
	],
	[
		"Bærekraft",
		["Det kastes mye mat etter arrangementene.", "Vi bruker fortsatt engangskopper på kontoret."],
		[
			"Vi bestiller mat til {antall} prosent av de påmeldte.",
			"Kontoret får kopper som kan vaskes.",
		],
	],
];

export const NYNORSK_TOPICS: readonly Topic[] = [
	[
		"Økonomi",
		[
			"Økonomiansvarleg orienterte om rekneskapen. Det står att {kr} kroner på budsjettet for hausten.",
			"Vi har fått inn meir enn venta frå bedriftene.",
		],
		["Styret tek saka til orientering.", "Budsjettet blir endra til neste møte."],
	],
	[
		"Haustfest",
		[
			"Sosialgruppa ønskjer å halde ein haustfest med mat og musikk.",
			"I fjor kom det {antall} studentar.",
		],
		["Festen blir halden i veke {uke}.", "Ramma er {kr} kroner."],
	],
	[
		"Kontoret",
		[
			"Det er for lite plass på kontoret når alle et lunsj samtidig.",
			"Fleire ønskjer seg ein ny sofa.",
		],
		["Kontoransvarleg lagar eit framlegg.", "Vi kjøper to nye bord for {kr} kroner."],
	],
	[
		"Nye medlemer",
		[
			"Det er kome inn {antall} søknader. Intervjua startar neste veke.",
			"Mange søkjarar spør kva gruppene gjer.",
		],
		["Kvar gruppe skriv ein kort tekst om seg sjølv.", "Alle søkjarar får svar i veke {uke}."],
	],
	[
		"Møtetider",
		["Onsdagane passar dårleg for fleire i styret.", "Møta varer for lenge."],
		["Styremøta blir flytte til tysdagar.", "Kvar sak får høgst ti minutt."],
	],
	[
		"Heimesida",
		["Webgruppa har laga ei ny framside.", "Teksten om oss er gammal."],
		["Den nye framsida blir lagd ut i veke {uke}.", "Mediegruppa skriv ny tekst."],
	],
];

export const ENGLISH_TOPICS: readonly Topic[] = [
	[
		"International students",
		[
			"Several exchange students would like to join but cannot read the minutes.",
			"About {antall} international students came to the last board game night.",
		],
		[
			"Event texts will be written in both languages.",
			"The media team translates the front page by week {uke}.",
		],
	],
	[
		"Budget update",
		[
			"We have spent {kr} kroner less than planned this semester.",
			"Two invoices are still unpaid.",
		],
		["The board takes note of the update.", "The treasurer sends reminders this week."],
	],
	[
		"Hackathon",
		[
			"Two companies want to co-host a hackathon in the spring.",
			"Last time {antall} students took part.",
		],
		["We go ahead with a budget of {kr} kroner.", "The academic team contacts both companies."],
	],
	[
		"Office equipment",
		[
			"The coffee machine is broken again and the printer needs toner.",
			"The sofa has to be replaced.",
		],
		[
			"The office manager buys what is needed for up to {kr} kroner.",
			"We look for used furniture first.",
		],
	],
	[
		"Volunteers",
		["We need {antall} volunteers for the career day.", "Few people sign up for early shifts."],
		["Each team provides two volunteers.", "Volunteers get a free lunch."],
	],
];

export const ASSEMBLY_TOPICS: readonly Topic[] = [
	[
		"Godkjenning av innkalling og dagsorden",
		["Innkallingen ble sendt ut {antall} dager før møtet. Det kom ingen merknader."],
		["Innkalling og dagsorden ble godkjent."],
	],
	[
		"Valg av ordstyrer og referent",
		["Styret foreslo ordstyrer og referent. Salen hadde ingen andre forslag."],
		["Forslaget ble vedtatt ved akklamasjon."],
	],
	[
		"Årsberetning",
		[
			"Leder la fram årsberetningen. Foreningen har holdt {antall} arrangementer og fått flere samarbeidspartnere.",
			"Årsberetningen beskrev opptak, bedriftspresentasjoner og sosiale tiltak. Det kom spørsmål om oppmøte.",
		],
		["Årsberetningen ble tatt til etterretning."],
	],
	[
		"Regnskap",
		[
			"Regnskapet viste et overskudd på {kr} kroner. Salen spurte om utgiftene til mat.",
			"Regnskapet viste et lite underskudd som skyldes dyrere leie av utstyr.",
		],
		["Regnskapet ble godkjent med {antall} stemmer."],
	],
	[
		"Budsjett",
		["Økonomiansvarlig la fram budsjettet for neste år. Den største posten er arrangementer."],
		["Budsjettet ble godkjent."],
	],
	[
		"Valg av nytt styre",
		[
			"Valgkomiteen presenterte innstillingen. Det kom ett benkeforslag til vervet som nestleder.",
			"Alle kandidatene holdt en kort tale på to minutter.",
		],
		["Valgkomiteens innstilling ble valgt med {antall} stemmer."],
	],
	[
		"Navn på linjeforeningens maskot",
		["Tre navn ble foreslått. Diskusjonen var lang og munter."],
		["Avgjørelsen ble utsatt til neste generalforsamling."],
	],
	[
		"Innkomne forslag om lokaler",
		["Et medlem ønsket at foreningen arbeider for et større kontor."],
		["Styret følger opp med instituttet."],
	],
];

export const COMPANY_NAMES = [
	"Fjordkvist Data",
	"Granittbro Consulting",
	"Nordlyktan Systemer",
	"Bølgesprang",
	"Elvemel Teknologi",
	"Havrefjell Analyse",
	"Kvistholm Digital",
	"Lyngvarde",
	"Morildkode",
	"Rimfaks Programvare",
	"Skoddeheim",
	"Steinrøys Sikkerhet",
	"Trostevik Labs",
	"Ulvesund Finans",
	"Vindharpe",
	"Østavind Robotikk",
];

export const COMPANY_TEMPLATES = [
	{
		folder: "Møter",
		title: "Møtenotat {bedrift}",
		text: "Møte med {bedrift} på video, {antall} minutter.\n\nDe ønsker å møte studenter på master og vil gjerne ha en presentasjon med mat. De har fast kontaktperson i rekruttering.\n\nAvtalt:\n- Vi sender tilbud med pris innen fredag.\n- De velger dato i uke {uke}.\n- Vi booker rom og skriver tekst til nettsiden.",
	},
	{
		folder: "Evalueringer",
		title: "Evaluering {bedrift}",
		text: "Det kom {antall} studenter, og {bedrift} var fornøyd med oppmøtet.\n\nDet som fungerte: god mat, tydelig program og mange spørsmål fra salen.\n\nDet som kan bli bedre: Presentasjonen varte for lenge, og mikrofonen skrapte.\n\n{bedrift} vil gjerne komme tilbake neste semester. Faktura er sendt.",
	},
] as const;

export const GROUP_NAMES = [
	"Webgruppa",
	"Mediegruppa",
	"Sosialgruppa",
	"Faglig utvalg",
	"Escape",
	"Sportsgruppa",
	"Internasjonalt utvalg",
];

export const GROUP_PASSAGES = [
	"Status: Vi er {antall} aktive. To av oppgavene fra forrige møte er ferdige.",
	"Vi trenger flere til å ta ansvar for arrangementet i uke {uke}. Meld deg i kanalen.",
	"Budsjettet vårt er {kr} kroner. Halvparten er brukt, mest på mat til dugnader.",
	"Neste møte er på kontoret. Ta med egen maskin, og les gjennom forrige notat først.",
	"Ideer til neste semester: fellesmiddag, kurs for nye og en rolig kveld med brettspill.",
	"Gruppelederen har samtale med alle i løpet av måneden.",
	"Vi samarbeider med bedriftsgruppa om karrieredagen og har fått ansvar for skilt og kart.",
	"Oppgavene fordeles på tavla. Den som tar en oppgave, skriver navnet sitt på den.",
	"Det tok lang tid å få svar fra leverandøren. Neste gang bestiller vi tidligere.",
	"Alle nye har fått tilgang til mappene og kanalene.",
	"We switched to English for part of the meeting because two members are on exchange here.",
	"Me treng nokon som kan skrive nynorsk til brosjyren.",
];

export const EVENT_FILLERS = [
	[
		"Sjekkliste for bedriftspresentasjon",
		"- Bekreft rom og tidspunkt med bedriften to uker før.\n- Bestill mat ut fra antall påmeldte.\n- Test projektor og mikrofon en time før.\n- Møt bedriften i resepsjonen.\n- Kryss av oppmøte i døra.",
	],
	[
		"Sjekkliste for kurs",
		"- Avklar innhold med instruktøren.\n- Legg ut oppgavene dagen før.\n- Sjekk at det er nok stikkontakter i rommet.\n- Sett fram vann og frukt.\n- Send lenke til lysbildene etterpå.",
	],
	[
		"Sjekkliste for sosial kveld",
		"- Bestem tema og bestill mat.\n- Lag spilleliste.\n- Heng opp skilt fra hovedinngangen.\n- Sett fram brettspill.\n- To personer er ansvarlige hele kvelden.",
	],
	[
		"Sjekkliste for karrieredag",
		"- Tegn kart over standene.\n- Send praktisk informasjon til bedriftene en uke før.\n- Rigg bord og strøm kvelden før.\n- Del ut navnelapper og lunsjbilletter.\n- Ha én person i informasjonen hele dagen.",
	],
	[
		"Mal for arrangementstekst",
		"Tittel: kort og konkret.\n\nFørste avsnitt: hva som skjer, for hvem og hvorfor det er nyttig.\n\nAndre avsnitt: praktisk informasjon om mat, språk og hva man skal ta med.\n\nUnngå lange setninger. Skriv på engelsk hvis arrangementet er på engelsk.",
	],
	[
		"Mal for påminnelse",
		"Hei!\n\nVi gleder oss til å se deg i morgen. Dørene åpner et kvarter før start.\n\nKan du ikke komme likevel? Meld deg av på nettsiden, så får en annen plassen din.",
	],
	[
		"Tidsplan for bedriftspresentasjon",
		"16.00 Rigging\n16.45 Bedriften kommer\n17.00 Dørene åpner\n17.15 Velkommen og presentasjon\n18.15 Mat og mingling\n19.30 Slutt",
	],
	[
		"Event checklist in English",
		"- Book a room and confirm the language with the speaker.\n- Write the event text in English.\n- Order food and check dietary needs.\n- Put up signs from the main entrance.\n- Thank the speaker and send the slides.",
	],
	[
		"Årshjul for arrangementer",
		"August: semesterstart og stand.\nSeptember: opptak og første presentasjoner.\nOktober: karrieredag.\nNovember: fagkvelder og generalforsamling.\nDesember: juleavslutning.\nJanuar: vårens første presentasjoner.",
	],
	[
		"Rigging av auditorium",
		"Møt opp en time før. Hent lydutstyr på kontoret, og koble til høyttalerne.\n\nSett fram to bord til mat ved utgangen. Fest skjøteledninger med teip.\n\nLa de to første radene være ledige for bedriften.",
	],
	[
		"Konferansier",
		"Konferansieren ønsker velkommen, presenterer bedriften og holder tiden.\n\nHusk å si hvor toalettene er, når maten kommer, og hvordan man stiller spørsmål. Avslutt med å takke bedriften.",
	],
] as const;

export const RULE_FILLERS = [
	[
		"Vedtekter kapittel 1",
		"§ 1-1 Formål\nForeningen skal være et bindeledd mellom studenter i informatikk og næringslivet.\n\n§ 1-2 Uavhengighet\nForeningen er partipolitisk uavhengig og ideell.",
	],
	[
		"Vedtekter kapittel 3",
		"§ 3-1 Styret\nStyret leder foreningen mellom generalforsamlingene. Det består av leder, nestleder, økonomiansvarlig og ledere for gruppene.\n\n§ 3-2 Beslutninger\nStyret er vedtaksdyktig når minst halvparten er til stede. Ved stemmelikhet teller leders stemme dobbelt.",
	],
	[
		"Vedtekter kapittel 4",
		"§ 4-1 Generalforsamling\nGeneralforsamlingen er foreningens høyeste organ og holdes én gang i året.\n\n§ 4-2 Innkalling\nStyret kaller inn med minst fire ukers varsel. Forslag sendes styret innen to uker før.\n\n§ 4-3 Ekstraordinær generalforsamling\nHoldes når en tredjedel av medlemmene krever det.",
	],
	[
		"Vedtekter kapittel 6",
		"§ 6-1 Endring av vedtekter\nVedtektene kan endres på generalforsamlingen med to tredjedels flertall.\n\n§ 6-2 Oppløsning\nForeningen kan oppløses med fire femtedels flertall på to generalforsamlinger på rad.",
	],
	[
		"Retningslinjer for økonomi",
		"Alle kjøp skal ha et formål som er dekket av budsjettet. Gruppeleder godkjenner kjøp opp til 1000 kroner.\n\nØkonomiansvarlig fører regnskapet hver måned og legger fram status for styret.",
	],
	[
		"Retningslinjer for arrangementer",
		"Arrangementer skal være åpne for alle som studerer informatikk. Bedriften får ikke liste med navn på deltakerne.\n\nServering skal alltid inkludere alkoholfrie alternativer.",
	],
	[
		"Retningslinjer for kommunikasjon",
		"Styreleder uttaler seg på vegne av foreningen. Andre viser henvendelser fra pressen videre.\n\nInterne kanaler brukes til arbeid. Hold en vennlig tone.",
	],
	[
		"Etiske retningslinjer",
		"Vi behandler hverandre med respekt og inkluderer alle, uavhengig av bakgrunn.\n\nVerv i foreningen skal ikke brukes til egen vinning.",
	],
	[
		"Stillingsbeskrivelse for økonomiansvarlig",
		"Økonomiansvarlig har ansvar for budsjett, regnskap og fakturaer. Vedkommende sitter i styret og rapporterer på hvert styremøte.\n\nErfaring med regneark er en fordel.",
	],
	[
		"Stillingsbeskrivelse for nestleder",
		"Nestleder følger opp gruppelederne, leder opptaket og tar over når leder er borte.\n\nNestleder har også ansvar for trivsel blant de interne.",
	],
	[
		"Om foreningen",
		"Foreningen ble startet av studenter som ønsket tettere kontakt med arbeidslivet.\n\nI dag er vi rundt 60 interne fordelt på flere arbeidsgrupper. Vi holder presentasjoner, kurs og sosiale kvelder.",
	],
] as const;

export const CONTRACT_FILLERS = [
	[
		"[MAL] Kontrakt for stand",
		"1. Partene\nAvtalen gjelder mellom foreningen og oppdragsgiveren.\n\n2. Leveranse\nForeningen stiller med bord, strøm og plass i vestibylen i fire timer.\n\n3. Betaling\nFaktura sendes etterskuddsvis med 30 dagers frist.",
	],
	[
		"[MAL] Kontrakt for kurs",
		"1. Partene\nAvtalen gjelder mellom foreningen og instruktøren.\n\n2. Innhold\nInstruktøren lager oppgaver og lysbilder. Foreningen kan bruke materialet videre.\n\n3. Varighet\nKurset varer i to timer med en pause.",
	],
	[
		"[MAL] Kontrakt for stillingsannonse",
		"1. Partene\nAvtalen gjelder mellom foreningen og oppdragsgiveren.\n\n2. Leveranse\nAnnonsen ligger på nettsiden i fire uker og deles én gang i nyhetsbrevet.\n\n3. Innhold\nOppdragsgiveren har ansvar for at teksten er riktig.",
	],
	[
		"Samarbeidsavtale mellom linjeforeninger",
		"Foreningene deler kostnader og inntekter likt på felles arrangementer.\n\nHver forening stiller med tre personer. Regnskapet legges fram senest to uker etterpå.",
	],
	[
		"Leieavtale for lokale",
		"Leietakeren disponerer lokalet fra klokka 16 til 23. Leietakeren rydder og låser.\n\nLeien betales på forhånd. Det er ikke lov å røyke i lokalet.",
	],
	[
		"Avtale om fotografering",
		"Fotografen leverer minst 40 redigerte bilder innen en uke.\n\nForeningen kan bruke bildene fritt på egne nettsider og oppgir fotografens navn.",
	],
] as const;

export const RESOURCE_FILLERS = [
	[
		"Slik holder du en bedriftspresentasjon",
		"## Før\nAvtal tema og tidspunkt med bedriften. Bestill mat fem virkedager før.\n## Under\n- Ønsk velkommen, og hold tiden.\n- Hjelp bedriften med lyd og bilde.\n## Etter\nTakk bedriften, og skriv en kort rapport.",
	],
	[
		"Bruk av Slack",
		"## Kanaler\nHver gruppe har sin egen kanal. Viktige beskjeder kommer i felleskanalen.\n## Varsler\n- Slå av varsler om natta.\n- Svar i tråd, så kanalen er lett å lese.",
	],
	[
		"Google Disk",
		"## Mapper\nLagre alt i fellesområdet, aldri i din egen disk.\n## Navn på filer\nStart med dato, og bruk korte titler. Slett utkast når dokumentet er ferdig.",
	],
	[
		"Skrive gode tekster",
		"## Språk\nSkriv kort, og start med det viktigste.\n## Tips\n- Bruk aktive setninger.\n- Unngå fremmedord.\n- Få en annen til å lese gjennom.",
	],
	[
		"Lage nyhetsbrev",
		"## Innhold\nVelg tre saker, og skriv to setninger om hver.\n## Utsending\nSend en test til deg selv først. Brevet går ut mandag formiddag.",
	],
	[
		"Møteledelse",
		"## Innkalling\nSend sakslisten dagen før.\n## I møtet\n- Start presis.\n- Gi ordet til dem som ikke har snakket.\n- Oppsummer hvem som gjør hva.",
	],
	[
		"Skrive referat",
		"## Hva skal med\nSkriv vedtak, ansvarlig og frist. La være å gjengi diskusjonen ord for ord.\n## Etterpå\nLegg referatet i riktig mappe samme dag.",
	],
	[
		"Servering på arrangementer",
		"## Bestilling\nVelg en av de faste leverandørene, og oppgi leveringstid og inngang.\n## Mengde\nRegn med at en av fem ikke kommer.\n## Drikke\nVann og brus kjøpes inn av kontoransvarlig.",
	],
	[
		"Lydutstyr",
		"## Hvor\nHøyttalere og mikrofoner ligger på hylla ved døra.\n## Bruk\n- Lad batteriene etterpå.\n- Skriv en lapp hvis noe er ødelagt.",
	],
	[
		"Stand",
		"## Formål\nPå stand møter vi nye studenter og forteller hva foreningen gjør.\n## Gjennomføring\nStå foran bordet, smil, og still spørsmål. Bytt på hver time.",
	],
	[
		"Intervju av søkere",
		"## Forberedelse\nLes søknaden, og bli enige om hvem som stiller hvilke spørsmål.\n## Samtalen\n- Bruk de samme spørsmålene til alle.\n- Noter underveis.\n- Si når svaret kommer.",
	],
	[
		"Kontakt med bedrifter",
		"## Tone\nVær høflig og konkret. Svar innen to dager.\n## Oversikt\nFør status i bedriftsoversikten etter hver samtale.",
	],
	[
		"Vanlige spørsmål fra studenter",
		"## Hvem kan delta?\nAlle som studerer informatikk.\n## Hvor finner jeg arrangementene?\nPå nettsiden, sortert etter dato.\n## Hvordan blir jeg intern?\nSøk når opptaket åpner i september eller januar.",
	],
	[
		"Using the event platform",
		"## Creating an event\nPick a template, fill in the date and room, and save it as a draft.\n## Publishing\nAsk someone else to read the text before you publish.",
	],
	[
		"Kontoret",
		"## Regler\nRydd etter deg, og sett koppen i oppvaskmaskinen.\n## Utstyr\nKaffe og te er gratis. Skriveren står ved vinduet.\n## Stengetid\nDen siste som går, låser døra.",
	],
	[
		"Bruk av kalender",
		"## Oppsett\nAbonner på felleskalenderen, så ser du alle møter og arrangementer.\n## Invitasjoner\nSvar på invitasjoner samme dag.",
	],
] as const;
