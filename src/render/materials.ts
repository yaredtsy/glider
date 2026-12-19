import { Color, MeshPhysicalMaterial, MeshStandardMaterial } from 'three'

/** Shared materials for the rider + glider (never allocated per frame). */
export const GUNMETAL = '#5b6777'
export const CYAN = '#33d6ff'
export const RED = '#e0524a'
export const SUIT = '#2c333d'
export const SUIT_PANEL = '#8a95a3'
export const ARMOR = '#dfe4ea'

export const mats = {
  gunmetal: new MeshStandardMaterial({ color: GUNMETAL, metalness: 0.55, roughness: 0.38, flatShading: true }),
  /** faceted plates: vertex colours give lighter top faces and darker undersides */
  plate: new MeshStandardMaterial({ color: '#ffffff', vertexColors: true, metalness: 0.55, roughness: 0.38, flatShading: true }),
  /** feather / armor plates: vertex colours give silver-white tops and darker undersides */
  armor: new MeshStandardMaterial({ color: '#ffffff', vertexColors: true, metalness: 0.3, roughness: 0.35, flatShading: true }),
  armorSmooth: new MeshStandardMaterial({ color: ARMOR, metalness: 0.2, roughness: 0.38 }),
  gunmetalSmooth: new MeshStandardMaterial({ color: GUNMETAL, metalness: 0.55, roughness: 0.38 }),
  cyan: new MeshStandardMaterial({
    color: new Color(CYAN).multiplyScalar(0.3),
    emissive: CYAN,
    emissiveIntensity: 2.0,
    toneMapped: false,
  }),
  red: new MeshStandardMaterial({ color: RED, roughness: 0.45, metalness: 0.25, flatShading: true }),
  redSmooth: new MeshStandardMaterial({ color: RED, roughness: 0.45, metalness: 0.25 }),
  suit: new MeshStandardMaterial({ color: SUIT, roughness: 0.7, metalness: 0.1 }),
  suitPanel: new MeshStandardMaterial({ color: SUIT_PANEL, roughness: 0.55, metalness: 0.25 }),
  helmet: new MeshPhysicalMaterial({ color: '#d9dee5', roughness: 0.3, metalness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.2 }),
  boot: new MeshStandardMaterial({ color: '#3a424d', roughness: 0.5, metalness: 0.3 }),
  visor: new MeshPhysicalMaterial({ color: '#05080b', roughness: 0.05, metalness: 0.6, clearcoat: 1, clearcoatRoughness: 0.05 }),
  fin: new MeshStandardMaterial({ color: '#3c4652', metalness: 0.5, roughness: 0.4, flatShading: true, side: 2 }),
}
