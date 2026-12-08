// Head-noun → emoji placeholder for backend foods without a photo.
//
// PORTED FROM THE PHONE APP — source of truth:
//   CalsTrack lib/features/add_meal/util/food_emoji_resolver.dart
// Keep the two maps in sync; the app's version is the reference.
//
// USDA descriptions follow `Head noun, qualifier, qualifier, …`, so the
// first comma-separated token is the real identity of the food
// ("Milk, fluid, nonfat..." → "milk"). Lookup is name-only — no category
// fallback. The map is small and deliberately curated: an ambiguous head
// noun ("seaweed") shows no emoji rather than a misleading one.
//
// The phone app only applies this to reference-database foods (its `fdc`
// source tag — FDC, BLS, …), which is the same gate used here; OFF
// products are branded and keep their photo or nothing.

/** Each emoji owns the head nouns it should match. Only the canonical
 *  singular forms are listed; regular `+s` plurals and space-collapsed
 *  multi-word variants are generated automatically (see `variantsOf`).
 *  Irregular plurals (-ies, -oes, fungus→fungi) are listed explicitly. */
const EMOJI_TO_NOUNS: Record<string, string[]> = {
  // dairy + eggs
  '🥛': [
    'milk',
    'cream',
    'buttermilk',
    'almond milk',
    'soy milk',
    'coconut milk',
    'rice milk',
    'oat milk',
  ],
  '🧀': ['cheese'],
  '🍦': ['yogurt', 'yoghurt', 'ice cream', 'frozen yogurt', 'milk dessert'],
  '🧈': ['butter', 'almond butter', 'sesame butter'],
  '🥚': ['egg'],

  // meat
  '🥩': ['beef', 'bison', 'venison', 'goat'],
  '🥓': ['pork', 'bacon'],
  '🍖': ['lamb', 'veal', 'game meat', 'ham'],
  '🍗': ['chicken'],
  '🦃': ['turkey'],
  '🦆': ['duck'],
  '🌭': ['sausage', 'hot dog'],

  // seafood
  '🐟': [
    'fish',
    'salmon',
    'tuna',
    'sea bass',
    'cod',
    'herring',
    'mackerel',
    'sardine',
    'fish oil',
  ],
  '🦐': ['shrimp', 'crustacean'],
  '🦀': ['crab', 'crab meat', 'seafood'],
  '🦞': ['lobster'],
  '🦪': ['mollusk', 'oyster', 'scallop', 'clam'],
  '🦑': ['squid'],
  '🍤': ['fried shrimp', 'tempura'],

  // grains + bread
  '🍞': ['bread'],
  '🥖': ['baguette'],
  '🥯': ['bagel'],
  '🥐': ['croissant'],
  '🍚': ['rice', 'wild rice', 'rice flour'],
  '🍝': ['pasta', 'spaghetti'],
  '🍜': ['noodle', 'ramen'],
  '🥣': ['cereal', 'cereals ready-to-eat', 'oatmeal'],
  '🌾': [
    'wheat flour',
    'oat',
    'bulgur',
    'couscous',
    'quinoa',
    'buckwheat',
    'buckwheat flour',
  ],
  '🥞': ['pancake', 'crepe'],
  '🧇': ['waffle'],
  '🫓': ['tortilla', 'flatbread'],

  // vegetables
  '🥔': ['potato', 'potatoes', 'potato flour'],
  '🍠': ['sweet potato', 'sweet potatoes', 'sweet potato flour'],
  '🌽': ['corn', 'maize', 'corn flour'],
  '🍅': ['tomato', 'tomatoes'],
  '🧅': [
    'onion',
    'shallot',
    'leek',
    'onion powder',
    'onion flake',
    'onion ring',
  ],
  '🧄': ['garlic', 'garlic powder'],
  '🥕': ['carrot'],
  '🥦': ['broccoli'],
  '🥬': ['cabbage', 'lettuce', 'salad green', 'greens', 'celery'],
  '🍃': ['spinach', 'kale', 'rucola', 'arugula', 'collard green'],
  '🥒': ['cucumber', 'pickle', 'zucchini', 'courgette'],
  '🌶️': ['pepper', 'chili'],
  '🍄': ['mushroom', 'fungus', 'fungi', 'truffle'],
  '🍆': ['eggplant', 'aubergine'],
  '🎃': ['squash', 'pumpkin', 'pumpkin flour'],
  '🥑': ['avocado', 'guacamole'],
  '🟢': [
    'pea',
    'pod',
    'edamame',
    'fava bean',
    'soybean',
    'soybean flour',
    'pea flour',
  ],
  '🫘': [
    'bean',
    'red bean',
    'black bean',
    'lima bean',
    'chickpea',
    'mung bean',
    'lentil',
  ],
  '🎍': ['bamboo shoot', 'asparagus'],
  '🌱': ['sprout', 'microgreen'],

  // fruit
  '🍎': ['apple', 'fruit salad'],
  '🍌': ['banana'],
  '🍊': ['orange', 'clementine', 'mandarin'],
  '🍋': ['lemon', 'lime'],
  '🍇': ['grape'],
  '🍓': ['strawberry', 'strawberries', 'raspberry', 'raspberries'],
  '🫐': ['blueberry', 'blueberries', 'blackberry', 'blackberries'],
  '🍒': ['cherry', 'cherries'],
  '🍉': ['watermelon'],
  '🍈': ['melon'],
  '🍍': ['pineapple'],
  '🥭': ['mango'],
  '🍑': ['peach', 'peaches', 'nectarine', 'apricot'],
  '🍐': ['pear'],
  '🥝': ['kiwi', 'kiwifruit'],
  '🥥': ['coconut', 'coconut water', 'coconut flour'],

  // nuts + seeds
  '🥜': ['nut', 'peanut', 'almond', 'walnut'],
  '🌰': [
    'seed',
    'chestnut',
    'chia seed',
    'flaxseed',
    'hemp seed',
    'sesame seed',
    'sunflower seed',
    'pumpkin seed',
  ],

  // sweets
  '🍬': ['candy', 'candies', 'sugar'],
  '🍫': ['chocolate', 'baking chocolate', 'cocoa', 'brownie'],
  '🍪': ['cookie', 'biscuit'],
  '🍰': ['cake', 'dessert', 'flan'],
  '🥧': ['pie', 'egg custard'],
  '🍩': ['donut', 'doughnut'],
  '🧁': ['cupcake', 'muffin'],
  '🍮': ['pudding'],
  '🍯': ['honey', 'syrup'],

  // fats + oils
  '🫒': ['oil', 'olive oil', 'olive'],

  // snacks
  '🍿': ['popcorn'],
  '🥨': ['pretzel', 'cracker'],
  '🍟': ['chip', 'fries', 'french fries', 'potato chip'],

  // composed dishes
  '🍕': ['pizza'],
  '🍔': ['burger', 'hamburger', 'fast food'],
  '🥪': ['sandwich', 'toast', 'french toast'],
  '🌮': ['taco'],
  '🌯': [
    'burrito',
    'wrap',
    'kebab',
    'gyro',
    'shawarma',
    'doner',
    'falafel wrap',
    'döner',
    'dürüm',
    'doner kebab',
  ],
  '🍛': ['curry', 'curry powder', 'butter chicken', 'biriyani'],
  '🧆': ['falafel'],
  '🍣': ['sushi', 'sashimi', 'nigiri', 'maki'],
  '🍙': ['rice ball', 'onigiri'],
  '🍘': ['rice cracker', 'senbei'],
  '🍲': ['soup', 'stew', 'chicken noodle'],
  '🥗': ['salad', 'salad dressing'],
  '🥟': ['dumpling', 'ravioli', 'pierogi'],
  '🍳': ['egg dish', 'omelette', 'frittata', 'quiche', 'fried egg'],

  // beverages
  '☕': ['coffee'],
  '🍵': ['tea'],
  '💧': ['water'],
  '🧃': [
    'juice',
    'orange juice',
    'apple juice',
    'grape juice',
    'grapefruit juice',
    'vegetable juice',
    'lemon juice',
    'lime juice',
    'cherry juice',
    'fruit juice',
    'carrot juice',
    'blackberry juice',
    'blueberry juice',
    'strawberry juice',
    'tomato juice',
    'cranberry juice',
  ],
  '🥤': ['soda', 'milkshake', 'beverage'],
  '🍺': ['beer'],
  '🍷': ['wine'],
  '🍸': ['cocktail'],
  '🥃': ['whiskey'],

  // baby and other
  '🍼': ['infant formula', 'babyfood'],
  '🧬': ['protein', 'protein powder', 'amino acid', 'supplement', 'rennin'],

  // condiments + others
  '🧂': ['salt'],
  '🥫': ['sauce', 'condiment', 'ketchup'],
  '🌿': [
    'spice',
    'cinnamon',
    'nutmeg',
    'clove',
    'cardamom',
    'cumin',
    'coriander',
    'paprika',
    'turmeric',
    'ginger',
  ],
};

/** For each noun yield the canonical form plus its regular `+s` plural;
 *  for multi-word nouns, also the no-space form and its `+s` plural, so
 *  "egg" auto-matches "eggs" and "olive oil" matches "olive oils" /
 *  "oliveoil" / "oliveoils". */
function* variantsOf(noun: string): Generator<string> {
  yield noun;
  yield `${noun}s`;
  if (noun.includes(' ')) {
    const flat = noun.replaceAll(' ', '');
    yield flat;
    yield `${flat}s`;
  }
}

/** Reverse lookup, built once at module init (a plain loop rather than a
 *  const map because of the generator). */
const NOUN_TO_EMOJI: Record<string, string> = {};
for (const [emoji, nouns] of Object.entries(EMOJI_TO_NOUNS)) {
  for (const noun of nouns) {
    for (const variant of variantsOf(noun)) {
      NOUN_TO_EMOJI[variant] = emoji;
    }
  }
}

/** The emoji for a food's head noun, or `null` when the noun isn't in the
 *  curated map — callers then show no emoji rather than a misleading one. */
export function resolveFoodEmoji(name: string | null | undefined): string | null {
  if (!name) return null;
  const head = name.split(',')[0].trim().toLowerCase();
  if (!head) return null;
  return NOUN_TO_EMOJI[head] ?? null;
}