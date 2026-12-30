const pl = {
  /** Named in English, because it goes into the AI prompt. */
  aiLanguage: "Polish",
  otherTopic: "Inne",
  topic: (n: number | string) => `Temat ${n}`,
  mockSummary: (notes: number, groups: number) => `Atrapa AI: karteczki: ${notes}, grupy: ${groups}.`,
  tooManyAttempts: "Za dużo prób. Odczekaj minutę i spróbuj ponownie.",
  joinFirst: "Najpierw wejdź do pokoju.",
  aiDisabled: "Grupowanie AI nie jest tu włączone.",
  tooManyNotes: (count: number, limit: number) => `Za dużo karteczek do grupowania (${count}, limit ${limit}).`,
  tooFewNotes: "Do grupowania potrzeba co najmniej 2 karteczek z tekstem.",
  roomLimit: (limit: number, minutes: number) => `Limit grupowania w tym pokoju: ${limit} na godzinę. Spróbuj za ${minutes} min.`,
  dailyLimit: (hours: number) => `Dzienny limit AI dla całej tablicy się wyczerpał. Wróci za ${hours} h (o północy UTC).`,
  badAiAnswer: "Model zwrócił niepoprawną odpowiedź. Spróbuj jeszcze raz.",
  aiUnavailable: "AI jest teraz niedostępne albo darmowy limit konta na dziś się skończył. Spróbuj później.",
  notFound: "Nie ma takiego adresu.",
  badName: "Nazwa: małe litery, cyfry i myślniki (do 40 znaków).",
  reservedName: "Ta nazwa jest zarezerwowana dla pokoju demo.",
  shortPassword: (min: number) => `Hasło musi mieć co najmniej ${min} znaki.`,
  longPassword: (max: number) => `Hasło może mieć najwyżej ${max} znaków.`,
  roomExists: "Pokój o tej nazwie już istnieje. Dołącz do niego albo wybierz inną nazwę.",
  badRoom: "Nieprawidłowa nazwa pokoju.",
  wrongPassword: "Złe hasło.",
  locked: "Za dużo błędnych haseł do tego pokoju. Spróbuj za kilka minut.",
  noRoom: "Nie ma takiego pokoju.",
  sessionExpired: "Sesja wygasła.",
  onlyDemoReset: "Wyczyścić można tylko pokój demo.",
  demoNotes: [
    "👋 Cześć! To jest wspólna tablica.\nOtwórz ją w drugiej karcie albo na telefonie.",
    "Dwuklik w puste miejsce dodaje karteczkę.",
    "Przeciągnij mnie za pasek u góry 👆",
    "Piszcie razem w jednej karteczce: żadna litera nie zginie.",
    "Klawisze 1–6 wysyłają reakcje emoji 🎉",
    "⌘Z / Ctrl+Z cofa tylko Twoje zmiany.",
  ],
};

export type Messages = typeof pl;

const en: Messages = {
  aiLanguage: "English",
  otherTopic: "Other",
  topic: (n) => `Topic ${n}`,
  mockSummary: (notes, groups) => `Mock AI: notes: ${notes}, groups: ${groups}.`,
  tooManyAttempts: "Too many attempts. Wait a minute and try again.",
  joinFirst: "Enter the room first.",
  aiDisabled: "AI grouping is not enabled here.",
  tooManyNotes: (count, limit) => `Too many notes to group (${count}, the limit is ${limit}).`,
  tooFewNotes: "Grouping needs at least 2 notes with text.",
  roomLimit: (limit, minutes) => `Grouping limit in this room: ${limit} per hour. Try again in ${minutes} min.`,
  dailyLimit: (hours) => `The daily AI limit for the whole app is used up. It resets in ${hours} h (at midnight UTC).`,
  badAiAnswer: "The model returned an invalid answer. Try again.",
  aiUnavailable: "AI is unavailable right now or today’s free limit has run out. Try again later.",
  notFound: "There is no such address.",
  badName: "Name: lowercase letters, digits and hyphens (up to 40 characters).",
  reservedName: "This name is reserved for the demo room.",
  shortPassword: (min) => `The password must have at least ${min} characters.`,
  longPassword: (max) => `The password can have at most ${max} characters.`,
  roomExists: "A room with this name already exists. Join it or choose another name.",
  badRoom: "Invalid room name.",
  wrongPassword: "Wrong password.",
  locked: "Too many wrong passwords for this room. Try again in a few minutes.",
  noRoom: "There is no such room.",
  sessionExpired: "The session has expired.",
  onlyDemoReset: "Only the demo room can be reset.",
  demoNotes: [
    "👋 Hi! This is a shared board.\nOpen it in another tab or on your phone.",
    "Double-click an empty spot to add a note.",
    "Drag me by the bar at the top 👆",
    "Write together in one note: no letter gets lost.",
    "Keys 1–6 send emoji reactions 🎉",
    "⌘Z / Ctrl+Z undoes only your own changes.",
  ],
};

const messages = { pl, en } satisfies Record<string, Messages>;
export type Language = keyof typeof messages;

export function languageOf(request: Request): Language {
  const tags = (request.headers.get("accept-language") ?? "").split(",").map((tag) => tag.trim().slice(0, 2).toLowerCase());
  return tags.find((tag): tag is Language => Object.hasOwn(messages, tag)) ?? "en";
}

export const messagesIn = (language: Language) => messages[language];
