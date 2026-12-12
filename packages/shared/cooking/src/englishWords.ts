/**
 * The English allow-list for the whole-line test (plan 0016, KTD4): function words, units and a cooking vocabulary,
 * each inflected form listed because there is no stemmer. Number words are not here: they come from recipe-core's
 * lexicon, the one source of them.
 *
 * DESIGN PATTERN: Registry — a vocabulary read once into a set, the same shape as the unit table in recipe-core.
 *
 * ⛔ A word joins this list only by a reviewed change. A word that is also a common word of another recipe language
 * ("pan", "pour", "four", "in", "or", "no", "do", "an") needs a trap row in `englishLineRows.ts` whose other words are
 * foreign, so the line still fails. A deny-list of other languages' words cannot be closed, which is why this is an
 * allow-list: one unknown word gives today's alarm body.
 */
import { UNIT_SECONDS } from './durationWords.js';
import {
    FRACTION_WORD_DENOMINATORS,
    MULTIPLIER_WORDS,
    WHOLE_NUMBER_WORDS,
} from '@kitchensink/recipe-core/parsing/number-words';

/** Articles, pronouns, prepositions, conjunctions, auxiliaries and the other words every sentence is made of. */
const FUNCTION_WORDS = `
a an the this that these those it its they them their he she him her his hers we us our you your i me my mine one ones
and or but nor so yet if unless than as of in on at by for from to into onto onto off out over under up down with
without within about above across after again against ahead all almost along already also although always among
another any anyone anything around away back be because been before behind being below beneath beside besides between
beyond both can cannot could did do does doing done don't doesn't didn't isn't aren't wasn't weren't won't wouldn't
shouldn't couldn't can't haven't hasn't hadn't each either else enough even ever every everything few fewer first
further get gets getting got had has have having here how however if immediately instead is are was were will would
shall should may might must just last later least less like likely little many may more most much near nearly neither
never next no not nothing now often once only other others otherwise ought own per perhaps quite rather really same
second several since some something sometimes soon still such then there therefore thereby thus though through
throughout till together too toward towards until upon very well what whatever when whenever where whereas whether
which while who whom whose why yet again twice thrice
`;

/** Units of time, weight, volume, length and temperature, in English spellings only. */
const UNITS = `
h s day days week weeks overnight
gram grams g kg kilo kilos kilogram kilograms ounce ounces oz pound pounds lb lbs milligram milligrams mg
millilitre millilitres milliliter milliliters ml litre litres liter liters l cl dl cup cups tablespoon tablespoons
tbsp tbsps teaspoon teaspoons tsp tsps pint pints quart quarts gallon gallons fluid fl pinch pinches dash dashes
splash splashes drop drops handful handfuls bunch bunches sprig sprigs clove cloves slice slices piece pieces
inch inches cm centimetre centimetres centimeter centimeters mm millimetre millimetres millimeter millimeters
metre metres meter meters degree degrees celsius fahrenheit gas mark stick sticks can cans tin tins jar jars
packet packets pack packs knob knobs strip strips cube cubes sheet sheets stalk stalks head heads
`;

/** Verbs of the kitchen and the words that go with them, every form the recipes use. */
const VERBS = `
add adds added adding come comes came coming adjust adjusts adjusted adjusting allow allows allowed allowing arrange arranges arranged
arranging bake bakes baked baking baste bastes basted basting beat beats beaten beating blanch blanches blanched
blanching blend blends blended blending blitz blitzes blitzed blitzing boil boils boiled boiling bone bones boned
boning braise braises braised braising bread breads breaded breading break breaks broke broken breaking bring brings
brought bringing broil broils broiled broiling brown browns browned browning brush brushes brushed brushing build
builds built building bubble bubbles bubbled bubbling burn burns burned burnt burning butter butters buttered
buttering carve carves carved carving caramelise caramelised caramelize caramelized change changes changed changing
char chars charred charring check checks checked checking chill chills chilled chilling chop chops chopped chopping
clean cleans cleaned cleaning clear clears cleared clearing close closes closed closing coat coats coated coating
combine combines combined combining cook cooks cooked cooking cool cools cooled cooling core cores cored coring cover
covers covered covering crack cracks cracked cracking cream creams creamed creaming crimp crimps crimped crimping crisp
crisps crisped crisping crumble crumbles crumbled crumbling crush crushes crushed crushing cube cubed cubing cure cures
cured curing curdle curdles curdled curdling cut cuts cutting dab dabs dabbed dabbing deglaze deglazes deglazed
deglazing de-seed deseed deseeds deseeded deseeding devein deveins deveined deveining dice dices diced dicing dig digs
dip dips dipped dipping discard discards discarded discarding dissolve dissolves dissolved dissolving divide divides
divided dividing dot dots dotted dotting drain drains drained draining drape drapes draped draping draw draws drew
drawn drawing dress dresses dressed dressing dribble dribbles dribbled dribbling drizzle drizzles drizzled drizzling
drop dropped dropping dry dries dried drying dust dusts dusted dusting eat eats ate eaten eating empty empties
emptied emptying enjoy enjoys enjoyed enjoying ensure ensures ensured ensuring fan fans fanned fanning fill fills
filled filling fillet fillets filleted filleting finish finishes finished finishing fit fits fitted fitting flake
flakes flaked flaking flambe flambé flatten flattens flattened flattening flip flips flipped flipping flour flours
floured flouring fold folds folded folding form forms formed forming freeze freezes froze frozen freezing fry fries
fried frying garnish garnishes garnished garnishing gather gathers gathered gathering give gives gave given giving
glaze glazes glazed glazing go goes went gone going grate grates grated grating grease greases greased greasing grill
grills grilled grilling grind grinds ground grinding halve halves halved halving hang hangs hung hanging harden
hardens hardened hardening heat heats heated heating hold holds held holding hull hulls hulled hulling incorporate
incorporates incorporated incorporating infuse infuses infused infusing insert inserts inserted inserting invert
inverts inverted inverting join joins joined joining juice juices juiced juicing keep keeps kept keeping knead kneads
kneaded kneading lay lays laid laying leave leaves left leaving lengthen let lets letting lift lifts lifted lifting
light lights lit lighting line lines lined lining lower lowers lowered lowering macerate marinate marinates marinated
marinating mash mashes mashed mashing measure measures measured measuring melt melts melted melting mince minces
minced mincing mix mixes mixed mixing moisten moistens moistened moistening mound move moves moved moving need needs
needed needing oil oils oiled oiling open opens opened opening pack packs packed packing pan-fry pan-fries pan-fried
pan-frying parboil parboils parboiled parboiling pare pares pared paring pat pats patted patting peel peels peeled
peeling pick picks picked picking pierce pierces pierced piercing pinch pinched pinching pipe pipes piped piping place
places placed placing plunge plunges plunged plunging poach poaches poached poaching pound pounds pounded pounding
pour pours poured pouring powder preheat preheats preheated preheating prepare prepares prepared preparing press
presses pressed pressing prick pricks pricked pricking process processes processed processing proof proofs proofed
proofing prove proves proved proven proving puff puffs puffed puffing pull pulls pulled pulling pulse pulses pulsed
pulsing pulverise pulverize purée puree purees pureed pureeing push pushes pushed pushing put puts putting quarter
quarters quartered quartering rake reach reaches reached reaching read reads reading reduce reduces reduced reducing
refresh refreshes refreshed refreshing refrigerate refrigerates refrigerated refrigerating release releases released
releasing remove removes removed removing render renders rendered rendering repeat repeats repeated repeating replace
replaces replaced replacing rest rests rested resting retain retains retained retaining return returns returned
returning rinse rinses rinsed rinsing rise rises rose risen rising roast roasts roasted roasting roll rolls rolled
rolling rub rubs rubbed rubbing run runs ran running salt salts salted salting sauté saute sautés sautes sautéed
sauteed sautéing sauteing save saves saved saving savour savor scald scalds scalded scalding scatter scatters
scattered scattering scoop scoops scooped scooping score scores scored scoring scorch scorches scorched scorching
scrape scrapes scraped scraping scrub scrubs scrubbed scrubbing sear sears seared searing season seasons seasoned
seasoning seed seeds seeded seeding separate separates separated separating serve serves served serving set sets
setting settle settles settled settling shake shakes shook shaken shaking shape shapes shaped shaping sharpen
sharpens sharpened sharpening shave shaves shaved shaving shell shells shelled shelling shred shreds shredded
shredding shuck shucks shucked shucking sift sifts sifted sifting simmer simmers simmered simmering sit sits sat
sitting skim skims skimmed skimming skin skins skinned skinning slice sliced slicing slide slides slid sliding slip
slips slipped slipping smash smashes smashed smashing smoke smokes smoked smoking smooth smooths smoothed smoothing
snip snips snipped snipping soak soaks soaked soaking soften softens softened softening spoon spoons spooned
spooning spoil spoils spoiled spoilt spoiling spray sprays sprayed spraying spread spreads spreading sprinkle
sprinkles sprinkled sprinkling squash squashes squashed squashing squeeze squeezes squeezed squeezing stand stands
stood standing steam steams steamed steaming steep steeps steeped steeping stew stews stewed stewing stick sticks
stuck sticking stir stirs stirred stirring stir-fry stir-fries stir-fried stir-frying store stores stored storing
strain strains strained straining stretch stretches stretched stretching strip stuff stuffs stuffed stuffing sweat
sweats sweated sweating sweeten sweetens sweetened sweetening swirl swirls swirled swirling tap taps tapped tapping
taste tastes tasted tasting tear tears tore torn tearing tell tells told telling temper tempers tempered tempering
tenderise tenderize thaw thaws thawed thawing thicken thickens thickened thickening thin thins thinned thinning
thread threads threaded threading throw throws threw thrown throwing tie ties tied tying tilt tilts tilted tilting
tip tips tipped tipping toast toasts toasted toasting toss tosses tossed tossing top tops topped topping tie transfer
transfers transferred transferring trim trims trimmed trimming truss trusses trussed trussing try tries tried trying
tuck tucks tucked tucking turn turns turned turning twist twists twisted twisting unmould unmold unwrap unwraps
unwrapped unwrapping use uses used using vent vents vented venting wait waits waited waiting warm warms warmed
warming wash washes washed washing watch watches watched watching wedge wedges wedged wedging weigh weighs weighed
weighing whip whips whipped whipping whisk whisks whisked whisking wilt wilts wilted wilting wipe wipes wiped wiping
work works worked working wrap wraps wrapped wrapping zest zests zested zesting
`;

/** Adjectives, adverbs and the state words of food, including the doneness cues of the cue reader. */
const DESCRIBING = `
about absorbed additional airtight al dente alive ample bad bare big bigger biggest bitter bite-size bite-sized
bits black blackened blistered bloom blushing bold bone-dry bottom bright brittle broad brown brownish bubbly
bubbling bumpy burnished buttery cake-like careful carefully chewy chilly chunky clean clear clumpy coarse coarsely
cold colourful colorful common completely cooked cool copious cosy creamy crisp crispy crumbly crunchy crusty crushed
curdled dark darker darken darkens darkened deep deeply delicate dense different difficult dim direct dirty distinct
double dried drier dripping dry dull each easily easy edible effortless elastic empty enough entire entirely equal
equally even evenly exact exactly excess excessive extra extremely fairly fatty firm firmly fine finely fine-grained
first fixed flaky flat flexible floppy fluffy foamy fragrant fresh freshly frothy full fully gentle gently glassy
glossy golden good gooey grainy great green greasy gritty hard harder hardly heavy heavily high higher highest hollow
hot hotter huge icy ideal inner inside intact internal juicy keen large larger largest lazy leftover light lightly
limp liquid little lively long longer loose loosely lukewarm lumpy mashed medium mellow melted messy middle mild milky
moist moderate moderately molten more mostly mushy nearly neat nice nutty oily old opaque open orange outer outside
overcooked overnight pale paler partially partly pasty perfect perfectly pink plain plenty plump pointed pooled poor
pretty prone puffy pure quick quickly quiet quite radiant rapid rapidly rare raw ready real recently red regular
rested rich ripe risen roasted robust rolling rough roughly round rubbery runny safe same savoury savory scant
scorching sealed secure semi-soft semi-firm sharp shiny short shallow shimmering shiny sizzling slight slightly
slimy slippery slow slowly small smaller smallest smoky smooth snug soft softer softly soggy solid sound sour spicy
spongy sprightly squishy stale steady steaming sticky stiff still straight strong stringy sturdy subtle sudden
sufficient sugary sunken super sweet sweeter swollen tacky tangy tart tender tenderly thick thicker thickly thin
thinly thorough thoroughly tight tightly tiny toasted tough translucent transparent tricky true turned ultra
uncooked uncovered under-done undercooked underneath uneven unevenly unsalted unsweetened upright vigorously warm
warmer watery wet whole wide widely wild wilted wobbly wooden worth wrinkled yellow young
`;

/** Equipment, parts of food and places in the kitchen. */
const THINGS = `
peak peaks air-fryer airfryer apron aluminium aluminum baking basin basket bag baggie bain-marie bar base basin bat baster beaker
bench blade blender board boiler bone bones bottle bowl bowls box brick broiler brush bubble bubbles bucket burner
butcher cabinet cake cast casserole cavity ceramic chopper chopstick chopsticks circle cleaver clingfilm cloth colander
container cooker cookie cooktop cooler cord counter cracker crock crockpot crown crumb crumbs crust crusts cupboard
curve cutter cutlery dish dishes disk disc dough drawer dutch edge edges end ends fat fan filling film fingers fingertip
fingertips fire flame flames flan floor foil fold food fork forks frame freezer fridge frying frypan gap glass glove
gloves grain grate grater grid griddle grill grille grip grease handle handles heat heatproof hob holes hook horizon
inside insert interior jug juice kettle kitchen knife knives lace ladle lamp layer layers leaf leaves lid lids line
liquid loaf lump lumps machine mandoline mark marks mat mesh microwave middle mill mitt mitts mixer mixture mold
mould mortar muffin napkin needle nonstick non-stick oven ovens pail pan pans paper parchment paste pastry peeler
pestle pin pins pipe pit plastic plate plates platter pocket pot pots pouch pressure processor proof pump rack racks
ramekin ramekins rim ring rings roaster rolling room rope rotation round rounds sauce saucepan saucepans scale
scissors scoop scraper screen seal seam shaker sheet shelf shelves sieve sink skewer skewers skillet skin sleeve
slotted slow slice spatula spice spoon spoons spout sprayer spring sprinkler square squares stand steamer stem stick
stock stockpot stove stovetop strainer string surface table tablecloth tag tail tank tart tester thermometer thickest
thumb tin tins tip tongs tool tools top towel towels tray trays trivet tube tweezers underside utensil vessel wall
water wedge whisk wire wok wood wooden worktop wrap zip
`;

/** Food and drink an English recipe names, in singular and plural, and the kinds that are English words. */
const FOOD = `
almond almonds anchovy anchovies anise apple apples apple-sauce applesauce apricot apricots artichoke artichokes
asparagus aubergine aubergines avocado avocados bacon bagel bagels baguette bakewell banana bananas barley basil
batter bay bean beans beef beet beetroot beets berry berries biscuit biscuits black-eyed blackberry blackberries
blueberry blueberries bran brandy bread breadcrumbs breadcrumb breast breasts brie brisket broccoli broth brownie
brownies bulb bulgur burger burgers butter buttermilk butternut cabbage cake cakes calamari cardamom carrot carrots
cashew cashews casserole cauliflower caviar celery cereal chard cheddar cheese cheeses cherry cherries chestnut
chestnuts chicken chickens chickpea chickpeas chilli chilli chillies chilies chili chile chives chocolate chop chops
chorizo chowder cider cilantro cinnamon citrus clam clams clementine cloves coating cob cocoa coconut cod coffee
cola coleslaw collard compote condiment cookie cookies cordial coriander corn cornbread cornflour cornmeal cornstarch
courgette courgettes couscous crab crabs cracker crackers cranberry cranberries cream crouton croutons crumble
crumpet cucumber cucumbers cumin curd currant currants curry custard cutlet cutlets dairy damson date dates dill dip
dough doughnut doughnuts dressing drumstick drumsticks duck dumpling dumplings egg eggs eggplant elderflower endive
essence extract fat fennel feta fig figs fish flank flatbread flour fondant frankfurter frosting fruit fruits fudge
garlic garnish gelatin gelatine giblets ginger gingerbread glaze gnocchi goat goose gooseberry gooseberries grain
grains grape grapes grapefruit gravy greens ground gruyère gruyere guacamole haddock halibut ham hamburger hazelnut
hazelnuts herb herbs herring honey hummus ice icing jam jelly juice kale kebab kebabs ketchup kidney kidneys kiwi
lamb lard lasagne lasagna leek leeks lemon lemons lentil lentils lettuce lime limes liver lobster loaf mackerel
mango mangoes maple margarine marjoram marmalade marrow marshmallow marshmallows mascarpone mayonnaise meal meat
meatball meatballs meats melon melons meringue milk millet mince mint mints miso molasses mozzarella muffin muffins
mushroom mushrooms mussel mussels mustard mutton noodle noodles nut nutmeg nuts oat oats oatmeal oil olive olives
omelette omelet onion onions orange oranges oregano oyster oysters pancake pancakes paprika parmesan parsley parsnip
parsnips pasta pastry pate pea peach peaches peanut peanuts pear pears peas pecan pecans pepper peppers peppercorn
peppercorns pesto pickle pickles pie pies pineapple pistachio pistachios pita pizza plantain plum plums polenta
pomegranate pork porridge potato potatoes poultry prawn prawns preserve preserves prune prunes pudding pumpkin
quail quiche radish radishes raisin raisins raspberry raspberries ravioli relish rhubarb rib ribs rice ricotta
risotto roll rolls rosemary roux rum rye saffron sage salad salads salami salmon salsa salt sardine sardines sauce
sauces sausage sausages scallion scallions scallop scallops scone scones seafood seasoning seed seeds semolina
sesame shallot shallots sherry shortbread shortcrust shrimp shrimps skin soda sorbet soup soups sour sourdough soy
spaghetti spice spices spinach sponge sprout sprouts squash squid steak steaks stew stock strawberry strawberries
stuffing suet sugar sultana sultanas sundae swede sweetcorn syrup taco tacos tahini tarragon tart tea thigh thighs
thyme toast toffee tofu tomato tomatoes tortilla tortillas treacle tripe trout truffle tuna turkey turmeric turnip
turnips vanilla veal vegetable vegetables venison vinegar waffle waffles walnut walnuts watercress watermelon wheat
whey wine wings yam yeast yoghurt yogurt yolk yolks white whites zucchini
`;

/** Words of quantity, order, direction and time that recipe lines use around the verbs. */
const QUANTITY_AND_ORDER = `
amount amounts approximately around bit bits both couple couples dozen extra final half halves hundred lot lots
majority middle minimum maximum mixture number most multiple none part parts portion portions quantity quarter
quarters remaining rest remainder roughly several single size sizes some spoonful spoonfuls stage step steps
sufficient third thirds thousand total whole afternoon evening morning night noon midnight moment moments time times
while period point points texture temperature temperatures
way ways side sides back front left right centre center centres centers middle top bottom edge edges corner corners
inside outside upper lower both either
`;

/** Words that name the cook's own checks, so the cue clause and its qualifiers read. */
const CHECKS = `
cue cues sign signs test tests tester testing thermometer probe skewer toothpick toothpicks knife fork finger
colour color shade doneness juices juice done ready enough done cooked-through
`;

/** Loanwords an English recipe keeps, listed in NFC with their accents. */
const LOANWORDS = `
sauté sautéed sautéing sautés purée puréed flambé flambéed crème fraîche café entrée fillet jalapeño
`;

const NUMBER_WORDS: readonly string[] = [
    ...UNIT_SECONDS.keys(),
    ...WHOLE_NUMBER_WORDS.keys(),
    ...MULTIPLIER_WORDS.keys(),
    ...FRACTION_WORD_DENOMINATORS.keys(),
];

const split = (text: string): readonly string[] => text.split(/\s+/u).filter((word) => word !== '');

/** The one list. A word is on it when a cook's English line may hold it. */
export const ENGLISH_LINE_WORDS: ReadonlySet<string> = new Set(
    [
        ...split(FUNCTION_WORDS),
        ...split(UNITS),
        ...split(VERBS),
        ...split(DESCRIBING),
        ...split(THINGS),
        ...split(FOOD),
        ...split(QUANTITY_AND_ORDER),
        ...split(CHECKS),
        ...split(LOANWORDS),
        ...NUMBER_WORDS,
    ].map((word) => word.normalize('NFC')),
);
