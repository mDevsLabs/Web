import type { ConvertCategory, ConvertUnit } from "./constants";

export const CONVERSION_TABLES: Record<string, ConvertCategory> = {
  angle: {
    base: "radian",
    units: {
      degree: {
        fromBase: (v) => (v * 180) / Math.PI,
        toBase: (v) => (v * Math.PI) / 180,
      },
      gradian: {
        fromBase: (v) => (v * 200) / Math.PI,
        toBase: (v) => (v * Math.PI) / 200,
      },
      radian: {
        fromBase: (v) => v,
        toBase: (v) => v,
      },
      turn: {
        fromBase: (v) => v / (2 * Math.PI),
        toBase: (v) => v * 2 * Math.PI,
      },
    },
  },
  area: {
    base: "square_meter",
    units: {
      are: {
        aliases: ["a"],
        factor: 100,
        fromBase: (v) => v / 100,
        toBase: (v) => v * 100,
      },
      hectare: {
        aliases: ["ha"],
        factor: 10_000,
        fromBase: (v) => v / 10_000,
        toBase: (v) => v * 10_000,
      },
      square_centimeter: {
        aliases: ["cm2", "cm^2"],
        factor: 0.0001,
        fromBase: (v) => v / 0.0001,
        toBase: (v) => v * 0.0001,
      },
      square_foot: {
        aliases: ["ft2", "sqft"],
        factor: 0.092_903_04,
        fromBase: (v) => v / 0.092_903_04,
        toBase: (v) => v * 0.092_903_04,
      },
      square_inch: {
        aliases: ["in2", "sqin"],
        factor: 0.000_645_16,
        fromBase: (v) => v / 0.000_645_16,
        toBase: (v) => v * 0.000_645_16,
      },
      square_kilometer: {
        aliases: ["km2", "km^2"],
        factor: 1_000_000,
        fromBase: (v) => v / 1_000_000,
        toBase: (v) => v * 1_000_000,
      },
      square_meter: {
        aliases: ["m2", "m^2", "sqm"],
        fromBase: (v) => v,
        toBase: (v) => v,
      },
      square_mile: {
        aliases: ["mi2", "sqmi"],
        factor: 2_589_988.110_336,
        fromBase: (v) => v / 2_589_988.110_336,
        toBase: (v) => v * 2_589_988.110_336,
      },
      square_millimeter: {
        aliases: ["mm2", "mm^2"],
        factor: 0.000_001,
        fromBase: (v) => v / 0.000_001,
        toBase: (v) => v * 0.000_001,
      },
      square_yard: {
        aliases: ["yd2", "sqyd"],
        factor: 0.836_127_36,
        fromBase: (v) => v / 0.836_127_36,
        toBase: (v) => v * 0.836_127_36,
      },
    },
  },
  data: {
    base: "byte",
    units: {
      bit: {
        aliases: ["b"],
        factor: 0.125,
        fromBase: (v) => v / 0.125,
        toBase: (v) => v * 0.125,
      },
      byte: { aliases: ["B"], fromBase: (v) => v, toBase: (v) => v },
      gigabit: {
        aliases: ["Gb", "gbit"],
        factor: 125_000_000,
        fromBase: (v) => v / 125_000_000,
        toBase: (v) => v * 125_000_000,
      },
      gigabyte: {
        aliases: ["GB", "Go"],
        factor: 1_000_000_000,
        fromBase: (v) => v / 1_000_000_000,
        toBase: (v) => v * 1_000_000_000,
      },
      kilobit: {
        aliases: ["Kb", "kbit"],
        factor: 125,
        fromBase: (v) => v / 125,
        toBase: (v) => v * 125,
      },
      kilobyte: {
        aliases: ["KB", "ko"],
        factor: 1000,
        fromBase: (v) => v / 1000,
        toBase: (v) => v * 1000,
      },
      megabit: {
        aliases: ["Mb", "mbit"],
        factor: 125_000,
        fromBase: (v) => v / 125_000,
        toBase: (v) => v * 125_000,
      },
      megabyte: {
        aliases: ["MB", "Mo"],
        factor: 1_000_000,
        fromBase: (v) => v / 1_000_000,
        toBase: (v) => v * 1_000_000,
      },
      petabyte: {
        aliases: ["PB"],
        factor: 1_000_000_000_000_000,
        fromBase: (v) => v / 1_000_000_000_000_000,
        toBase: (v) => v * 1_000_000_000_000_000,
      },
      terabit: {
        aliases: ["Tb", "tbit"],
        factor: 125_000_000_000,
        fromBase: (v) => v / 125_000_000_000,
        toBase: (v) => v * 125_000_000_000,
      },
      terabyte: {
        aliases: ["TB", "To"],
        factor: 1_000_000_000_000,
        fromBase: (v) => v / 1_000_000_000_000,
        toBase: (v) => v * 1_000_000_000_000,
      },
    },
  },
  energy: {
    base: "joule",
    units: {
      calorie: {
        aliases: ["cal"],
        factor: 4.184,
        fromBase: (v) => v / 4.184,
        toBase: (v) => v * 4.184,
      },
      electronvolt: {
        aliases: ["eV"],
        factor: 1.602_176_634e-19,
        fromBase: (v) => v / 1.602_176_634e-19,
        toBase: (v) => v * 1.602_176_634e-19,
      },
      joule: { aliases: ["J"], fromBase: (v) => v, toBase: (v) => v },
      kilojoule: {
        aliases: ["kJ"],
        factor: 1000,
        fromBase: (v) => v / 1000,
        toBase: (v) => v * 1000,
      },
      kilowatt_hour: {
        aliases: ["kWh"],
        factor: 3_600_000,
        fromBase: (v) => v / 3_600_000,
        toBase: (v) => v * 3_600_000,
      },
      megajoule: {
        aliases: ["MJ"],
        factor: 1_000_000,
        fromBase: (v) => v / 1_000_000,
        toBase: (v) => v * 1_000_000,
      },
      watt_hour: {
        aliases: ["Wh"],
        factor: 3600,
        fromBase: (v) => v / 3600,
        toBase: (v) => v * 3600,
      },
    },
  },
  length: {
    base: "meter",
    units: {
      centimeter: {
        aliases: ["cm"],
        factor: 0.01,
        fromBase: (v) => v / 0.01,
        toBase: (v) => v * 0.01,
      },
      foot: {
        aliases: ["ft"],
        factor: 0.3048,
        fromBase: (v) => v / 0.3048,
        toBase: (v) => v * 0.3048,
      },
      inch: {
        aliases: ["in"],
        factor: 0.0254,
        fromBase: (v) => v / 0.0254,
        toBase: (v) => v * 0.0254,
      },
      kilometer: {
        aliases: ["km"],
        factor: 1000,
        fromBase: (v) => v / 1000,
        toBase: (v) => v * 1000,
      },
      meter: { aliases: ["m"], fromBase: (v) => v, toBase: (v) => v },
      mile: {
        aliases: ["mi"],
        factor: 1609.344,
        fromBase: (v) => v / 1609.344,
        toBase: (v) => v * 1609.344,
      },
      millimeter: {
        aliases: ["mm"],
        factor: 0.001,
        fromBase: (v) => v / 0.001,
        toBase: (v) => v * 0.001,
      },
      nautical_mile: {
        aliases: ["nmi"],
        factor: 1852,
        fromBase: (v) => v / 1852,
        toBase: (v) => v * 1852,
      },
      yard: {
        aliases: ["yd"],
        factor: 0.9144,
        fromBase: (v) => v / 0.9144,
        toBase: (v) => v * 0.9144,
      },
    },
  },
  mass: {
    base: "gram",
    units: {
      gram: { aliases: ["g"], fromBase: (v) => v, toBase: (v) => v },
      kilogram: {
        aliases: ["kg"],
        factor: 1000,
        fromBase: (v) => v / 1000,
        toBase: (v) => v * 1000,
      },
      microgram: {
        aliases: ["µg", "ug"],
        factor: 0.000_001,
        fromBase: (v) => v / 0.000_001,
        toBase: (v) => v * 0.000_001,
      },
      milligram: {
        aliases: ["mg"],
        factor: 0.001,
        fromBase: (v) => v / 0.001,
        toBase: (v) => v * 0.001,
      },
      ounce: {
        aliases: ["oz"],
        factor: 28.349_523_125,
        fromBase: (v) => v / 28.349_523_125,
        toBase: (v) => v * 28.349_523_125,
      },
      pound: {
        aliases: ["lb", "lbs"],
        factor: 453.592_37,
        fromBase: (v) => v / 453.592_37,
        toBase: (v) => v * 453.592_37,
      },
      stone: {
        aliases: ["st"],
        factor: 6350.293_18,
        fromBase: (v) => v / 6350.293_18,
        toBase: (v) => v * 6350.293_18,
      },
      ton: {
        aliases: ["t", "tonne"],
        factor: 1_000_000,
        fromBase: (v) => v / 1_000_000,
        toBase: (v) => v * 1_000_000,
      },
    },
  },
  pressure: {
    base: "pascal",
    units: {
      atmosphere: {
        aliases: ["atm"],
        factor: 101_325,
        fromBase: (v) => v / 101_325,
        toBase: (v) => v * 101_325,
      },
      bar: {
        factor: 100_000,
        fromBase: (v) => v / 100_000,
        toBase: (v) => v * 100_000,
      },
      hectopascal: {
        aliases: ["hPa", "mbar"],
        factor: 100,
        fromBase: (v) => v / 100,
        toBase: (v) => v * 100,
      },
      kilopascal: {
        aliases: ["kPa"],
        factor: 1000,
        fromBase: (v) => v / 1000,
        toBase: (v) => v * 1000,
      },
      millimeter_mercury: {
        aliases: ["mmHg", "Torr"],
        factor: 133.322_387_415,
        fromBase: (v) => v / 133.322_387_415,
        toBase: (v) => v * 133.322_387_415,
      },
      pascal: { aliases: ["Pa"], fromBase: (v) => v, toBase: (v) => v },
      psi: {
        factor: 6894.757_293_168,
        fromBase: (v) => v / 6894.757_293_168,
        toBase: (v) => v * 6894.757_293_168,
      },
    },
  },
  speed: {
    base: "meter_per_second",
    units: {
      kilometer_per_hour: {
        aliases: ["kmh", "km/h"],
        factor: 0.277_777_777_777_78,
        fromBase: (v) => v / 0.277_777_777_777_78,
        toBase: (v) => v * 0.277_777_777_777_78,
      },
      knot: {
        aliases: ["kn", "kt"],
        factor: 0.514_444_444_444_44,
        fromBase: (v) => v / 0.514_444_444_444_44,
        toBase: (v) => v * 0.514_444_444_444_44,
      },
      meter_per_second: {
        aliases: ["mps", "m/s"],
        fromBase: (v) => v,
        toBase: (v) => v,
      },
      mile_per_hour: {
        aliases: ["mph", "mi/h"],
        factor: 0.447_04,
        fromBase: (v) => v / 0.447_04,
        toBase: (v) => v * 0.447_04,
      },
    },
  },
  temperature: {
    base: "celsius",
    units: {
      celsius: {
        aliases: ["C", "°C", "degC"],
        fromBase: (v) => v,
        toBase: (v) => v,
      },
      fahrenheit: {
        aliases: ["F", "°F", "degF"],
        fromBase: (v) => (v * 9) / 5 + 32,
        toBase: (v) => ((v - 32) * 5) / 9,
      },
      kelvin: {
        aliases: ["K"],
        fromBase: (v) => v + 273.15,
        toBase: (v) => v - 273.15,
      },
    },
  },
  time: {
    base: "second",
    units: {
      day: {
        aliases: ["d", "jour", "jours"],
        factor: 86_400,
        fromBase: (v) => v / 86_400,
        toBase: (v) => v * 86_400,
      },
      hour: {
        aliases: ["h", "heure", "heures"],
        factor: 3600,
        fromBase: (v) => v / 3600,
        toBase: (v) => v * 3600,
      },
      microsecond: {
        aliases: ["µs", "us"],
        factor: 0.000_001,
        fromBase: (v) => v / 0.000_001,
        toBase: (v) => v * 0.000_001,
      },
      millisecond: {
        aliases: ["ms"],
        factor: 0.001,
        fromBase: (v) => v / 0.001,
        toBase: (v) => v * 0.001,
      },
      minute: {
        aliases: ["min"],
        factor: 60,
        fromBase: (v) => v / 60,
        toBase: (v) => v * 60,
      },
      second: { aliases: ["s", "sec"], fromBase: (v) => v, toBase: (v) => v },
      week: {
        aliases: ["w", "semaine", "semaines"],
        factor: 604_800,
        fromBase: (v) => v / 604_800,
        toBase: (v) => v * 604_800,
      },
      year: {
        aliases: ["y", "yr", "année", "annee", "années"],
        factor: 31_536_000,
        fromBase: (v) => v / 31_536_000,
        toBase: (v) => v * 31_536_000,
      },
    },
  },
  volume: {
    base: "liter",
    units: {
      centiliter: {
        aliases: ["cl"],
        factor: 0.01,
        fromBase: (v) => v / 0.01,
        toBase: (v) => v * 0.01,
      },
      cubic_meter: {
        aliases: ["m3", "m^3"],
        factor: 1000,
        fromBase: (v) => v / 1000,
        toBase: (v) => v * 1000,
      },
      cup: { factor: 0.24, fromBase: (v) => v / 0.24, toBase: (v) => v * 0.24 },
      deciliter: {
        aliases: ["dl"],
        factor: 0.1,
        fromBase: (v) => v / 0.1,
        toBase: (v) => v * 0.1,
      },
      fluid_ounce: {
        aliases: ["fl_oz", "floz"],
        factor: 0.029_573_5,
        fromBase: (v) => v / 0.029_573_5,
        toBase: (v) => v * 0.029_573_5,
      },
      gallon: {
        aliases: ["gal"],
        factor: 3.785_411_784,
        fromBase: (v) => v / 3.785_411_784,
        toBase: (v) => v * 3.785_411_784,
      },
      liter: {
        aliases: ["l", "L", "litre", "litres"],
        fromBase: (v) => v,
        toBase: (v) => v,
      },
      milliliter: {
        aliases: ["ml", "mL"],
        factor: 0.001,
        fromBase: (v) => v / 0.001,
        toBase: (v) => v * 0.001,
      },
      pint: {
        factor: 0.473_176_473,
        fromBase: (v) => v / 0.473_176_473,
        toBase: (v) => v * 0.473_176_473,
      },
      quart: {
        factor: 0.946_352_946,
        fromBase: (v) => v / 0.946_352_946,
        toBase: (v) => v * 0.946_352_946,
      },
      tablespoon: {
        aliases: ["tbsp"],
        factor: 0.014_786_76,
        fromBase: (v) => v / 0.014_786_76,
        toBase: (v) => v * 0.014_786_76,
      },
      teaspoon: {
        aliases: ["tsp"],
        factor: 0.004_928_92,
        fromBase: (v) => v / 0.004_928_92,
        toBase: (v) => v * 0.004_928_92,
      },
    },
  },
};

export function normalizeUnit(unit: string): string {
  return unit.toLowerCase().replace(/\s+/g, "_");
}

export function findUnit(category: string, name: string): ConvertUnit | null {
  const cat = CONVERSION_TABLES[category];
  if (!cat) {
    return null;
  }
  const normalized = normalizeUnit(name);
  if (cat.units[normalized]) {
    return cat.units[normalized];
  }
  for (const [key, unit] of Object.entries(cat.units)) {
    if (unit.aliases?.map((a) => normalizeUnit(a)).includes(normalized)) {
      return unit;
    }
    if (key === normalized) {
      return unit;
    }
  }
  return null;
}

export function findUnitKey(category: string, name: string): string | null {
  const cat = CONVERSION_TABLES[category];
  if (!cat) {
    return null;
  }
  const normalized = normalizeUnit(name);
  if (cat.units[normalized]) {
    return normalized;
  }
  for (const [key, unit] of Object.entries(cat.units)) {
    if (unit.aliases?.map((a) => normalizeUnit(a)).includes(normalized)) {
      return key;
    }
  }
  return null;
}

export function convert(
  category: string,
  value: number,
  from: string,
  to: string
) {
  const fromUnit = findUnit(category, from);
  const toUnit = findUnit(category, to);
  const fromKey = findUnitKey(category, from);
  const toKey = findUnitKey(category, to);
  if (!fromUnit || !toUnit || !fromKey || !toKey) {
    return null;
  }
  const baseValue = fromUnit.toBase(value);
  const result = toUnit.fromBase(baseValue);
  return {
    category,
    from: fromKey,
    result,
    to: toKey,
    value,
  };
}
