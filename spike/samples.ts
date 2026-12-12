// Day-1 spike: five made-up documents. Every merchant, address and number is invented.

export type Money = number; // in currency units, two decimals

export interface LineItem {
  description: string;
  qty: number;
  amount: Money; // line total
}

export interface SampleDoc {
  id: string;
  kind: "receipt" | "invoice";
  currency: string; // symbol printed on the document
  merchant: string;
  address: string[];
  date: string; // as printed
  isoDate: string; // ground truth, YYYY-MM-DD
  items: LineItem[];
  discount?: Money;
  subtotal: Money;
  taxLabel: string;
  tax: Money;
  tip?: Money;
  total: Money; // as printed (may be deliberately wrong)
  invoiceNumber?: string;
  footer: string[];
  wear: { rotateDeg: number; blurPx: number; contrast: number; brightness: number };
  note: string; // what this sample is meant to test
}

export const FIELDS = ["merchant", "date", "subtotal", "tax", "total"] as const;
export type FieldName = (typeof FIELDS)[number];

export const samples: SampleDoc[] = [
  {
    id: "r1-cafe-clean",
    kind: "receipt",
    currency: "$",
    merchant: "Lantern & Loaf Café",
    address: ["412 Orchard Row", "Brightwater, OR 97000"],
    date: "03/14/2026 08:42",
    isoDate: "2026-03-14",
    items: [
      { description: "Oat Latte 12oz", qty: 1, amount: 4.75 },
      { description: "Cardamom Bun", qty: 2, amount: 7.0 },
      { description: "Drip Coffee", qty: 1, amount: 2.5 },
      { description: "Extra Shot", qty: 1, amount: 0.85 },
    ],
    subtotal: 15.1,
    taxLabel: "Sales Tax 8.0%",
    tax: 1.21,
    total: 16.31,
    footer: ["Thank you!", "Order #A-2291"],
    wear: { rotateDeg: 0, blurPx: 0, contrast: 1, brightness: 1 },
    note: "clean baseline",
  },
  {
    id: "r2-grocery-skew",
    kind: "receipt",
    currency: "$",
    merchant: "GREENFIELD MARKET",
    address: ["88 Juniper Ave", "Store #014"],
    date: "2026-05-02",
    isoDate: "2026-05-02",
    items: [
      { description: "BANANAS 1.2LB", qty: 1, amount: 0.83 },
      { description: "WHOLE MILK 1GAL", qty: 1, amount: 3.99 },
      { description: "SOURDOUGH LOAF", qty: 1, amount: 5.49 },
      { description: "EGGS LG DOZ", qty: 1, amount: 4.29 },
      { description: "SPINACH 10OZ", qty: 1, amount: 3.49 },
      { description: "CHEDDAR BLOCK", qty: 1, amount: 6.79 },
      { description: "PASTA PENNE", qty: 2, amount: 3.58 },
      { description: "TOMATO SAUCE", qty: 1, amount: 2.99 },
    ],
    subtotal: 31.45,
    taxLabel: "TAX 2.5%",
    tax: 0.79,
    total: 32.24,
    footer: ["ITEMS SOLD 9", "VISA ****4417"],
    wear: { rotateDeg: 2.2, blurPx: 0.6, contrast: 0.92, brightness: 1.02 },
    note: "long item list, skew and mild blur",
  },
  {
    id: "r3-restaurant-faded-tip",
    kind: "receipt",
    currency: "$",
    merchant: "The Copper Kettle",
    address: ["9 Harbour Lane", "Port Ellis, ME 04000"],
    date: "Sat Aug 22 2026 7:15 PM",
    isoDate: "2026-08-22",
    items: [
      { description: "Clam Chowder", qty: 2, amount: 15.0 },
      { description: "Fish & Chips", qty: 1, amount: 18.5 },
      { description: "Lobster Roll", qty: 1, amount: 26.0 },
      { description: "Lemonade", qty: 2, amount: 7.0 },
    ],
    subtotal: 66.5,
    taxLabel: "Meals Tax 5.5%",
    tax: 3.66,
    tip: 12.0,
    total: 82.16,
    footer: ["Server: Dana  Table 12", "Gratuity added at guest's request"],
    wear: { rotateDeg: -1.5, blurPx: 0.4, contrast: 0.55, brightness: 1.15 },
    note: "faded thermal print, tip line",
  },
  {
    id: "r4-invoice",
    kind: "invoice",
    currency: "£",
    merchant: "Northgate Print Studio Ltd",
    address: ["Unit 7, Mill Yard", "Halworth HW3 2QP"],
    date: "18 September 2026",
    isoDate: "2026-09-18",
    invoiceNumber: "INV-30417",
    items: [
      { description: "A5 flyers, 2,000 copies", qty: 1, amount: 145.0 },
      { description: "Business cards, 500", qty: 2, amount: 70.0 },
      { description: "Design revision (hourly)", qty: 3, amount: 105.0 },
    ],
    subtotal: 320.0,
    taxLabel: "VAT 20%",
    tax: 64.0,
    total: 384.0,
    footer: ["Payment due within 30 days", "Sort code 00-00-00  Acc 00000000"],
    wear: { rotateDeg: 0.6, blurPx: 0, contrast: 1, brightness: 1 },
    note: "invoice layout, different currency and date format",
  },
  {
    id: "r5-total-mismatch",
    kind: "receipt",
    currency: "$",
    merchant: "Pinecrest Hardware",
    address: ["1500 Mill Creek Rd", "Cedar Falls, WA 98000"],
    date: "11/03/26",
    isoDate: "2026-11-03",
    items: [
      { description: "Wood Screws 1-5/8in", qty: 1, amount: 8.97 },
      { description: "Painter's Tape", qty: 2, amount: 11.98 },
      { description: "Sandpaper Pack", qty: 1, amount: 6.49 },
    ],
    discount: 2.0,
    subtotal: 25.44,
    taxLabel: "Tax 6.5%",
    tax: 1.65,
    total: 28.09, // correct would be 27.09: the printed total is off by 1.00 on purpose
    footer: ["Member savings applied", "Returns within 90 days"],
    wear: { rotateDeg: 1, blurPx: 0.5, contrast: 0.85, brightness: 1.05 },
    note: "printed total does not add up (should be flagged)",
  },
];
