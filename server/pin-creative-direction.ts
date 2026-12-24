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
Read first: note the room, style, colors, materials, sizes and what the page really offers.
Photo look: believable rooms with straight verticals, correct perspective, furniture that could exist, natural light and a lived-in detail or two. Reject impossible architecture, floating objects and repeated clone decor.
Formats to mix: H1 hero room, H2 idea grid with a number, H3 before and after of the same room, H4 close-up of a material or corner, H5 styling steps, H6 color palette from the room, H7 small space fix, H8 season 30 to 60 days ahead, H9 quiet editorial.
Headlines that work: "Small Entryway Ideas", "Cozy Reading Corner", "Warm Neutral Bedroom". Name the room and the style or problem.
Boards: by room and style, such as "Small Living Room Ideas".`,

  printables: `CONTENT GUIDE: PRINTABLES, TEACHING FILES AND DIGITAL DESIGNS
Read first: open the real file or its previews. Note the type, pages, size, grade or user, file format, what is editable, and free or paid.
Keep the exact artwork, words, proportions and colors. Use genuine screenshots or page previews; never invent pages, results or included items. Tell worksheets, answers and covers apart. Digital mockups must not imply included shirts, mugs, devices or printed books.
Photo look: the real page large enough to understand on a phone, on a desk, clipboard, tablet or suitable product, with correct perspective and paper texture. Reject warped pages and fake readable text.
Formats to mix: P1 hero page, P2 what is inside with 3 to 5 real pages, P3 in use, P4 problem and fix, P5 close-up of the most useful part, P6 idea grid with a number, P7 season or school moment 30 to 60 days ahead, P8 two or three color versions, P9 for artwork: a shirt, mug, tote or framed print that suits it.
Headlines that work: "Weekly Meal Planner", "1st Grade Fraction Worksheets", "Funny Cat Mom PNG". Name the file and its user.
Boards: by use and user, such as "Second Grade Math Worksheets".`,

  diy: `CONTENT GUIDE: DIY AND CRAFTS
Read first: note the materials, tools, real steps in order, time, skill level, safety points and any template.
Keep the same finished project, materials and proportions. Never show a step that is not in the tutorial.
Photo look: real materials with small handmade irregularities, a clean work surface, natural light, the result large and clear. Reject impossible joints, melted edges and tools used wrongly.
Formats to mix: D1 finished hero, D2 step strip with 3 or 4 real steps, D3 materials and result, D4 before and after, D5 detail of the technique, D6 idea grid with a number, D7 gift or season 30 to 60 days ahead, D8 in use at home.
Headlines that work: "DIY Clay Candle Holder", "Paper Flower Wall Decor", "5 Mason Jar Gift Ideas". Name the project and material.
Boards: by project type, such as "Easy Paper Crafts".`,

  other: `CONTENT GUIDE: ANY OTHER TOPIC
Read first: work out what the audience wants to learn, feel, buy or save, and the real facts behind it.
Pick the medium that suits the subject: photography, illustration, chart, checklist or genuine screenshots. Animals need correct anatomy and no false care or documentary claims. Fashion and beauty need natural people and fabric. Travel must show the named place truthfully. Quotes need a verified author or your own words. For sold designs, keep the exact artwork, words, proportions and colors.
Formats to mix: G1 hero, G2 numbered list, G3 step or how-to, G4 close-up, G5 comparison or before and after, G6 checklist to save, G7 season 30 to 60 days ahead, G8 one surprising true fact, G9 quiet editorial.
Headlines that work: name the exact subject and the payoff, such as "How to Calm a Scared Cat" or "3 Days in Marrakech".
Boards: by the topic people search, never "My pins" or "Ideas".`,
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
