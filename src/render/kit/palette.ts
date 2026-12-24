/**
 * THE LANTERN REALMS — master palette.
 * Rich but controlled: warm earth and timber, slate blues, moss greens, and a small set of jewel accents.
 * Every asset pulls from here so the whole tabletop reads as one painted collection.
 */
export const PAL = {
  // timber & wood
  woodDark: '#3b2616', wood: '#5d3d24', woodWarm: '#7a5230', woodLight: '#a07748', woodPale: '#c2a06e', woodGrey: '#6f6557',
  walnut: '#3a2317', walnutDeep: '#27170f', oak: '#8a623a',
  // plaster & stone
  plaster: '#e2d3b4', plasterWarm: '#e9c99a', plasterShade: '#c4ae87', plasterRose: '#dcb8a0',
  stone: '#8b8a84', stoneWarm: '#9c9282', stoneDark: '#5e5f62', stoneLight: '#b5b1a6', stoneBlue: '#6d7887', stoneMoss: '#6f7a5a',
  slate: '#4d5866', slateDark: '#353d49', slateLight: '#718093',
  cryptStone: '#6a6f7a', cryptDark: '#3d4250', cryptLight: '#9097a3', cryptWarm: '#857a6c',
  // roofs
  roofRed: '#8c3f2e', roofRust: '#76352a', roofOrange: '#a05a3c', roofBlue: '#3f5873', roofTeal: '#3c6b6a', roofPlum: '#6a4159', roofMoss: '#6d6c4c',
  // ground
  grass: '#62773c', grassLight: '#84934f', grassDark: '#46602f', grassDry: '#9a9458', moss: '#5a7a3a', mossDeep: '#3d5a2c',
  dirt: '#8a6a48', dirtDark: '#5f4630', dirtLight: '#ad8d63', sand: '#c9b48a', mud: '#4a3626',
  forestFloor: '#4d5a34', forestDark: '#2f3d28', leafLitter: '#7b6234',
  // foliage
  leaf: '#4a6b34', leafLight: '#718a44', leafDark: '#324d2b', leafTeal: '#3a6656', leafAutumn: '#b47a34', leafGold: '#c79a45', leafRed: '#b5532f', pine: '#2f5540',
  bark: '#4d3a2a', barkDark: '#33261c', barkPale: '#8a7a66', birch: '#d9d3c2',
  // water
  water: '#4a8a8c', waterDeep: '#1d4a56', waterLight: '#8fd3cf', foam: '#e8f6f2',
  // metals
  iron: '#5a5e66', ironDark: '#34373d', steel: '#aeb6bf', steelBright: '#d6dde4', brass: '#b08d4a', gold: '#d9b25a', goldBright: '#f2d37a', bronze: '#8c6a3a', copper: '#b06f45', verdigris: '#5e9a86', silver: '#c9d2da',
  // cloth & leather
  leather: '#6b4630', leatherDark: '#402a1c', leatherLight: '#95683f', leatherRed: '#7a3328',
  linen: '#d8ccb0', wool: '#8d8370', clothRed: '#9c2f2a', clothCrimson: '#7a1f27', clothBlue: '#2f4f86', clothNavy: '#22335a', clothTeal: '#2c6f72',
  clothGreen: '#3f6a3a', clothForest: '#2a4a30', clothPurple: '#5a3a7a', clothViolet: '#3d2a66', clothGold: '#c79a3a', clothWhite: '#ece6d6', clothBlack: '#26242a', clothGrey: '#6d6a70',
  // skin & hair
  skin: '#e0b08a', skinFair: '#f0cdb0', skinTan: '#c48e62', skinDeep: '#8a5a3c', skinGoblin: '#7f9a4a', skinGoblinDark: '#5a733a',
  hairBrown: '#4a3020', hairBlack: '#1f1a1c', hairBlonde: '#d2a85a', hairRed: '#a04a26', hairSilver: '#c8ccd4', hairWhite: '#eeeae0',
  bone: '#d8cfb8', boneDark: '#a39a82',
  // magic & light
  lantern: '#ffc163', lanternHot: '#ffe2a6', candle: '#ffb14a', ember: '#ff7a2a', fire: '#ff9a3a',
  arcane: '#7aa2ff', arcaneDeep: '#4a5fd8', astral: '#b79aff', frost: '#a6e4ff', frostDeep: '#5ab4e6',
  moon: '#cfe4ff', moonGold: '#f3e7b8', radiant: '#fff1b8', nature: '#8fdc6a', natureDeep: '#3fa05a', spirit: '#7ff0c8',
  rune: '#58c8ff', runeHot: '#c8f0ff', danger: '#ff5a3c', blood: '#8a1f1f',
  // table
  felt: '#1f3b33', feltLight: '#2c5246', parchment: '#e6d6ae', parchmentDark: '#c9b384', ink: '#2a2118',
  // team bases
  baseHero: '#c9a04a', baseEnemy: '#8a2c2c', baseNeutral: '#7a7f88',
} as const;

export type PaletteKey = keyof typeof PAL;
