// The 20 made-up sample documents. Every business, address, person and number is invented.
// Amounts left out of a summary line are computed by the generator (see render.ts), so the data
// can't drift out of step with itself. A deliberately wrong amount is written explicitly and must
// be declared in `expectFlag`, or the generator refuses to render it.

export type Role =
  | "subtotal" // printed subtotal (auto: sum of items)
  | "tax" // tax added on top (auto: rate × base)
  | "tax_included" // tax already inside the prices (shown for information, not added)
  | "discount" // reduction after the subtotal (positive number, printed with a minus)
  | "fee" // shipping, service charge, delivery
  | "tip"
  | "total" // the purchase total (auto: subtotal − discount + fees + tax + tip)
  | "payment" // card, cash or gift card tendered
  | "change"
  | "balance" // amount still owed after a payment
  | "info"; // any other printed amount (e.g. a pre-tip "Amount")

export interface SummaryLine {
  label: string;
  role: Role;
  amount?: number; // omit to compute
  rate?: number; // for tax / tax_included
  base?: number; // tax base, if not the subtotal less discounts
  hand?: boolean; // written by hand
  bold?: boolean;
}

export interface DateLine {
  label?: string;
  text: string; // as printed
  iso?: string; // set on the one date that counts as "the date"
}

export interface Look {
  font?: string;
  fontSize?: number;
  width?: number; // CSS px
  ink?: string;
  paper?: string;
  backdrop?: string; // what the document lies on
  rotate?: number; // degrees, in plane
  tiltX?: number; // degrees, perspective tilt
  tiltY?: number;
  blur?: number; // px
  contrast?: number;
  brightness?: number;
  fadeBottom?: number; // 0..1, thermal fade towards the bottom
  noise?: number; // 0..1, paper grain
  creases?: boolean;
  shadow?: boolean; // a hand or phone shadow across a corner
  stainOn?: "total" | "subtotal" | "tax";
  scale?: number; // device pixel ratio: lower = low-resolution photo
  quality?: number; // JPEG quality
  letterSpacing?: number; // px
}

export interface DocSpec {
  id: string;
  title: string; // shown in the picker
  kind: "receipt" | "invoice";
  difficulty: "easy" | "medium" | "hard";
  tests: string; // what the document is designed to trip up
  currency: string;
  currencyAfter?: boolean;
  decimal?: "." | ",";
  merchant: string; // as printed at the top
  merchantStyle?: "plain" | "logo";
  merchantSub?: string; // small line under a logo
  merchantAccept?: string[]; // other names that count as correct
  header?: string[];
  dates: DateLine[];
  invoiceNumber?: string;
  billTo?: string;
  items: { description: string; qty?: number; amount: number }[];
  summary: SummaryLine[];
  footer?: string[];
  expectFlag?: string; // a doubt the pipeline should raise on this document
  look?: Look;
}

const thermal: Look = { font: '"Courier New", monospace', fontSize: 14, width: 330 };

export const docs: DocSpec[] = [
  {
    id: "d01-cafe",
    title: "Café receipt",
    kind: "receipt",
    difficulty: "easy",
    tests: "clean baseline",
    currency: "$",
    merchant: "Halfmoon Coffee Co.",
    header: ["221 Larkspur St", "Fernwood, CA 94000"],
    dates: [{ text: "06/09/2026 09:12", iso: "2026-06-09" }],
    items: [
      { description: "Flat White", amount: 4.5 },
      { description: "Almond Croissant", amount: 3.95 },
      { description: "Sparkling Water", amount: 2.75 },
    ],
    summary: [
      { label: "Subtotal", role: "subtotal" },
      { label: "Tax 9%", role: "tax", rate: 0.09 },
      { label: "TOTAL", role: "total", bold: true },
    ],
    footer: ["Thanks for stopping by!"],
    look: { ...thermal },
  },
  {
    id: "d02-invoice",
    title: "Joinery invoice",
    kind: "invoice",
    difficulty: "easy",
    tests: "clean invoice baseline, pounds",
    currency: "£",
    merchant: "Brackenfield Joinery Ltd",
    header: ["4 Tanner's Yard", "Wexham WX2 7LB"],
    invoiceNumber: "BJ-1187",
    dates: [
      { label: "Invoice date", text: "12 October 2026", iso: "2026-10-12" },
      { label: "Due date", text: "11 November 2026" },
    ],
    billTo: "Ms R. Okafor, 19 Sorrel Close, Wexham",
    items: [
      { description: "Oak shelving, supply and fit", amount: 420 },
      { description: "Materials", amount: 186.5 },
      { description: "Call-out fee", amount: 45 },
    ],
    summary: [
      { label: "Subtotal", role: "subtotal" },
      { label: "VAT 20%", role: "tax", rate: 0.2 },
      { label: "Total due", role: "total", bold: true },
    ],
    footer: ["Payment by bank transfer within 30 days."],
    look: { font: "Georgia, serif", fontSize: 14, width: 640 },
  },
  {
    id: "d03-grocery",
    title: "Long grocery receipt",
    kind: "receipt",
    difficulty: "medium",
    tests: "14 items, small print, tax on only two items, skew and grain",
    currency: "$",
    merchant: "RIVERSIDE FRESH FOODS",
    header: ["1730 Delta Pkwy", "Store 0221  Lane 4"],
    dates: [{ text: "2026-07-19 18:03", iso: "2026-07-19" }],
    items: [
      { description: "APPLES GALA 3LB", amount: 4.47 },
      { description: "BREAD MULTIGRAIN", amount: 3.29 },
      { description: "OAT MILK 64OZ", amount: 4.19 },
      { description: "YOGURT GREEK 32OZ", amount: 5.99 },
      { description: "CARROTS 2LB", amount: 1.89 },
      { description: "CHICKEN THIGHS", amount: 8.42 },
      { description: "RICE JASMINE 5LB", amount: 7.49 },
      { description: "BLACK BEANS", qty: 3, amount: 2.97 },
      { description: "COFFEE BEANS 12OZ", amount: 9.99 },
      { description: "DISH SOAP  T", amount: 3.79 },
      { description: "PAPER TOWELS 6PK  T", amount: 8.99 },
      { description: "ONIONS YELLOW", amount: 2.18 },
      { description: "LEMONS", qty: 4, amount: 2.0 },
      { description: "CEREAL OAT", amount: 4.29 },
    ],
    summary: [
      { label: "SUBTOTAL", role: "subtotal" },
      { label: "TAX 7.0% ON 12.78", role: "tax", rate: 0.07, base: 12.78 },
      { label: "TOTAL", role: "total", bold: true },
      { label: "VISA ****2209", role: "payment", amount: 70.84 },
    ],
    footer: ["ITEMS 18", "T = TAXABLE ITEM"],
    look: { ...thermal, fontSize: 12.5, width: 300, rotate: 2.5, blur: 0.6, noise: 0.25, contrast: 0.92 },
  },
  {
    id: "d04-oyster-bar",
    title: "Faded restaurant receipt with tip",
    kind: "receipt",
    difficulty: "medium",
    tests: "faded thermal print, tip line",
    currency: "$",
    merchant: "Saltmarsh Oyster Bar",
    header: ["2 Quay Street", "Ellery Point, ME 04000"],
    dates: [{ text: "Fri Sep 4 2026 8:41 PM", iso: "2026-09-04" }],
    items: [
      { description: "Oysters (dozen)", amount: 36 },
      { description: "Crab Cakes", amount: 17.5 },
      { description: "Clam Linguine", amount: 24 },
      { description: "IPA", qty: 2, amount: 16 },
    ],
    summary: [
      { label: "Subtotal", role: "subtotal" },
      { label: "Meals Tax 7%", role: "tax", rate: 0.07 },
      { label: "Tip", role: "tip", amount: 18 },
      { label: "TOTAL", role: "total", bold: true },
    ],
    footer: ["Server: Imani   Table 7"],
    look: { ...thermal, rotate: -1.5, blur: 0.4, contrast: 0.55, brightness: 1.15, fadeBottom: 0.35 },
  },
  {
    id: "d05-total-mismatch",
    title: "Hardware receipt that doesn't add up",
    kind: "receipt",
    difficulty: "hard",
    tests: "printed total is $1.00 more than subtotal + tax",
    currency: "$",
    merchant: "Ironbark Hardware",
    header: ["980 Quarry Rd", "Tamsin Falls, WA 98000"],
    dates: [{ text: "11/03/26", iso: "2026-11-03" }],
    items: [
      { description: "Hinges 2pk", amount: 7.98 },
      { description: "Wood Glue 8oz", amount: 5.49 },
      { description: "Drill Bit Set", amount: 19.99 },
      { description: "MEMBER DISCOUNT", amount: -3 },
    ],
    summary: [
      { label: "Subtotal", role: "subtotal" },
      { label: "Tax 8.25%", role: "tax", rate: 0.0825 },
      { label: "TOTAL", role: "total", amount: 33.97, bold: true }, // correct would be 32.97
    ],
    footer: ["Returns within 90 days with receipt"],
    expectFlag: "totals don't add up",
    look: { ...thermal, rotate: 1, blur: 0.5, contrast: 0.85 },
  },
  {
    id: "d06-deli-lowres",
    title: "Blurry low-resolution deli receipt",
    kind: "receipt",
    difficulty: "hard",
    tests: "low resolution, heavy blur, strong JPEG compression",
    currency: "$",
    merchant: "Maple Street Deli",
    header: ["58 Maple St", "Grantham, NH 03000"],
    dates: [{ text: "10/21/2026 12:37", iso: "2026-10-21" }],
    items: [
      { description: "Turkey Club", amount: 11.25 },
      { description: "Tomato Soup", amount: 5.5 },
      { description: "Iced Tea", amount: 2.95 },
    ],
    summary: [
      { label: "Subtotal", role: "subtotal" },
      { label: "Tax 6%", role: "tax", rate: 0.06 },
      { label: "TOTAL", role: "total", bold: true },
    ],
    look: { ...thermal, rotate: -2, blur: 0.75, scale: 0.9, quality: 42, noise: 0.2 },
  },
  {
    id: "d07-gift-card",
    title: "Gift card and balance due",
    kind: "receipt",
    difficulty: "hard",
    tests: "\"Balance due\" and card payment printed after the real total",
    currency: "$",
    merchant: "Bramble & Birch Home",
    header: ["14 Wren Arcade", "Linden Park, NY 12000"],
    dates: [{ text: "11/27/2026 15:20", iso: "2026-11-27" }],
    items: [
      { description: "Linen Napkins 4pk", amount: 18 },
      { description: "Cedar Candle", amount: 14.5 },
      { description: "Ceramic Mug", amount: 12 },
    ],
    summary: [
      { label: "Subtotal", role: "subtotal" },
      { label: "Sales Tax 8.875%", role: "tax", rate: 0.08875 },
      { label: "TOTAL", role: "total", bold: true },
      { label: "GIFT CARD ****5521", role: "payment", amount: 30 },
      { label: "BALANCE DUE", role: "balance", amount: 18.45, bold: true },
      { label: "VISA ****8812", role: "payment", amount: 18.45 },
    ],
    look: { ...thermal, rotate: 0.8 },
  },
  {
    id: "d08-cash-change",
    title: "Corner shop, paid in cash",
    kind: "receipt",
    difficulty: "medium",
    tests: "cash tendered and change are bigger than the total",
    currency: "$",
    merchant: "Corner Stop Market",
    header: ["3 Fulton Ave"],
    dates: [{ text: "08/15/26 22:14", iso: "2026-08-15" }],
    items: [
      { description: "Bottled Water", amount: 1.79 },
      { description: "Potato Chips", amount: 2.49 },
      { description: "Energy Drink", amount: 3.29 },
      { description: "Gum", amount: 1.59 },
    ],
    summary: [
      { label: "Subtotal", role: "subtotal" },
      { label: "Tax 6.25%", role: "tax", rate: 0.0625 },
      { label: "TOTAL", role: "total", bold: true },
      { label: "CASH", role: "payment", amount: 20 },
      { label: "CHANGE", role: "change", amount: 10.27 },
    ],
    look: { ...thermal, fontSize: 13, width: 290, rotate: -1, noise: 0.15 },
  },
  {
    id: "d09-farm-stall",
    title: "Handwritten farm-stall receipt",
    kind: "receipt",
    difficulty: "medium",
    tests: "fully handwritten, no subtotal or tax",
    currency: "$",
    merchant: "Hillcrest Orchard",
    header: ["Saturday market, stall 14"],
    dates: [{ text: "Oct 3, 2026", iso: "2026-10-03" }],
    items: [
      { description: "Honeycrisp 3 lb", amount: 7.5 },
      { description: "Cider ½ gal", amount: 8 },
      { description: "Apple butter", amount: 9 },
    ],
    summary: [{ label: "Total", role: "total", bold: true }],
    footer: ["Thank you! See you next week"],
    look: { font: '"Noteworthy", "Bradley Hand", cursive', fontSize: 17, width: 320, ink: "#1d3a8a", paper: "#fffdf2", rotate: -2.5 },
  },
  {
    id: "d10-cafe-euro",
    title: "German café receipt (euro, VAT included)",
    kind: "receipt",
    difficulty: "hard",
    tests: "comma decimals, euro after the amount, DD.MM.YYYY date, VAT included not added",
    currency: "€",
    currencyAfter: true,
    decimal: ",",
    merchant: "Café Lindenhof",
    merchantAccept: ["Lindenhof"],
    header: ["Lindenallee 12", "12345 Musterstadt"],
    dates: [{ text: "03.04.2026 14:05", iso: "2026-04-03" }],
    items: [
      { description: "Cappuccino", qty: 2, amount: 7.8 },
      { description: "Apfelstrudel", amount: 4.9 },
      { description: "Mineralwasser 0,5l", amount: 3.2 },
    ],
    summary: [
      { label: "SUMME", role: "total", bold: true },
      { label: "inkl. MwSt. 19%", role: "tax_included", rate: 0.19 },
      { label: "Bar", role: "payment", amount: 20 },
      { label: "Rückgeld", role: "change", amount: 4.1 },
    ],
    footer: ["Vielen Dank für Ihren Besuch!"],
    look: { ...thermal, rotate: 1.2, contrast: 0.9 },
  },
  {
    id: "d11-two-taxes",
    title: "Outdoor shop with two taxes",
    kind: "receipt",
    difficulty: "hard",
    tests: "two tax lines (GST + PST): tax is their sum",
    currency: "$",
    merchant: "Northern Lights Outfitters",
    header: ["410 Harbour Rd", "Port Alder, BC V0N 0A0"],
    dates: [{ text: "2026-12-01 11:48", iso: "2026-12-01" }],
    items: [
      { description: "Merino Socks", qty: 2, amount: 31.98 },
      { description: "Wool Toque", amount: 24 },
      { description: "Steel Bottle 750ml", amount: 18.5 },
    ],
    summary: [
      { label: "Subtotal", role: "subtotal" },
      { label: "GST 5%", role: "tax", rate: 0.05 },
      { label: "PST 7%", role: "tax", rate: 0.07 },
      { label: "TOTAL", role: "total", bold: true },
    ],
    look: { ...thermal, rotate: -0.8, noise: 0.15 },
  },
  {
    id: "d12-diner-photo",
    title: "Crumpled diner receipt, photographed at an angle",
    kind: "receipt",
    difficulty: "hard",
    tests: "perspective tilt, creases, grain and a shadow",
    currency: "$",
    merchant: "Sunny Side Diner",
    header: ["77 Route 9", "Marlow, VT 05000"],
    dates: [{ text: "09/12/2026 07:58", iso: "2026-09-12" }],
    items: [
      { description: "Pancake Stack", amount: 9.75 },
      { description: "Bacon Side", amount: 4.25 },
      { description: "Coffee", qty: 2, amount: 5 },
      { description: "Orange Juice", amount: 3.75 },
    ],
    summary: [
      { label: "Subtotal", role: "subtotal" },
      { label: "Tax 7.5%", role: "tax", rate: 0.075 },
      { label: "TOTAL", role: "total", bold: true },
    ],
    look: { ...thermal, tiltX: 22, tiltY: -8, rotate: -4, creases: true, noise: 0.35, shadow: true, backdrop: "#6b4f3a" },
  },
  {
    id: "d13-fuel-faded",
    title: "Gas station receipt, faded at the bottom",
    kind: "receipt",
    difficulty: "hard",
    tests: "thermal fade over the totals, fuel exempt from tax",
    currency: "$",
    merchant: "QuickFuel Gas & Go",
    header: ["Exit 41, Hwy 12", "Pump 06"],
    dates: [{ text: "11/18/2026 06:22", iso: "2026-11-18" }],
    items: [
      { description: "UNLEADED 11.402G @3.459", amount: 39.44 },
      { description: "COFFEE 20OZ  T", amount: 2.29 },
      { description: "GRANOLA BAR  T", amount: 1.89 },
    ],
    summary: [
      { label: "SUBTOTAL", role: "subtotal" },
      { label: "TAX 6% ON 4.18", role: "tax", rate: 0.06, base: 4.18 },
      { label: "TOTAL", role: "total", bold: true },
    ],
    look: { ...thermal, fadeBottom: 0.82, contrast: 0.8, rotate: 1.5 },
  },
  {
    id: "d14-bookshop-stain",
    title: "Coffee stain over the total",
    kind: "receipt",
    difficulty: "hard",
    tests: "a stain partly covers the total",
    currency: "$",
    merchant: "Laurel Books & Tea",
    header: ["6 Chapel Row", "Westbury, MA 01000"],
    dates: [{ text: "02/14/2026 16:30", iso: "2026-02-14" }],
    items: [
      { description: "Paperback Novel", amount: 16.99 },
      { description: "Dot Grid Notebook", amount: 8.5 },
      { description: "Chai Latte", amount: 4.75 },
    ],
    summary: [
      { label: "Subtotal", role: "subtotal" },
      { label: "Tax 6%", role: "tax", rate: 0.06 },
      { label: "TOTAL", role: "total", bold: true },
    ],
    look: { ...thermal, stainOn: "total", rotate: -1, noise: 0.15 },
  },
  {
    id: "d15-trattoria-handwritten",
    title: "Card slip with handwritten tip and total",
    kind: "receipt",
    difficulty: "hard",
    tests: "printed pre-tip amount next to a handwritten final total",
    currency: "$",
    merchant: "Trattoria Vela",
    header: ["31 Cove St", "Seabright, NJ 07000"],
    dates: [{ text: "07/25/2026 21:10", iso: "2026-07-25" }],
    items: [
      { description: "Margherita", amount: 16 },
      { description: "Lasagna", amount: 21 },
      { description: "Tiramisu", amount: 9 },
      { description: "House Red (glass)", amount: 12 },
    ],
    summary: [
      { label: "Subtotal", role: "subtotal" },
      { label: "Tax 8%", role: "tax", rate: 0.08 },
      { label: "AMOUNT", role: "info", amount: 62.64 },
      { label: "Tip", role: "tip", amount: 12, hand: true },
      { label: "Total", role: "total", hand: true },
    ],
    footer: ["X ______________________", "Customer copy"],
    look: { ...thermal, rotate: 1.8, noise: 0.15 },
  },
  {
    id: "d16-logo-merchant",
    title: "Logo name vs legal name",
    kind: "receipt",
    difficulty: "medium",
    tests: "stylised logo at the top, a different company name in the footer",
    currency: "$",
    merchant: "BLUE HERON",
    merchantStyle: "logo",
    merchantSub: "kitchen & bar",
    merchantAccept: ["Blue Heron Kitchen & Bar", "Blue Heron Kitchen and Bar", "Blue Heron Kitchen"],
    header: ["500 Lakeview Dr", "Corwin, MN 55000"],
    dates: [{ text: "05/23/2026 19:40", iso: "2026-05-23" }],
    items: [
      { description: "Heron Burger", amount: 17 },
      { description: "Fries", amount: 6 },
      { description: "Caesar Salad", amount: 13 },
      { description: "Soda", qty: 2, amount: 6 },
    ],
    summary: [
      { label: "Subtotal", role: "subtotal" },
      { label: "Tax 9.25%", role: "tax", rate: 0.0925 },
      { label: "TOTAL", role: "total", bold: true },
    ],
    footer: ["Operated by Wexford Hospitality Group LLC"],
    look: { ...thermal, rotate: -0.6 },
  },
  {
    id: "d17-supplies-invoice",
    title: "Invoice with several dates, a discount and shipping",
    kind: "invoice",
    difficulty: "hard",
    tests: "order, invoice, ship and due dates; discount and shipping between subtotal and total",
    currency: "$",
    merchant: "Ashgrove Studio Supplies",
    header: ["88 Kiln Lane", "Portwell, OR 97000"],
    invoiceNumber: "ASS-55210",
    dates: [
      { label: "Order date", text: "06/30/2026" },
      { label: "Invoice date", text: "07/08/2026", iso: "2026-07-08" },
      { label: "Ship date", text: "07/09/2026" },
      { label: "Due date", text: "08/07/2026" },
    ],
    billTo: "Moss & Pigment Collective, 12 Weaver St, Portwell",
    items: [
      { description: "Canvas panels, pack of 10", amount: 45 },
      { description: "Acrylic paint set", amount: 62.5 },
      { description: "Pro brush set", amount: 28.75 },
      { description: "Studio easel", amount: 89 },
    ],
    summary: [
      { label: "Subtotal", role: "subtotal" },
      { label: "Promo SPRING10 (10%)", role: "discount", amount: 22.53 },
      { label: "Shipping", role: "fee", amount: 12.95 },
      { label: "Tax 7% (goods)", role: "tax", rate: 0.07, base: 202.72 },
      { label: "Total due", role: "total", bold: true },
    ],
    footer: ["Net 30. Late payments incur a 1.5% monthly charge."],
    look: { font: '"Helvetica Neue", Arial, sans-serif', fontSize: 13.5, width: 660, rotate: 0.4, noise: 0.1 },
  },
  {
    id: "d18-pharmacy-dense",
    title: "Long pharmacy receipt in tiny print",
    kind: "receipt",
    difficulty: "hard",
    tests: "22 items in very small print",
    currency: "$",
    merchant: "Willowbrook Pharmacy",
    header: ["1201 Willow Brook Blvd", "Store #3307"],
    dates: [{ text: "03/30/2026 17:51", iso: "2026-03-30" }],
    items: [
      { description: "VITAMIN D3 2000IU", amount: 9.99 },
      { description: "IBUPROFEN 200MG 100CT", amount: 8.49 },
      { description: "BANDAGES ASSORTED", amount: 4.79 },
      { description: "HAND SANITIZER 8OZ", amount: 3.49 },
      { description: "TOOTHPASTE MINT", amount: 4.29 },
      { description: "TOOTHBRUSH SOFT 2PK", amount: 5.99 },
      { description: "DENTAL FLOSS", amount: 3.19 },
      { description: "COTTON SWABS 500", amount: 3.99 },
      { description: "SUNSCREEN SPF50", amount: 11.49 },
      { description: "LIP BALM", qty: 2, amount: 5.98 },
      { description: "SHAMPOO 12OZ", amount: 6.79 },
      { description: "CONDITIONER 12OZ", amount: 6.79 },
      { description: "BODY WASH", amount: 7.49 },
      { description: "RAZOR CARTRIDGES 4CT", amount: 14.99 },
      { description: "COUGH DROPS 30CT", amount: 2.99 },
      { description: "ALLERGY TABS 24CT", amount: 12.49 },
      { description: "THERMOMETER DIGITAL", amount: 9.99 },
      { description: "TISSUES 3PK", amount: 5.49 },
      { description: "GREETING CARD", amount: 4.99 },
      { description: "WATER 1L", qty: 2, amount: 3.58 },
      { description: "TRAIL MIX", amount: 3.99 },
      { description: "PHONE CHARGER USB-C", amount: 14.99 },
    ],
    summary: [
      { label: "SUBTOTAL", role: "subtotal" },
      { label: "TAX 5.5%", role: "tax", rate: 0.055 },
      { label: "TOTAL", role: "total", bold: true },
    ],
    footer: ["REWARDS MEMBER ****0042", "YOU SAVED $0.00 TODAY"],
    look: { ...thermal, fontSize: 10.5, width: 280, rotate: 1.2, blur: 0.4, noise: 0.2 },
  },
  {
    id: "d19-taproom-sideways",
    title: "Taproom receipt photographed sideways",
    kind: "receipt",
    difficulty: "hard",
    tests: "document rotated 90° in the photo",
    currency: "$",
    merchant: "Pine & Pour Taproom",
    header: ["9 Foundry Way", "Ashby, CO 80000"],
    dates: [{ text: "10/09/2026 18:26", iso: "2026-10-09" }],
    items: [
      { description: "Hazy IPA", qty: 2, amount: 15 },
      { description: "Soft Pretzel", amount: 9 },
      { description: "Dry Cider", amount: 7.5 },
    ],
    summary: [
      { label: "Subtotal", role: "subtotal" },
      { label: "Tax 10%", role: "tax", rate: 0.1 },
      { label: "Tip", role: "tip", amount: 6.3 },
      { label: "TOTAL", role: "total", bold: true },
    ],
    look: { ...thermal, rotate: -90, noise: 0.15, backdrop: "#3d4a52" },
  },
  {
    id: "d20-auto-carbon",
    title: "Faint carbon-copy repair order",
    kind: "receipt",
    difficulty: "hard",
    tests: "faint purple carbon-copy ink, tax on parts only",
    currency: "$",
    merchant: "Delta Auto Repair",
    header: ["2550 Industrial Dr", "Benton, AR 72000", "Work order 40917"],
    dates: [{ text: "Nov 9, 2026", iso: "2026-11-09" }],
    items: [
      { description: "Labor 2.5 hr @ 95.00", amount: 237.5 },
      { description: "Brake pads, front (part)", amount: 64.99 },
      { description: "Rotor resurfacing", amount: 50 },
      { description: "Shop supplies", amount: 12 },
    ],
    summary: [
      { label: "Subtotal", role: "subtotal" },
      { label: "Tax 6.5% on parts", role: "tax", rate: 0.065, base: 64.99 },
      { label: "TOTAL", role: "total", bold: true },
    ],
    footer: ["Customer signature ______________"],
    look: {
      font: '"Andale Mono", monospace', fontSize: 13.5, width: 470, ink: "#5a4b9c", paper: "#f3f0ff",
      contrast: 0.62, brightness: 1.1, blur: 0.5, noise: 0.4, letterSpacing: 0.6, rotate: -1,
    },
  },
];
