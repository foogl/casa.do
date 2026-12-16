// Deutsches Sprachmodell für die Alexa Developer Console (Build → Interaction Model → JSON Editor)
import { GROCERIES } from '../groceries.js';

const slot = (name, type, samples) => ({ name, type, ...(samples ? { samples } : {}) });
const intent = (name, slots, samples) => ({ name, slots, samples });
const values = (list) => list.map((value) => ({ name: { value } }));
const prompt = (id, value) => ({ id, variations: [{ type: 'PlainText', value }] });

const TASKS = ['Müll rausbringen', 'Staubsaugen', 'Bad putzen', 'Küche putzen', 'Wäsche waschen', 'Wäsche aufhängen', 'Spülmaschine ausräumen', 'Fenster putzen', 'Blumen gießen', 'Rasen mähen', 'Betten beziehen', 'Altglas wegbringen', 'Boden wischen', 'Keller aufräumen', 'Auto waschen', 'Katzenklo sauber machen', 'Steuererklärung machen', 'Lampe reparieren', 'Heizung entlüften', 'Kühlschrank putzen', 'Pakete wegbringen', 'Müll', 'Gelber Sack', 'Biomüll', 'Altpapier', 'Papiertonne', 'Wäsche', 'Bad', 'Küche', 'Keller', 'Schrank aufräumen'];

const each = (list, fn) => list.flatMap(fn);
const unique = (list) => [...new Map(list.map((v) => [v.toLowerCase(), v])).values()];

/** Beispielwerte für Artikel: Alexa erkennt damit Lebensmittel sicher und lernt, dass auch Mengen und Aufzählungen vorkommen. Andere Wörter bleiben möglich. */
const articles = (own) => unique([
  ...[...GROCERIES.map((g) => g.name), ...own].filter((n) => /^[\p{L} .'-]+$/u.test(n)),
  'Milch und Eier', 'Brot und Butter', 'Milch Eier und Brot', 'Äpfel Bananen und Joghurt', 'Tomaten Gurke und Paprika', 'Nudeln und Tomatensoße', 'Käse Wurst und Brötchen', 'Salz und Pfeffer', 'Kaffee und Filter', 'Spülmittel und Schwämme',
  'zwei Liter Milch', 'drei Liter Milch', 'ein Liter Milch', 'zehn Eier', 'sechs Eier', 'eine Packung Nudeln', 'zwei Packungen Butter', 'fünfhundert Gramm Hackfleisch', 'zweihundert Gramm Käse', 'ein Kilo Kartoffeln', 'zwei Kilo Mehl', 'drei Dosen Tomaten', 'eine Flasche Öl', 'ein Kasten Wasser', 'zwei Becher Sahne', 'ein Bund Petersilie',
  'zwei Liter Milch und zehn Eier', 'eine Packung Nudeln und drei Dosen Tomaten', 'Geschenkpapier', 'Glühbirnen', 'Salz ohne Fluorid', 'Batterien', 'Kerzen', 'Pflaster',
]);

const addSamples = () => unique([
  ...each(['setz', 'setze', 'pack', 'packe', 'schreib', 'schreibe', 'tu', 'tue', 'leg', 'lege', 'mach', 'notier', 'notiere'], (v) => [
    `${v} {Artikel} auf die einkaufsliste`, `${v} bitte {Artikel} auf die einkaufsliste`, `${v} {Artikel} auf die liste`, `${v} bitte {Artikel} auf die liste`, `${v} noch {Artikel} auf die einkaufsliste`,
    `${v} in casadu {Artikel} auf die einkaufsliste`, `${v} in casadu bitte {Artikel} auf die einkaufsliste`, `${v} {Artikel} auf meine einkaufsliste`, `${v} {Artikel} auf unsere einkaufsliste`, `${v} {Artikel} drauf`,
  ]),
  ...each(['füg', 'füge'], (v) => [`${v} {Artikel} hinzu`, `${v} bitte {Artikel} hinzu`, `${v} {Artikel} zur einkaufsliste hinzu`, `${v} {Artikel} zur liste hinzu`, `${v} bitte {Artikel} zur einkaufsliste hinzu`, `${v} der einkaufsliste {Artikel} hinzu`]),
  ...each(['setzen', 'packen', 'schreiben', 'tun'], (v) => [`{Artikel} auf die einkaufsliste ${v}`, `bitte {Artikel} auf die einkaufsliste ${v}`, `{Artikel} auf die liste ${v}`]),
  '{Artikel} auf die einkaufsliste', 'bitte {Artikel} auf die einkaufsliste', '{Artikel} auf die liste', '{Artikel} zur einkaufsliste', 'auf die einkaufsliste {Artikel}',
  'ich brauche {Artikel}', 'ich brauche noch {Artikel}', 'wir brauchen {Artikel}', 'wir brauchen noch {Artikel}', 'uns fehlt {Artikel}', 'uns fehlen {Artikel}', 'kauf {Artikel}', 'kaufe {Artikel}', '{Artikel} kaufen', '{Artikel} einkaufen', 'dass wir {Artikel} brauchen', 'dass ich {Artikel} brauche',
  'setz etwas auf die einkaufsliste', 'ich möchte etwas auf die einkaufsliste setzen', 'etwas auf die einkaufsliste setzen',
]);

/** own = selbst gelernte Artikel des Haushalts */
export const interactionModel = (own = []) => ({
  interactionModel: {
    languageModel: {
      invocationName: 'casadu',
      intents: [
        intent('AMAZON.StopIntent', [], ['danke', 'nein danke', 'nichts mehr', 'das wars', 'das war alles', 'fertig', 'ende', 'tschüss']),
        ...['AMAZON.NoIntent', 'AMAZON.YesIntent', 'AMAZON.CancelIntent', 'AMAZON.HelpIntent', 'AMAZON.FallbackIntent', 'AMAZON.NavigateHomeIntent'].map((n) => intent(n, [], [])),
        intent('LinkIntent', [slot('Code', 'AMAZON.NUMBER')], ['verbinde mit code {Code}', 'verknüpfe mit code {Code}', 'verbinden mit code {Code}', 'code {Code}', 'mein code ist {Code}', 'der code ist {Code}', 'der code lautet {Code}']),
        intent('AddShoppingIntent', [slot('Artikel', 'CASADU_ARTIKEL', ['{Artikel}', 'bitte {Artikel}', 'wir brauchen {Artikel}'])], addSamples()),
        intent('ReadShoppingIntent', [], ['was steht auf der einkaufsliste', 'was steht auf der liste', 'was ist auf der einkaufsliste', 'lies die einkaufsliste vor', 'lies mir die einkaufsliste vor', 'was müssen wir einkaufen', 'was muss ich einkaufen', 'was brauchen wir noch', 'nach der einkaufsliste']),
        intent('CheckShoppingIntent', [slot('Artikel', 'CASADU_ARTIKEL')], [
          ...each(['hak', 'hake'], (v) => [`${v} {Artikel} von der einkaufsliste ab`, `${v} {Artikel} auf der einkaufsliste ab`]),
          ...each(['streich', 'streiche', 'nimm', 'lösch', 'lösche', 'entferne'], (v) => [`${v} {Artikel} von der einkaufsliste`, `${v} {Artikel} von der liste`]),
          'ich habe {Artikel} gekauft', 'wir haben {Artikel} gekauft', '{Artikel} ist gekauft', '{Artikel} sind gekauft', 'dass ich {Artikel} gekauft habe',
        ]),
        intent('CompleteTaskIntent', [slot('Aufgabe', 'CASADU_AUFGABE')], ['{Aufgabe} ist erledigt', '{Aufgabe} ist fertig', '{Aufgabe} ist gemacht', '{Aufgabe} erledigt', 'ich habe {Aufgabe} erledigt', 'erledige {Aufgabe}', 'hak die aufgabe {Aufgabe} ab', 'hake die aufgabe {Aufgabe} ab', 'die aufgabe {Aufgabe} ist erledigt', 'dass {Aufgabe} erledigt ist']),
        intent('CheckAnyIntent', [slot('Eintrag', 'CASADU_EINTRAG')], ['hak {Eintrag} ab', 'hake {Eintrag} ab', 'hak bitte {Eintrag} ab', 'hake bitte {Eintrag} ab', 'streich {Eintrag}', 'streiche {Eintrag}']),
        intent('ReadTasksIntent', [], ['welche aufgaben sind offen', 'welche aufgaben sind heute fällig', 'welche aufgaben sind noch offen', 'was ist zu tun', 'was ist noch offen', 'was muss ich tun', 'was müssen wir noch machen', 'lies mir die aufgaben vor', 'was steht auf der aufgabenliste', 'welche aufgaben gibt es', 'was ist noch zu tun', 'was muss ich noch machen', 'nach den aufgaben', 'nach offenen aufgaben', 'lies die aufgaben vor', 'aufgaben']),
        intent('AgendaIntent', [slot('Datum', 'AMAZON.DATE')], [
          'was steht an', 'was steht {Datum} an', 'was steht denn {Datum} an', 'was steht {Datum} im kalender', 'was steht im kalender', 'was ist {Datum} geplant', 'haben wir {Datum} was vor', 'haben wir {Datum} termine', 'habe ich {Datum} termine', 'wie sieht {Datum} aus', 'was machen wir {Datum}', 'was {Datum} ansteht', 'was ansteht', 'was ist {Datum} los', 'was haben wir {Datum} vor', 'was habe ich {Datum} vor', 'welche termine gibt es {Datum}', 'welche termine haben wir {Datum}', 'welche termine habe ich {Datum}',
          'welche termine stehen {Datum} an', 'nach den terminen', 'nach den terminen für {Datum}', 'termine', 'termine für {Datum}',
        ]),
        intent('MealIntent', [slot('Datum', 'AMAZON.DATE')], ['was gibt es zu essen', 'was gibt es {Datum} zu essen', 'was gibt es {Datum} zum essen', 'was gibts {Datum} zu essen', 'was gibts zu essen', 'was koche ich {Datum}', 'was ist {Datum} zum essen geplant', 'was steht auf dem essensplan', 'was es {Datum} zu essen gibt', 'was essen wir', 'was essen wir {Datum}', 'was kochen wir', 'was kochen wir {Datum}', 'was steht {Datum} auf dem essensplan', 'nach dem essensplan', 'nach dem essensplan für {Datum}', 'essensplan']),
        intent('AddEventIntent', [
          slot('Termintitel', 'CASADU_TERMIN', ['{Termintitel}', 'der termin heißt {Termintitel}']), slot('Datum', 'AMAZON.DATE', ['{Datum}', 'am {Datum}']), slot('Uhrzeit', 'AMAZON.TIME'),
        ], [
          ...each(['trag', 'trage'], (v) => [`${v} bitte {Termintitel} am {Datum} um {Uhrzeit} ein`, `${v} {Termintitel} am {Datum} um {Uhrzeit} in den kalender ein`, `${v} {Termintitel} {Datum} um {Uhrzeit} in den kalender ein`, `${v} {Termintitel} am {Datum} in den kalender ein`, `${v} {Termintitel} {Datum} in den kalender ein`]),
          ...each(['mach', 'mache', 'erstelle'], (v) => [`${v} einen termin`, `${v} einen termin {Termintitel} {Datum} um {Uhrzeit}`, `${v} einen termin für {Termintitel} am {Datum} um {Uhrzeit}`, `${v} einen termin am {Datum} um {Uhrzeit}`]),
          'wir haben am {Datum} um {Uhrzeit} {Termintitel}', 'ich habe am {Datum} um {Uhrzeit} {Termintitel}', 'ich habe {Datum} um {Uhrzeit} {Termintitel}',
          'neuer termin', 'neuer termin {Termintitel}', 'neuer termin {Termintitel} {Datum}', 'neuer termin {Termintitel} am {Datum}', 'neuer termin {Termintitel} {Datum} um {Uhrzeit}', 'neuer termin {Termintitel} am {Datum} um {Uhrzeit}', 'trag einen termin ein', 'trage einen termin ein',
          'trag {Termintitel} {Datum} um {Uhrzeit} ein', 'trag {Termintitel} am {Datum} um {Uhrzeit} ein', 'trage {Termintitel} am {Datum} um {Uhrzeit} ein', 'trag {Datum} um {Uhrzeit} {Termintitel} ein', 'trag am {Datum} um {Uhrzeit} {Termintitel} ein', 'trag {Termintitel} am {Datum} ein', 'trag {Termintitel} {Datum} ein',
          'trag den termin {Termintitel} am {Datum} um {Uhrzeit} ein', 'erstelle einen termin {Termintitel} am {Datum} um {Uhrzeit}',
        ]),
        intent('AddTaskIntent', [slot('Aufgabentitel', 'CASADU_AUFGABE', ['{Aufgabentitel}', 'die aufgabe heißt {Aufgabentitel}']), slot('Datum', 'AMAZON.DATE')], [
          'neue aufgabe', 'erstelle eine aufgabe', 'erstelle eine aufgabe {Aufgabentitel}', 'erstelle eine aufgabe {Aufgabentitel} für {Datum}', 'ich muss {Datum} {Aufgabentitel}', 'wir müssen {Datum} {Aufgabentitel}', 'setz {Aufgabentitel} auf die aufgabenliste', 'schreib {Aufgabentitel} auf die aufgabenliste', 'setze {Aufgabentitel} auf die aufgabenliste', 'neue aufgabe {Aufgabentitel}', 'neue aufgabe {Aufgabentitel} für {Datum}', 'neue aufgabe {Aufgabentitel} bis {Datum}', 'neue aufgabe {Aufgabentitel} {Datum}', 'leg die aufgabe {Aufgabentitel} an', 'leg die aufgabe {Aufgabentitel} für {Datum} an', 'lege die aufgabe {Aufgabentitel} an', 'lege die aufgabe {Aufgabentitel} für {Datum} an',
        ]),
      ],
      types: [
        { name: 'CASADU_TERMIN', values: values(['Zahnarzt', 'Arzt', 'Kinderarzt', 'Augenarzt', 'Hausarzt', 'Friseur', 'Elternabend', 'Geburtstag', 'Geburtstag von Oma', 'Handwerker', 'Schornsteinfeger', 'Werkstatt', 'Reifenwechsel', 'Training', 'Fußball', 'Schwimmen', 'Musikschule', 'Essen mit Freunden', 'Besuch bei Oma und Opa', 'Kino', 'Konzert', 'Team Meeting', 'Besprechung', 'Physiotherapie', 'Tierarzt', 'Schulfest', 'Grillen', 'Urlaub', 'Paket abholen']) },
        { name: 'CASADU_AUFGABE', values: values(TASKS) },
        { name: 'CASADU_ARTIKEL', values: values(articles(own)) },
        { name: 'CASADU_EINTRAG', values: values(unique([...TASKS, ...articles(own)])) },
      ],
    },
    dialog: {
      delegationStrategy: 'SKILL_RESPONSE',
      intents: [
        { name: 'AddEventIntent', delegationStrategy: 'SKILL_RESPONSE', confirmationRequired: false, prompts: {}, slots: [
          { name: 'Termintitel', type: 'CASADU_TERMIN', confirmationRequired: false, elicitationRequired: true, prompts: { elicitation: 'Frage.Termin.Titel' } },
          { name: 'Datum', type: 'AMAZON.DATE', confirmationRequired: false, elicitationRequired: true, prompts: { elicitation: 'Frage.Termin.Datum' } },
          { name: 'Uhrzeit', type: 'AMAZON.TIME', confirmationRequired: false, elicitationRequired: false, prompts: {} },
        ] },
        { name: 'AddShoppingIntent', delegationStrategy: 'SKILL_RESPONSE', confirmationRequired: false, prompts: {}, slots: [
          { name: 'Artikel', type: 'CASADU_ARTIKEL', confirmationRequired: false, elicitationRequired: true, prompts: { elicitation: 'Frage.Artikel' } },
        ] },
        { name: 'AddTaskIntent', delegationStrategy: 'SKILL_RESPONSE', confirmationRequired: false, prompts: {}, slots: [
          { name: 'Aufgabentitel', type: 'CASADU_AUFGABE', confirmationRequired: false, elicitationRequired: true, prompts: { elicitation: 'Frage.Aufgabe.Titel' } },
          { name: 'Datum', type: 'AMAZON.DATE', confirmationRequired: false, elicitationRequired: false, prompts: {} },
        ] },
      ],
    },
    prompts: [prompt('Frage.Artikel', 'Was soll auf die Einkaufsliste?'), prompt('Frage.Termin.Titel', 'Wie heißt der Termin?'), prompt('Frage.Termin.Datum', 'An welchem Tag?'), prompt('Frage.Aufgabe.Titel', 'Wie heißt die Aufgabe?')],
  },
});
