// Look definitions of the collectible dice sets.

export type DiceStyle = 'ivory' | 'sapphire' | 'obsidian' | 'ember' | 'moonstone';

export interface StyleDef {
  // ── colour atlas ──
  /** body colour and the two tones it is marbled with (css) */
  base: string;
  veinDark: string;
  veinLight: string;
  /** 0..1 strength of the marbling */
  marble: number;
  /** marbling feature scale (bigger = larger swirls) */
  marbleScale: number;
  /** fine parallel grain (ivory) 0..1 */
  grain: number;
  /** bright mineral flecks per face cell */
  flecks: number;
  fleckColor: string;
  /** numeral ink and the darker tone lining the engraving */
  ink: string;
  inkShade: string;
  /** 0..1 metalness of the ink (gold leaf / silver) */
  inkMetal: number;
  // ── material ──
  roughness: number;
  inkRoughness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  sheen: number;
  sheenColor: number;
  sheenRoughness: number;
  iridescence: number;
  iridescenceIOR: number;
  iridescenceRange: [number, number];
  specularIntensity: number;
  specularColor: number;
  ior: number;
  envMapIntensity: number;
  normalScale: number;
  /** numerals' own light (obsidian) */
  inkGlow: number;
  inkGlowIntensity: number;
  /** linear rgb multiplier at the middle of each face (edges stay 1) */
  coreTint: [number, number, number];
  /** inner light of translucent bodies: colour, constant strength near edges, strength at grazing angles */
  glow: number;
  glowEdge: number;
  glowFresnel: number;
  /**
   * environment light that enters the body and is thrown back by its far faces (needs scene.environment):
   * strength, and how blurred it is (0 = crisp gem, 1 = milky)
   */
  inner: number;
  innerBlur: number;
}

export const DICE_STYLES: Record<DiceStyle, StyleDef> = {
  // carved, hand-polished ivory-like resin; antique gold leaf in the engraving
  ivory: {
    base: '#d6c49c', veinDark: '#b2946a', veinLight: '#f4e9cf', marble: 0.48, marbleScale: 1.0, grain: 0.7,
    flecks: 0, fleckColor: '#ffffff',
    ink: '#a06a14', inkShade: '#3a2206', inkMetal: 0.7,
    roughness: 0.44, inkRoughness: 0.3, clearcoat: 0.4, clearcoatRoughness: 0.3,
    sheen: 0.5, sheenColor: 0xffb878, sheenRoughness: 0.5,
    iridescence: 0, iridescenceIOR: 1.3, iridescenceRange: [100, 400],
    specularIntensity: 0.8, specularColor: 0xfff1dc, ior: 1.52, envMapIntensity: 1, normalScale: 1.15,
    inkGlow: 0x000000, inkGlowIntensity: 0,
    coreTint: [0.92, 0.88, 0.8], glow: 0xff9448, glowEdge: 0.02, glowFresnel: 0.03, inner: 0.1, innerBlur: 0.75,
  },
  // deep blue crystal, gold numerals
  sapphire: {
    base: '#07206e', veinDark: '#020825', veinLight: '#2459cf', marble: 0.9, marbleScale: 1.5, grain: 0,
    flecks: 30, fleckColor: '#9fd0ff',
    ink: '#f2c55c', inkShade: '#01061f', inkMetal: 0.8,
    roughness: 0.1, inkRoughness: 0.26, clearcoat: 1, clearcoatRoughness: 0.03,
    sheen: 0.35, sheenColor: 0x3f8dff, sheenRoughness: 0.3,
    iridescence: 0.3, iridescenceIOR: 1.6, iridescenceRange: [180, 420],
    specularIntensity: 1, specularColor: 0xcfe4ff, ior: 1.76, envMapIntensity: 1.2, normalScale: 1.2,
    inkGlow: 0x000000, inkGlowIntensity: 0,
    coreTint: [0.42, 0.46, 0.6], glow: 0x1f5cff, glowEdge: 0.025, glowFresnel: 0.05, inner: 0.5, innerBlur: 0.13,
  },
  // black volcanic glass, numerals glowing like banked embers (enemy dice)
  obsidian: {
    base: '#060608', veinDark: '#010102', veinLight: '#1c1c26', marble: 0.7, marbleScale: 2.2, grain: 0,
    flecks: 12, fleckColor: '#565c70',
    ink: '#d9340a', inkShade: '#1a0300', inkMetal: 0,
    roughness: 0.07, inkRoughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.02,
    sheen: 0, sheenColor: 0x7a86a8, sheenRoughness: 0.3,
    iridescence: 0.25, iridescenceIOR: 1.8, iridescenceRange: [250, 520],
    specularIntensity: 1, specularColor: 0xb4c8ff, ior: 1.62, envMapIntensity: 0.9, normalScale: 1.2,
    inkGlow: 0xff3206, inkGlowIntensity: 1.45,
    coreTint: [0.8, 0.8, 0.9], glow: 0x5a3cff, glowEdge: 0.0, glowFresnel: 0.02, inner: 0.1, innerBlur: 0.1,
  },
  // dark red garnet, gold numerals
  ember: {
    base: '#2f0306', veinDark: '#0c0001', veinLight: '#6a0f0c', marble: 0.85, marbleScale: 1.4, grain: 0,
    flecks: 20, fleckColor: '#ff9a5c',
    ink: '#f4c964', inkShade: '#120002', inkMetal: 0.8,
    roughness: 0.11, inkRoughness: 0.26, clearcoat: 1, clearcoatRoughness: 0.04,
    sheen: 0.3, sheenColor: 0xff5a2a, sheenRoughness: 0.35,
    iridescence: 0.12, iridescenceIOR: 1.5, iridescenceRange: [200, 380],
    specularIntensity: 1, specularColor: 0xffe2d0, ior: 1.74, envMapIntensity: 1.15, normalScale: 1.2,
    inkGlow: 0x000000, inkGlowIntensity: 0,
    coreTint: [0.45, 0.36, 0.36], glow: 0xff2408, glowEdge: 0.025, glowFresnel: 0.05, inner: 0.38, innerBlur: 0.13,
  },
  // pale, softly luminous blue-white feldspar with a drifting blue sheen; silver numerals
  moonstone: {
    base: '#a9bdd8', veinDark: '#7b96c2', veinLight: '#eef4fc', marble: 0.8, marbleScale: 1.7, grain: 0,
    flecks: 8, fleckColor: '#ffffff',
    ink: '#77859c', inkShade: '#1f2838', inkMetal: 0.85,
    roughness: 0.26, inkRoughness: 0.26, clearcoat: 0.85, clearcoatRoughness: 0.14,
    sheen: 1, sheenColor: 0x4f8cff, sheenRoughness: 0.4,
    iridescence: 0.9, iridescenceIOR: 1.38, iridescenceRange: [260, 560],
    specularIntensity: 1, specularColor: 0xe6f0ff, ior: 1.52, envMapIntensity: 1.05, normalScale: 1.1,
    inkGlow: 0x000000, inkGlowIntensity: 0,
    coreTint: [0.74, 0.83, 0.97], glow: 0x3f84ff, glowEdge: 0.06, glowFresnel: 0.3, inner: 0.5, innerBlur: 0.45,
  },
};

export const DICE_STYLE_NAMES = Object.keys(DICE_STYLES) as DiceStyle[];
