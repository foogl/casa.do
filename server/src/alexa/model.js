// Deutsches Sprachmodell für die Alexa Developer Console (Build → Interaction Model → JSON Editor)
const slot = (name, type, samples) => ({ name, type, ...(samples ? { samples } : {}) });
const intent = (name, slots, samples) => ({ name, slots, samples });
const values = (list) => list.map((value) => ({ name: { value } }));
const prompt = (id, value) => ({ id, variations: [{ type: 'PlainText', value }] });

export const interactionModel = () => ({
  interactionModel: {
    languageModel: {
      invocationName: 'unser casadu',
      intents: [
        ...['AMAZON.CancelIntent', 'AMAZON.StopIntent', 'AMAZON.HelpIntent', 'AMAZON.FallbackIntent', 'AMAZON.NavigateHomeIntent'].map((n) => intent(n, [], [])),
        intent('LinkIntent', [slot('Code', 'AMAZON.NUMBER')], ['verbinde mit code {Code}', 'verknüpfe mit code {Code}', 'verbinden mit code {Code}', 'code {Code}', 'mein code ist {Code}', 'der code ist {Code}', 'der code lautet {Code}']),
        intent('AddShoppingIntent', [slot('Artikel', 'AMAZON.SearchQuery')], [
          'setz {Artikel} auf die einkaufsliste', 'setze {Artikel} auf die einkaufsliste', 'schreib {Artikel} auf die einkaufsliste', 'schreibe {Artikel} auf die einkaufsliste', 'pack {Artikel} auf die einkaufsliste',
          'setz {Artikel} auf die liste', 'schreib {Artikel} auf die liste', 'füge {Artikel} zur einkaufsliste hinzu', 'füg {Artikel} zur einkaufsliste hinzu', 'ich brauche {Artikel}', 'wir brauchen {Artikel}', 'wir brauchen noch {Artikel}', 'kaufe {Artikel}',
          'dass wir {Artikel} brauchen', 'dass ich {Artikel} brauche',
        ]),
        intent('ReadShoppingIntent', [], ['was steht auf der einkaufsliste', 'was ist auf der einkaufsliste', 'lies die einkaufsliste vor', 'was müssen wir einkaufen', 'was muss ich einkaufen', 'was brauchen wir noch', 'nach der einkaufsliste', 'einkaufsliste']),
        intent('CheckShoppingIntent', [slot('Artikel', 'AMAZON.SearchQuery')], ['hak {Artikel} von der einkaufsliste ab', 'hake {Artikel} von der einkaufsliste ab', 'streich {Artikel} von der einkaufsliste', 'streiche {Artikel} von der einkaufsliste', 'nimm {Artikel} von der einkaufsliste', 'ich habe {Artikel} gekauft', 'wir haben {Artikel} gekauft', 'dass ich {Artikel} gekauft habe']),
        intent('CompleteTaskIntent', [slot('Aufgabe', 'AMAZON.SearchQuery')], ['{Aufgabe} ist erledigt', '{Aufgabe} ist fertig', 'ich habe {Aufgabe} erledigt', 'erledige {Aufgabe}', 'hak die aufgabe {Aufgabe} ab', 'hake die aufgabe {Aufgabe} ab', 'die aufgabe {Aufgabe} ist erledigt', 'dass {Aufgabe} erledigt ist']),
        intent('CheckAnyIntent', [slot('Eintrag', 'AMAZON.SearchQuery')], ['hak {Eintrag} ab', 'hake {Eintrag} ab', 'streich {Eintrag}']),
        intent('ReadTasksIntent', [], ['welche aufgaben sind offen', 'welche aufgaben gibt es', 'was ist noch zu tun', 'was muss ich noch machen', 'nach den aufgaben', 'nach offenen aufgaben', 'lies die aufgaben vor', 'aufgaben']),
        intent('AgendaIntent', [slot('Datum', 'AMAZON.DATE')], [
          'was steht an', 'was steht {Datum} an', 'was {Datum} ansteht', 'was ansteht', 'was ist {Datum} los', 'was haben wir {Datum} vor', 'was habe ich {Datum} vor', 'welche termine gibt es {Datum}', 'welche termine haben wir {Datum}', 'welche termine habe ich {Datum}',
          'welche termine stehen {Datum} an', 'nach den terminen', 'nach den terminen für {Datum}', 'termine', 'termine für {Datum}',
        ]),
        intent('MealIntent', [slot('Datum', 'AMAZON.DATE')], ['was gibt es zu essen', 'was gibt es {Datum} zu essen', 'was es {Datum} zu essen gibt', 'was essen wir', 'was essen wir {Datum}', 'was kochen wir', 'was kochen wir {Datum}', 'was steht {Datum} auf dem essensplan', 'nach dem essensplan', 'nach dem essensplan für {Datum}', 'essensplan']),
        intent('AddEventIntent', [
          slot('Termintitel', 'CASADU_TERMIN', ['{Termintitel}', 'der termin heißt {Termintitel}']), slot('Datum', 'AMAZON.DATE', ['{Datum}', 'am {Datum}']), slot('Uhrzeit', 'AMAZON.TIME'),
        ], [
          'neuer termin', 'neuer termin {Termintitel}', 'neuer termin {Termintitel} {Datum}', 'neuer termin {Termintitel} am {Datum}', 'neuer termin {Termintitel} {Datum} um {Uhrzeit}', 'neuer termin {Termintitel} am {Datum} um {Uhrzeit}', 'trag einen termin ein', 'trage einen termin ein',
          'trag {Termintitel} {Datum} um {Uhrzeit} ein', 'trag {Termintitel} am {Datum} um {Uhrzeit} ein', 'trage {Termintitel} am {Datum} um {Uhrzeit} ein', 'trag {Datum} um {Uhrzeit} {Termintitel} ein', 'trag am {Datum} um {Uhrzeit} {Termintitel} ein', 'trag {Termintitel} am {Datum} ein', 'trag {Termintitel} {Datum} ein',
          'trag den termin {Termintitel} am {Datum} um {Uhrzeit} ein', 'erstelle einen termin {Termintitel} am {Datum} um {Uhrzeit}',
        ]),
        intent('AddTaskIntent', [slot('Aufgabentitel', 'CASADU_AUFGABE', ['{Aufgabentitel}', 'die aufgabe heißt {Aufgabentitel}']), slot('Datum', 'AMAZON.DATE')], [
          'neue aufgabe', 'neue aufgabe {Aufgabentitel}', 'neue aufgabe {Aufgabentitel} für {Datum}', 'neue aufgabe {Aufgabentitel} bis {Datum}', 'neue aufgabe {Aufgabentitel} {Datum}', 'leg die aufgabe {Aufgabentitel} an', 'leg die aufgabe {Aufgabentitel} für {Datum} an', 'lege die aufgabe {Aufgabentitel} an', 'lege die aufgabe {Aufgabentitel} für {Datum} an',
        ]),
      ],
      types: [
        { name: 'CASADU_TERMIN', values: values(['Zahnarzt', 'Arzt', 'Kinderarzt', 'Augenarzt', 'Hausarzt', 'Friseur', 'Elternabend', 'Geburtstag', 'Geburtstag von Oma', 'Handwerker', 'Schornsteinfeger', 'Werkstatt', 'Reifenwechsel', 'Training', 'Fußball', 'Schwimmen', 'Musikschule', 'Essen mit Freunden', 'Besuch bei Oma und Opa', 'Kino', 'Konzert', 'Team Meeting', 'Besprechung', 'Physiotherapie', 'Tierarzt', 'Schulfest', 'Grillen', 'Urlaub', 'Paket abholen']) },
        { name: 'CASADU_AUFGABE', values: values(['Müll rausbringen', 'Staubsaugen', 'Bad putzen', 'Küche putzen', 'Wäsche waschen', 'Wäsche aufhängen', 'Spülmaschine ausräumen', 'Fenster putzen', 'Blumen gießen', 'Rasen mähen', 'Betten beziehen', 'Altglas wegbringen', 'Boden wischen', 'Keller aufräumen', 'Auto waschen', 'Katzenklo sauber machen', 'Steuererklärung machen', 'Lampe reparieren', 'Heizung entlüften', 'Kühlschrank putzen', 'Pakete wegbringen']) },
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
        { name: 'AddTaskIntent', delegationStrategy: 'SKILL_RESPONSE', confirmationRequired: false, prompts: {}, slots: [
          { name: 'Aufgabentitel', type: 'CASADU_AUFGABE', confirmationRequired: false, elicitationRequired: true, prompts: { elicitation: 'Frage.Aufgabe.Titel' } },
          { name: 'Datum', type: 'AMAZON.DATE', confirmationRequired: false, elicitationRequired: false, prompts: {} },
        ] },
      ],
    },
    prompts: [prompt('Frage.Termin.Titel', 'Wie heißt der Termin?'), prompt('Frage.Termin.Datum', 'An welchem Tag?'), prompt('Frage.Aufgabe.Titel', 'Wie heißt die Aufgabe?')],
  },
});
