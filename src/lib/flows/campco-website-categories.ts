export const chocolateSections = [
  ["dark-chocolate", "Dark Chocolate"], ["premium-chocolate", "Premium Chocolates"],
  ["choco-treats", "Choco Treats"], ["eclairs", "Eclairs"], ["chocolates", "All chocolates"],
] as const;

export const websiteSections = [
  ["chocolate-menu", "Chocolates & Treats", [...chocolateSections.map(([id]) => id), "eclairs-1"]],
  ["gift-box", "Gift Boxes", ["gift-box"]],
  ["drinking-choclate", "Drinking Chocolate", ["drinking-choclate"]],
  ["cooking-choclate", "Baking & Cocoa", ["cooking-choclate"]],
  ["oil", "Oil", ["oil"]],
  ["spice", "Spices", ["spice"]],
  ["saugandh-mouth-freshener-80gms", "Mouth Freshener", ["saugandh-mouth-freshener-80gms"]],
  ["best-sellers", "Best Sellers", ["best-sellers"]],
] as const;

export const viewAllProductsLabel = "View All Products";
