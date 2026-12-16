// Gängige Lebensmittel & Haushaltsartikel für Autovervollständigung und Sortierung nach Supermarkt-Gängen.
// Format je Kategorie: kommagetrennte Liste, optional "Name|Einheit" für eine übliche Mengenangabe.
const RAW = {
  'Obst & Gemüse': `Äpfel|1 kg, Bananen, Birnen, Orangen, Mandarinen, Clementinen, Zitronen, Limetten, Grapefruit, Weintrauben, Erdbeeren|500 g,
    Himbeeren, Heidelbeeren, Brombeeren, Johannisbeeren, Kirschen, Pflaumen, Zwetschgen, Pfirsiche, Nektarinen, Aprikosen, Kiwis, Mangos, Ananas,
    Wassermelone, Honigmelone, Granatapfel, Feigen, Datteln, Avocados, Kokosnuss, Papaya, Passionsfrucht, Rhabarber, Tomaten|500 g, Cherrytomaten|250 g,
    Rispentomaten, Gurke, Salatgurke, Paprika rot, Paprika gelb, Paprika grün, Spitzpaprika, Zucchini, Aubergine, Karotten|1 kg, Möhren, Kartoffeln|2,5 kg,
    Süßkartoffeln, Zwiebeln|1 kg, Rote Zwiebeln, Frühlingszwiebeln, Schalotten, Knoblauch, Ingwer, Lauch, Porree, Sellerie, Knollensellerie, Staudensellerie,
    Brokkoli, Blumenkohl, Rosenkohl, Grünkohl, Weißkohl, Rotkohl, Spitzkohl, Wirsing, Chinakohl, Kohlrabi, Fenchel, Spargel weiß, Spargel grün, Spinat|500 g,
    Babyspinat, Mangold, Rucola, Feldsalat, Eisbergsalat, Kopfsalat, Romanasalat, Lollo Rosso, Radicchio, Chicorée, Salatmix, Radieschen, Rettich,
    Rote Bete, Pastinaken, Petersilienwurzel, Kürbis, Hokkaido, Butternut, Mais, Erbsen frisch, Bohnen grün, Zuckerschoten, Champignons|250 g,
    Braune Champignons, Pfifferlinge, Steinpilze, Austernpilze, Kräuterseitlinge, Shiitake, Petersilie, Basilikum, Schnittlauch, Dill, Koriander,
    Minze, Rosmarin, Thymian, Salbei, Oregano frisch, Chili, Peperoni, Oliven, Sprossen, Kresse, Artischocken, Okra, Topinambur, Physalis, Litschis`,
  'Brot & Backwaren': `Brot, Vollkornbrot, Roggenbrot, Mischbrot, Weißbrot, Dinkelbrot, Toastbrot, Vollkorntoast, Sandwichtoast, Brötchen|6 Stück,
    Vollkornbrötchen, Laugenbrötchen, Laugenstangen, Brezeln, Croissants, Baguette, Ciabatta, Fladenbrot, Tortillas, Wraps, Pita, Knäckebrot,
    Zwieback, Burger Buns, Hot-Dog-Brötchen, Aufbackbrötchen, Rosinenbrötchen, Hefezopf, Kuchen, Muffins, Donuts, Berliner, Waffeln, Pfannkuchen,
    Bagels, English Muffins, Brioche, Pumpernickel, Reiswaffeln, Maiswaffeln`,
  'Milch & Käse': `Milch|1 l, Vollmilch, fettarme Milch, H-Milch, laktosefreie Milch, Hafermilch|1 l, Sojamilch, Mandelmilch, Butter|250 g, Margarine,
    Sahne|200 ml, Schlagsahne, Kochsahne, Saure Sahne, Schmand, Crème fraîche, Frischkäse|200 g, Quark|500 g, Magerquark, Joghurt|500 g, Naturjoghurt,
    Griechischer Joghurt, Fruchtjoghurt, Skyr, Kefir, Buttermilch, Pudding, Milchreis, Eier|10 Stück, Bio-Eier, Gouda, Emmentaler, Edamer, Tilsiter,
    Bergkäse, Parmesan, Grana Padano, Pecorino, Mozzarella, Burrata, Feta, Hirtenkäse, Halloumi, Ricotta, Mascarpone, Hüttenkäse, Camembert, Brie,
    Ziegenkäse, Gorgonzola, Cheddar, Reibekäse|200 g, Pizzakäse, Scheibenkäse, Schmelzkäse, Babybel, Kräuterquark, Tzatziki, Hummus, Eiskaffee,
    Milchshake, Kakao-Drink, Sprühsahne, Vanillesoße, Tofu, Räuchertofu, Seidentofu`,
  'Fleisch & Fisch': `Hackfleisch|500 g, Rinderhack, Gemischtes Hack, Hähnchenbrust|500 g, Hähnchenschenkel, Hähnchenflügel, ganzes Hähnchen,
    Putenbrust, Putenschnitzel, Schweineschnitzel, Schweinefilet, Schweinenacken, Kotelett, Schweinebauch, Rinderhackfleisch, Rindersteak,
    Rumpsteak, Entrecôte, Rinderfilet, Gulasch, Rouladen, Braten, Lammkoteletts, Lammkeule, Bratwurst, Nürnberger, Wiener Würstchen,
    Frankfurter, Weißwurst, Leberkäse, Fleischwurst, Salami, Schinken, Kochschinken, Lachsschinken, Serrano, Parmaschinken, Speck, Bacon,
    Speckwürfel, Aufschnitt, Leberwurst, Teewurst, Mortadella, Chorizo, Cevapcici, Frikadellen, Gyros, Döner-Fleisch, Lachs|250 g, Lachsfilet,
    Räucherlachs, Thunfisch frisch, Kabeljau, Seelachs, Forelle, Dorade, Zander, Garnelen, Shrimps, Muscheln, Tintenfisch, Matjes, Hering,
    Makrele, Fischstäbchen frisch, Surimi, Veggie-Hack, Veggie-Burger, Veggie-Würstchen, Vegane Schnitzel`,
  Vorrat: `Spaghetti|500 g, Penne, Fusilli, Farfalle, Tagliatelle, Lasagneplatten, Makkaroni, Tortellini, Gnocchi, Nudeln, Vollkornnudeln,
    Spätzle, Reis|1 kg, Basmatireis, Jasminreis, Risottoreis, Milchreis trocken, Couscous, Bulgur, Quinoa, Hirse, Polenta, Linsen, rote Linsen,
    Kichererbsen, Kidneybohnen, weiße Bohnen, Mais Dose, Erbsen Dose, Tomaten gehackt|400 g, passierte Tomaten, Tomatenmark, Pizzatomaten,
    Kokosmilch, Thunfisch Dose, Sardinen, Gewürzgurken, Oliven Glas, Kapern, getrocknete Tomaten, Rote Bete Glas, Sauerkraut, Apfelmus,
    Mehl|1 kg, Weizenmehl, Dinkelmehl, Vollkornmehl, Speisestärke, Zucker|1 kg, Puderzucker, brauner Zucker, Vanillezucker, Backpulver, Natron,
    Hefe, Trockenhefe, Kakaopulver, Schokotropfen, Kuvertüre, gemahlene Mandeln, gemahlene Haselnüsse, Kokosraspeln, Rosinen, Haferflocken|500 g,
    Müsli, Cornflakes, Granola, Chiasamen, Leinsamen, Sonnenblumenkerne, Kürbiskerne, Pinienkerne, Walnüsse, Cashews, Mandeln, Erdnüsse,
    Salz, Meersalz, Pfeffer, Paprikapulver, Curry, Kurkuma, Kreuzkümmel, Zimt, Muskat, Oregano, Basilikum getrocknet, Thymian getrocknet,
    Chiliflocken, Knoblauchpulver, Gemüsebrühe, Hühnerbrühe, Rinderbrühe, Brühwürfel, Olivenöl, Rapsöl, Sonnenblumenöl, Sesamöl, Kokosöl,
    Essig, Balsamico, Apfelessig, Sojasoße, Worcestersoße, Ketchup, Mayonnaise, Senf, süßer Senf, Remoulade, Grillsoße, BBQ-Soße, Sriracha,
    Tabasco, Pesto, Pesto Rosso, Currypaste, Honig, Marmelade, Erdbeermarmelade, Nutella, Nuss-Nougat-Creme, Erdnussbutter, Ahornsirup,
    Kaffeebohnen, Kaffee gemahlen, Kaffeepads, Kaffeekapseln, Instantkaffee, Tee, Schwarzer Tee, Grüner Tee, Pfefferminztee, Kräutertee,
    Früchtetee, Kakao, Fertigsuppe, Instantnudeln, Kartoffelpüree Pulver, Semmelbrösel, Paniermehl, Gelatine, Tortenguss, Puddingpulver,
    Wraps Vorrat, Taco-Shells, Zwieback Vorrat, Babybrei, Säuglingsnahrung`,
  Tiefkühl: `TK-Pizza, Tiefkühlpizza, Pommes|1 kg, Kroketten, Rösti, Kartoffelecken, TK-Gemüse, TK-Erbsen, TK-Spinat, TK-Brokkoli, TK-Beeren,
    TK-Kräuter, Fischstäbchen, Schlemmerfilet, TK-Garnelen, Chicken Nuggets, Hähnchen-Nuggets, TK-Lasagne, TK-Baguettes, Frühlingsrollen,
    Eis|1 l, Eiscreme, Vanilleeis, Schokoeis, Eis am Stiel, Eiswürfel, Blätterteig TK, TK-Brötchen, TK-Croissants, Germknödel, Maultaschen TK`,
  Getränke: `Wasser|6 x 1,5 l, Mineralwasser, Sprudelwasser, stilles Wasser, Apfelsaft, Orangensaft, Multivitaminsaft, Traubensaft, Apfelschorle,
    Cola, Cola Zero, Fanta, Sprite, Limonade, Eistee, Energy Drink, Tonic Water, Ginger Ale, Bitter Lemon, Malzbier, Bier|Kasten, Pils, Weizenbier,
    Radler, alkoholfreies Bier, Rotwein, Weißwein, Rosé, Sekt, Prosecco, Champagner, Aperol, Gin, Rum, Wodka, Whisky, Likör, Smoothie,
    Kokoswasser, Sirup, Holundersirup, Milchkaffee Drink`,
  'Süßes & Snacks': `Schokolade, Vollmilchschokolade, Zartbitterschokolade, Schokoriegel, Müsliriegel, Kekse, Butterkekse, Cookies, Gummibärchen,
    Fruchtgummi, Lakritz, Bonbons, Kaugummi, Chips, Paprikachips, Tortillachips, Salsa-Dip, Salzstangen, Brezeln Snack, Erdnussflips, Popcorn,
    Cracker, Nüsse Snack, Studentenfutter, Trockenobst, Pralinen, Marshmallows, Waffeln Snack, Lebkuchen, Spekulatius, Dominosteine, Stollen`,
  Drogerie: `Zahnpasta, Zahnbürste, Zahnseide, Mundspülung, Shampoo, Spülung, Duschgel, Seife, Flüssigseife, Handcreme, Bodylotion, Gesichtscreme,
    Sonnencreme, Deo, Rasierer, Rasierklingen, Rasierschaum, Toilettenpapier|8 Rollen, Klopapier, Feuchttücher, Taschentücher, Kosmetiktücher,
    Wattepads, Wattestäbchen, Tampons, Binden, Slipeinlagen, Windeln, Feuchttücher Baby, Babycreme, Pflaster, Kopfschmerztabletten, Ibuprofen,
    Paracetamol, Nasenspray, Halstabletten, Vitamintabletten, Desinfektionsmittel, Haargel, Haarspray, Haargummis, Nagellackentferner,
    Kontaktlinsenlösung, Lippenpflege, Make-up-Entferner, Abschminktücher, Kondome`,
  Haushalt: `Spülmittel, Spülmaschinentabs, Klarspüler, Spülmaschinensalz, Waschmittel, Colorwaschmittel, Feinwaschmittel, Weichspüler,
    Fleckentferner, Allzweckreiniger, Badreiniger, WC-Reiniger, Glasreiniger, Entkalker, Backofenreiniger, Scheuermilch, Schwämme, Spültücher,
    Mikrofasertücher, Putzlappen, Gummihandschuhe, Müllbeutel, Gelbe Säcke, Biomüllbeutel, Küchenrolle, Alufolie, Frischhaltefolie,
    Backpapier, Gefrierbeutel, Brotdosen, Servietten, Pappteller, Kerzen, Teelichter, Streichhölzer, Feuerzeug, Batterien AA, Batterien AAA,
    Glühbirne, LED-Lampe, Staubsaugerbeutel, Duftkerze, Raumspray, Insektenspray, Grillkohle, Anzünder, Blumenerde, Pflanzendünger`,
  Tier: `Katzenfutter, Katzenfutter nass, Katzenfutter trocken, Katzenstreu, Katzensnacks, Hundefutter, Hundefutter nass, Hundefutter trocken,
    Hundesnacks, Kauknochen, Kotbeutel, Vogelfutter, Fischfutter, Nagerfutter, Heu, Einstreu`,
};

export const GROCERIES = [];
for (const [category, text] of Object.entries(RAW)) {
  for (const entry of text.split(',').map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean)) {
    const [name, unit] = entry.split('|');
    GROCERIES.push({ name: name.trim(), category, unit: unit?.trim() || '' });
  }
}

const byName = new Map(GROCERIES.map((g) => [g.name.toLowerCase(), g]));

/** Kategorie aus der Datenbank: exakter Treffer, sonst längster enthaltener Begriff */
export function lookupGrocery(name) {
  const n = String(name || '').toLowerCase().trim();
  if (!n) return null;
  if (byName.has(n)) return byName.get(n);
  let best = null;
  for (const g of GROCERIES) {
    const k = g.name.toLowerCase();
    if (k.length >= 4 && (n.includes(k) || k.includes(n)) && (!best || k.length > best.name.length)) best = g;
  }
  return best;
}

/** Lohnt es sich, den Artikel zu merken? Nicht schon bekannt, kein Rezepttext wie "Knoblauch, fein gehackt" oder "Sesam (optional)" */
export const isLearnable = (name) => {
  const n = String(name || '').trim();
  return n.length >= 2 && n.length <= 60 && /\p{L}{2}/u.test(n) && !/[(),;:]|\soder\s/i.test(n) && !byName.has(n.toLowerCase());
};
