// What a good pin looks like for each kind of content. The request prompt adds
// only the guides that fit the account and the requested links.
export type Guide =
  "crochet" | "food" | "home" | "printables" | "diy" | "other";

export const guides: Record<Guide, string> = {
  crochet: `CONTENT GUIDE: CROCHET AND KNITTING
Read first: open the pattern page, and its PDF when it is openly offered. Note the exact item, stitch, yarn weight, hook, size, skill level, what the maker receives, and free or paid. Use US crochet terms for a US audience.
Keep the same item: silhouette, proportions, construction, stitch pattern, motif count and placement, edging, buttons and ties. Small crochet color variations are allowed as inspiration; never present them as a sold option. Never invent an unseen back or fastening.
Photo look: real yarn fibers with slight fuzz, single stitches you can count, rows or rounds that follow the real construction, even gauge, soft window light, true colors, item filling 55 to 70% of the frame. Reject knit stitches on a crochet item, melted or merged stitches, a changed motif count, a felt, clay or plastic look, and floating straps.
Wearables: believable on-body fashion mockups on an adult model with the real fit, length, drape and thickness, plus some detail shots. Show children's items flat, on a hanger or on a shelf, without a child.
Formats to mix:
C1 Hero: the finished piece, close and sharp, in a styled scene.
C2 In real life: worn, on the bed, on the tree, on the table.
C3 Stitch close-up: texture fills the frame, with one short label.
C4 Gift or season: wrapped, or styled for a moment 30 to 60 days ahead.
C5 Color story: the same piece in 3 or 4 colorways.
C6 Idea list: a grid of 4 to 6 real items from this account or shop, with a big number.
C7 What you need: the piece beside its yarn and hook, with the true yarn weight and hook size.
C8 Pattern facts: the piece with 3 true facts, such as skill level, size and yarn.
C9 Styled two or three ways: only looks the source photos support.
C10 Quiet editorial: a beautiful photo and very few words.
Headlines that work: "Chunky Granny Cardigan", "Easy Bunny for Beginners" (only if the page says easy), "6 Crochet Collars to Make", "Crochet a Poinsettia for Christmas". Include the item and a search word such as crochet, pattern, amigurumi or granny square.
Description facts: the item, its stitch or yarn, who it suits or when to make it, and what opens after the click.
Boards: by item or theme, such as "Crochet Cardigan Patterns" or "Crochet Christmas Stockings".`,

  food: `CONTENT GUIDE: FOOD AND RECIPES
Read first: open the recipe and note the exact dish name, ingredients with amounts, real steps in order, total time, servings, cuisine, and any diet label the page itself uses. Use the audience's units; for the US, cups and °F.
Keep the same dish: same main ingredients, shape, cut, sauce color, toppings and garnish. Never show an ingredient the recipe does not use. Use tableware true to the cuisine: a tagine for a tagine, a skillet for a skillet dish.
Photo look: natural light from the side or back, one light direction, true appetizing colors, dish filling 60 to 75% of the frame, real texture such as char, glaze, crumbs, steam and juices. Use a 45 degree angle for height, soups and burgers, overhead for flat dishes and full tables, and a macro or cut-open view for the inside. Reject plastic shine, impossible melting, warped plates, doubled cutlery, blurry herbs and food you cannot name.
Formats to mix:
R1 Hero bite: one irresistible close-up of the finished dish.
R2 Overhead table: the dish in a real meal setting.
R3 Inside look: a cut, spoonful or pull that shows the texture.
R4 Step strip: 3 or 4 photos of real steps, in the right order.
R5 Recipe card: the hero plus 4 to 6 numbered real steps with short captions, made to be saved.
R6 Ingredients and result: only the real ingredients, beside the finished dish.
R7 Recipe list: a grid of 4 to 6 real recipes from this account or site, with a big number.
R8 The moment: weeknight dinner, meal prep, brunch, or a holiday 30 to 60 days ahead.
R9 Quick facts: the dish with its true time, servings or pan count.
R10 Serve it with: true pairings or storage help from the page.
Headlines that work: "Creamy Lemon Chicken Pasta", "One Pan Shakshuka", "Ready in 30 Minutes" (only if the total time says so), "What to Cook With Leftover Rice". Name the dish or the need in words people search.
Description facts: the taste and texture, 2 or 3 key ingredients, the true time or servings, when to serve it, and what opens after the click.
Boards: by dish, meal or occasion, such as "Easy Chicken Dinner Recipes" or "Moroccan Tagine Recipes".
Recipes need verified dish, ingredients, method and times. For a recipe pin without a link, check the method in two reliable sources, write it in your own words, keep safe cooking temperatures, and put enough on the pin to be useful. Never claim you tested it. No health, weight loss or medical promises.`,

  home: `CONTENT GUIDE: HOME AND DECOR
Read first: open the page and note the room, style name, size, colors, materials, the exact furniture or product with its measurements, the steps or cost if given, and what the visitor gets.
Keep the same room or product: layout, windows and doors, furniture shape, material, finish and color. Show a sold item unchanged and at its true size beside things people know. Say budget, renter friendly or small space only when the page supports it.
Photo look: camera at chest height, straight verticals, correct perspective, daylight from a window you can place, one light direction, layered textures such as linen, wood, stone and plants, and one or two lived-in details. The main idea fills 60 to 75% of the frame. Reject impossible architecture, stairs to nowhere, floating or merged furniture, cloned pillows, unreadable book spines and rooms too perfect to live in.
Formats to mix:
H1 Hero room: one view that makes people want to live there.
H2 Idea grid: 4 to 6 different real ideas, with a big number.
H3 Before and after: the same room from the same angle, only with the page's real photos.
H4 Close corner: a shelf, bedside, sink or entry styled in detail.
H5 How to style it: 3 or 4 simple steps in order.
H6 Color palette: the room beside its 4 or 5 colors or materials.
H7 Problem and fix: a dark hall, a tiny kitchen, no storage, and the idea that solves it.
H8 Get the look: the room with 4 to 6 labeled pieces.
H9 Season: the same home styled for a moment 30 to 60 days ahead.
H10 Quiet editorial: a beautiful room and very few words.
Headlines that work: "Small Entryway Ideas", "Cozy Reading Corner", "Warm Neutral Bedroom", "7 Tiny Bathroom Storage Ideas". Name the room and the style or problem.
Description facts: the room and style, 2 or 3 materials or colors, the problem it solves, who it suits, and what opens after the click.
Boards: by room and style, such as "Small Living Room Ideas" or "Modern Farmhouse Kitchens".
For a pin without a link, make the idea complete: name the colors, sizes or placement so people can copy it. Never present a made up room as a real client's home.`,

  printables: `CONTENT GUIDE: PRINTABLES, TEACHING FILES AND DIGITAL DESIGNS
Read first: open the real file or its previews. Note the type, pages, size, grade or user, subject or skill, file format, what is editable, the license if shown, and free or paid.
Keep the exact artwork, words, proportions and colors. Use genuine screenshots or page previews; never invent pages, results or included items. Tell worksheets, answers and covers apart. Digital mockups must not imply included shirts, mugs, devices or printed books.
Photo look: the real page large enough to understand on a phone, filling 60 to 75% of the frame, on a desk, clipboard, fridge, tablet or suitable product, with correct perspective, paper texture and soft daylight. Add a pencil, a cup or a hand only when it helps. Reject warped or curled text, fake readable words, wrong sums and extra pages.
Formats to mix:
P1 Hero page: the best page, big and clear.
P2 What is inside: 3 to 5 real pages fanned or in a grid.
P3 In use: filled in, on the wall, in a binder, or on a classroom table.
P4 Problem and fix: the messy week or hard lesson, and the page that helps.
P5 Close-up: the most useful part, large enough to read.
P6 Idea grid: 4 to 6 real files from this shop, with a big number.
P7 Season or school moment: 30 to 60 days ahead, such as back to school.
P8 Color versions: 2 or 3 real versions side by side.
P9 On a product: for artwork, a shirt, mug, tote or framed print that suits it.
P10 How it works: open, print, use, in 3 small pictures.
Headlines that work: "Weekly Meal Planner", "1st Grade Fraction Worksheets", "Funny Cat Mom PNG", "Printable Chore Chart for Kids". Name the file and its user.
Description facts: what the file is, who it is for, the skill or job it helps with, the true page count, size or format, and what opens after the click.
Boards: by use and user, such as "Second Grade Math Worksheets" or "Budget Planner Printables".
For a pin without a link, put the useful part on the pin itself, such as a real checklist or schedule with correct words. Never promise grades, income or results.`,

  diy: `CONTENT GUIDE: DIY AND CRAFTS
Read first: open the tutorial and note the materials with sizes, tools, real steps in order, drying or working time, skill level, cost if given, safety points and any template.
Keep the same finished project: materials, proportions, colors and joins. Never show a step, tool or part that is not in the tutorial.
Photo look: real materials with small handmade irregularities, a clean work surface, soft daylight from one side, true colors, the result filling 60 to 75% of the frame. Hands only when they are doing a real step, with correct fingers. Reject impossible joints, melted edges, glue without contact, tools used wrongly and factory perfect surfaces.
Formats to mix:
D1 Finished hero: the result, large, in the place it belongs.
D2 Step strip: 3 or 4 real steps, in the right order.
D3 Materials and result: what you need, beside the finished project.
D4 Before and after: the same object from the same angle, only when the tutorial shows it.
D5 Technique close-up: the fold, knot, stitch or brush stroke that matters.
D6 Idea grid: 4 to 6 real projects from this account or site, with a big number.
D7 Gift or season: made for a moment 30 to 60 days ahead.
D8 In use: on the wall, on the table, worn or given.
D9 Quick facts: the project with its true time, cost or number of materials.
D10 Three ways: the same project in 3 colors or materials the tutorial supports.
Headlines that work: "DIY Clay Candle Holder", "Paper Flower Wall Decor", "5 Mason Jar Gift Ideas", "No Sew Tote Bag" (only if it needs no sewing). Name the project and material.
Description facts: the project, 2 or 3 main materials, the true time or skill level, where to use it or who to give it to, and what opens after the click.
Boards: by project type or material, such as "Easy Paper Crafts" or "Air Dry Clay Projects".
For a pin without a link, check the method in two reliable sources and put enough steps on the pin to be useful. Keep safety points for heat, blades, resin, paint and small parts, and say adult help when children take part. Never claim you made it.`,

  other: `CONTENT GUIDE: ANY OTHER TOPIC
Read first: work out what this audience wants to learn, feel, buy or save, the words they search, and the real facts behind it. Look at which picture styles this topic uses on Pinterest and find one clear thing you can do better.
Keep the same subject: the same product, place, animal, person type or artwork as the source, with correct details. For sold designs, keep the exact artwork, words, proportions and colors.
Pick the medium that suits the subject: photography, illustration, chart, checklist or genuine screenshots. The subject fills 60 to 75% of the frame, with one light direction, true colors and one clear focus. Reject wrong anatomy, extra fingers, warped objects, fake readable text and stock photo smiles.
By topic:
Fashion and beauty: natural people, skin and fabric, true fit and shade, no body or skin promises.
Travel: show the named place truthfully, with real landmarks, season and routes.
Garden: the correct plant, leaf and flower, for a real season and climate.
Pets and animals: correct breed and anatomy, no false care or documentary claims.
Parenting and learning: a real age range, safe activities, no child who can be identified.
Money, health and fitness: general facts from official or expert sources, no promised results, no medical or financial advice.
Quotes: a verified author or your own words, with perfect spelling.
Formats to mix:
G1 Hero: the subject at its best, instantly clear.
G2 Numbered list: 4 to 7 true ideas, with a big number.
G3 How to: 3 or 4 steps in order.
G4 Close-up: the detail people would zoom into.
G5 Comparison: this or that, or a real before and after.
G6 Checklist: complete enough to save and use later.
G7 Season: a moment 30 to 60 days ahead.
G8 One surprising true fact, with its picture.
G9 Problem and fix: the exact struggle and the answer.
G10 Quiet editorial: a beautiful picture and very few words.
Headlines that work: name the exact subject and the payoff, such as "How to Calm a Scared Cat", "3 Days in Marrakech" or "Capsule Wardrobe for Fall".
Description facts: the subject, who it helps, 2 or 3 true details, when to use it, and what opens after the click.
Boards: by the topic people search, such as "Morocco Travel Tips", never "My pins" or "Ideas".
For a pin without a link, put the full useful idea on the pin and check its facts in two reliable sources.`,
};

const signs: [Exclude<Guide, "other">, RegExp][] = [
  [
    "crochet",
    /crochet|crocheted|\bknit|amigurumi|\byarn\b|granny.?square|ganchillo|h(ä|ae|a)keln|\bhaken\b|uncinetto|\btricot\b|كروشيه|كروشي/i,
  ],
  [
    "food",
    /recipe|\bfoods?\b|foodie|\bcook(ing|book|s)?\b|\bbak(e|ed|ing)\b|dessert|\bdinner|\blunch|breakfast|\bmeals?\b|cuisine|\bsnack|smoothie|\bcakes?\b|\bcookies?\b|\bdishes\b|chicken|\bbeef\b|\bsoups?\b|\bsalads?\b|\bpasta\b|\btagines?\b|couscous|\bcurry\b|\bpizza\b|recette|receta|rezept|ricett|وصفات|وصفة|طبخ|أكلات|حلويات/i,
  ],
  [
    "printables",
    /printable|planner|worksheet|lesson|teach(er|ing)|classroom|flash.?card|coloring.?page|clip.?art|\bsvg\b|\bpng\b|sublimation|template|digital.?(download|paper|file|design)/i,
  ],
  [
    "home",
    /home.?(decor|design|ideas)|\bdecor\b|interior|living.?room|bed.?room|bath.?room|entryway|farmhouse|furniture|organi[sz]ing/i,
  ],
  ["diy", /\bdiy\b|\bcrafts?\b|handmade|sewing|embroider|macram|woodwork/i],
];
function signOf(text: string): Guide | undefined {
  return signs.find(([, sign]) => sign.test(text))?.[0];
}

// A crochet account can still ask for one recipe link, so the links are read
// too. Two guides at most, to keep the request easy to follow.
export function chooseGuides(
  account: { niche?: string; category?: string },
  destinations: { url?: string; title?: string }[],
  notes = "",
): Guide[] {
  const found: Guide[] = [];
  const add = (guide?: Guide) => {
    if (guide && guide !== "other" && guide in guides && !found.includes(guide))
      found.push(guide);
  };
  const niche = account.niche || "";
  for (const [guide, sign] of signs) if (sign.test(niche)) add(guide);
  if (!found.length) add(account.category as Guide | undefined);
  const main = found.slice(0, 1);
  const wanted: Guide[] = [];
  for (const d of destinations) {
    const guide = signOf(`${d.title || ""} ${d.url || ""}`);
    if (guide && !main.includes(guide) && !wanted.includes(guide))
      wanted.push(guide);
  }
  const fromNotes = signOf(notes);
  const all = [
    ...new Set([
      ...main,
      ...wanted,
      ...found,
      ...(fromNotes ? [fromNotes] : []),
    ]),
  ];
  return all.length ? all.slice(0, 2) : ["other"];
}
