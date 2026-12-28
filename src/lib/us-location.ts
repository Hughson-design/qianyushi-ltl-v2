export type PostalRecord = { state: string; cities: string[] };

const stateAbbreviations = {
  Alabama: "AL", Alaska: "AK", Arizona: "AZ", Arkansas: "AR", California: "CA",
  Colorado: "CO", Connecticut: "CT", Delaware: "DE", "District of Columbia": "DC",
  Florida: "FL", Georgia: "GA", Hawaii: "HI", Idaho: "ID", Illinois: "IL",
  Indiana: "IN", Iowa: "IA", Kansas: "KS", Kentucky: "KY", Louisiana: "LA",
  Maine: "ME", Maryland: "MD", Massachusetts: "MA", Michigan: "MI", Minnesota: "MN",
  Mississippi: "MS", Missouri: "MO", Montana: "MT", Nebraska: "NE", Nevada: "NV",
  "New Hampshire": "NH", "New Jersey": "NJ", "New Mexico": "NM", "New York": "NY",
  "North Carolina": "NC", "North Dakota": "ND", Ohio: "OH", Oklahoma: "OK",
  Oregon: "OR", Pennsylvania: "PA", "Rhode Island": "RI", "South Carolina": "SC",
  "South Dakota": "SD", Tennessee: "TN", Texas: "TX", Utah: "UT", Vermont: "VT",
  Virginia: "VA", Washington: "WA", "West Virginia": "WV", Wisconsin: "WI",
  Wyoming: "WY", "Puerto Rico": "PR", Guam: "GU", "U.S. Virgin Islands": "VI",
  "American Samoa": "AS", "Northern Mariana Islands": "MP",
};
const stateCodes = new Map(Object.entries(stateAbbreviations).flatMap(([name, code]) => [
  [name.toLowerCase(), code] as const, [code.toLowerCase(), code] as const,
]));
const stateSuffix = new RegExp(`(?:^|[ ,])(${[...stateCodes.keys()]
  .sort((a, b) => b.length - a.length).map((name) => name.replaceAll(".", "\\.")).join("|")})$`, "i");


export function parseUsLocation(address: string, zip: string, postal?: PostalRecord) {
  const clean = address.replace(/\s*·.*$/, "").replace(/[，、]/g, ",").trim()
    .replace(/(?:^|[\s,])(?:United States(?: of America)?|U\.?S\.?A?\.?|美国)(?=[\s,]+\d{5}(?:-\d{4})?[\s,]*$)/i, " ")
    .replace(/(?:^|[\s,])(?:United States(?: of America)?|U\.?S\.?A?\.?|美国)[\s,]*$/i, "")
    .replace(/(?:^|[\s,])(\d{5})(?:-\d{4})?[\s,]*$/, (match, postalCode) => postalCode === zip ? "" : match)
    .replace(/[\s,]+$/, "");
  const suffixMatch = clean.match(stateSuffix);
  const suffixIsCity = postal?.cities.some((city) => city.toLowerCase() === suffixMatch?.[1].toLowerCase());
  const stateMatch = suffixIsCity ? null : suffixMatch;
  const enteredState = stateCodes.get(stateMatch?.[1].toLowerCase() ?? "");
  if (enteredState && postal && enteredState !== postal.state) {
    throw new Error(`ZIP code ${zip} belongs to ${postal.state}. Check the city, state, and ZIP code.`);
  }

  const streetAndCity = stateMatch ? clean.slice(0, stateMatch.index).replace(/[\s,]+$/, "") : clean;
  const normalized = streetAndCity.toLowerCase();
  const citySuffix = postal?.cities.filter((city) => {
    const name = city.toLowerCase();
    return normalized === name || normalized.endsWith(` ${name}`) || normalized.endsWith(`,${name}`);
  }).sort((a, b) => b.length - a.length)[0];
  const parts = streetAndCity.split(",").map((part) => part.trim()).filter(Boolean);
  const lastPart = parts.at(-1) ?? "";
  const hasCityPart = parts.length > 1 && !/\d/.test(lastPart);
  const street = citySuffix ? streetAndCity.slice(0, -citySuffix.length).replace(/[\s,]+$/, "")
    : hasCityPart ? parts.slice(0, -1).join(", ") : /^\d/.test(streetAndCity) ? streetAndCity : "";
  return {
    addressLine: street || "N/A",
    city: citySuffix || postal?.cities[0] || (hasCityPart || !street ? lastPart : ""),
    state: enteredState || postal?.state || "",
    zip,
  };
}

export function bookingAddress(address: string, zip: string, postal?: PostalRecord) {
  const location = parseUsLocation(address, zip, postal);
  const street = location.addressLine === "N/A" ? "" : location.addressLine;
  // Keep secondary delivery identifiers out of the city and preserve their order.
  const secondary = street.search(/(?:,\s*|\s+)(?=(?:building|bldg|suite|ste|unit|apt|apartment|floor|fl)\.?\s+(?:[a-z0-9#])|#\s*[a-z0-9])/i);
  return {
    address1: secondary < 0 ? street : street.slice(0, secondary).replace(/[\s,]+$/, ""),
    address2: secondary < 0 ? "" : street.slice(secondary).replace(/^[\s,]+/, ""),
    city: location.city, state: location.state, zip,
  };
}
