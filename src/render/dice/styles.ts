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
  inkMetal: boolean;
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
  /** inner light of translucent bodies: colour, strength near edges, strength at grazing angles */
  glow: number;
  glowEdge: number;
  glowFresnel: number;
}

export const DICE_STYLES: Record<DiceStyle, StyleDef> = {
  // carved, hand-polished ivory-like resin; antique gold leaf in the engraving
  ivory: {
    base: '#eadcbd', veinDark: '#c9b188', veinLight: '#fbf3df', marble: 0.5, marbleScale: 1.0, grain: 0.55,
    flecks: 0, fleckColor: '#ffffff',
    ink: '#9a6a1c', inkShade: '#3d2508', inkMetal: true,
    roughness: 0.42, inkRoughness: 0.3, clearcoat: 0.45, clearcoatRoughness: 0.28,
    sheen: 0.6, sheenColor: 0xffc890, sheenRoughness: 0.55,
    iridescence: 0, iridescenceIOR: 1.3, iridescenceRange: [100, 400],
    specularIntensity: 0.8, specularColor: 0xfff1dc, ior: 1.52, envMapIntensity: 1, normalScale: 1.0,
    inkGlow: 0x000000, inkGlowIntensity: 0,
    coreTint: [0.93, 0.9, 0.84], glow: 0xff9a4a, glowEdge: 0.035, glowFresnel: 0.05,
  },
  // deep blue crystal, gold numerals
  sapphire: {
    base: '#0d2f8f', veinDark: '#040f3d', veinLight: '#2f6fe0', marble: 0.85, marbleScale: 1.5, grain: 0,
    flecks: 26, fleckColor: '#a8d4ff',
    ink: '#e3b54e', inkShade: '#02092b', inkMetal: true,
    roughness: 0.12, inkRoughness: 0.24, clearcoat: 1, clearcoatRoughness: 0.04,
    sheen: 0.9, sheenColor: 0x4f9dff, sheenRoughness: 0.35,
    iridescence: 0.35, iridescenceIOR: 1.6, iridescenceRange: [180, 420],
    specularIntensity: 1, specularColor: 0xcfe4ff, ior: 1.76, envMapIntensity: 1.25, normalScale: 1.1,
    inkGlow: 0x000000, inkGlowIntensity: 0,
    coreTint: [0.42, 0.46, 0.62], glow: 0x2a6cff, glowEdge: 0.34, glowFresnel: 0.3,
  },
  // black volcanic glass, numerals glowing like banked embers (enemy dice)
  obsidian: {
    base: '#0b0b0e', veinDark: '#020203', veinLight: '#2a2a33', marble: 0.6, marbleScale: 2.2, grain: 0,
    flecks: 10, fleckColor: '#6a6f80',
    ink: '#ff6a1f', inkShade: '#2a0600', inkMetal: false,
    roughness: 0.09, inkRoughness: 0.5, clearcoat: 1, clearcoatRoughness: 0.03,
    sheen: 0.25, sheenColor: 0x7a86a8, sheenRoughness: 0.3,
    iridescence: 0.18, iridescenceIOR: 1.8, iridescenceRange: [250, 520],
    specularIntensity: 1, specularColor: 0xffffff, ior: 1.5, envMapIntensity: 1.35, normalScale: 1.1,
    inkGlow: 0xff4a12, inkGlowIntensity: 1.9,
    coreTint: [0.85, 0.85, 0.9], glow: 0xff3a10, glowEdge: 0.02, glowFresnel: 0.03,
  },
  // dark red garnet, gold numerals
  ember: {
    base: '#7a0f16', veinDark: '#2b0206', veinLight: '#c8301f', marble: 0.8, marbleScale: 1.4, grain: 0,
    flecks: 18, fleckColor: '#ffb070',
    ink: '#edc05a', inkShade: '#1d0103', inkMetal: true,
    roughness: 0.13, inkRoughness: 0.24, clearcoat: 1, clearcoatRoughness: 0.05,
    sheen: 0.8, sheenColor: 0xff6a3a, sheenRoughness: 0.4,
    iridescence: 0.15, iridescenceIOR: 1.5, iridescenceRange: [200, 380],
    specularIntensity: 1, specularColor: 0xffe2d0, ior: 1.74, envMapIntensity: 1.2, normalScale: 1.1,
    inkGlow: 0x000000, inkGlowIntensity: 0,
    coreTint: [0.5, 0.42, 0.42], glow: 0xff2a12, glowEdge: 0.3, glowFresnel: 0.26,
  },
  // pale, softly luminous blue-white feldspar with a drifting blue sheen; silver numerals
  moonstone: {
    base: '#dfe8f2', veinDark: '#b4c6de', veinLight: '#ffffff', marble: 0.7, marbleScale: 1.7, grain: 0,
    flecks: 8, fleckColor: '#ffffff',
    ink: '#5b6b84', inkShade: '#232c3d', inkMetal: true,
    roughness: 0.22, inkRoughness: 0.28, clearcoat: 0.9, clearcoatRoughness: 0.12,
    sheen: 1, sheenColor: 0x7fb4ff, sheenRoughness: 0.45,
    iridescence: 0.75, iridescenceIOR: 1.35, iridescenceRange: [220, 480],
    specularIntensity: 1, specularColor: 0xe6f0ff, ior: 1.52, envMapIntensity: 1.1, normalScale: 1.0,
    inkGlow: 0x000000, inkGlowIntensity: 0,
    coreTint: [0.9, 0.93, 0.98], glow: 0x86b8ff, glowEdge: 0.16, glowFresnel: 0.2,
  },
};

export const DICE_STYLE_NAMES = Object.keys(DICE_STYLES) as DiceStyle[];
