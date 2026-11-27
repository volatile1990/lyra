// Datenmodell eines Lyra-Projekts. Koordinaten in Metern:
// x von der linken Wand nach rechts, y vom Boden nach oben, z von der Frontwand nach hinten.

export type Vec3 = [number, number, number];

export type MaterialKind = 'rigid' | 'porous' | 'air' | 'perforated';
export interface Material {
  id: string;
  name: string;
  kind: MaterialKind;
  sigma?: number;          // Strömungswiderstand in Pa·s/m² (nur porös)
  porosity?: number;       // Porosität 0…1 (nur porös, Standard 0,98)
  tortuosity?: number;     // Tortuosität ≥ 1 (nur porös, Standard 1,05)
  open?: number;           // Lochanteil 0…1 (nur Lochplatte)
  hole?: number;           // Lochdurchmesser in m (nur Lochplatte)
  color: string;
  note?: string;
}

export type Face = 'front' | 'back' | 'left' | 'right' | 'down' | 'up';

interface ElementBase {
  id: string;
  name: string;
  group: string;
  enabled: boolean;
  at: Vec3;
}
export interface BlockElement extends ElementBase {
  kind: 'block';
  material: string;
  size: Vec3;
}
export interface SourceElement extends ElementBase {
  kind: 'source';
  material: string;        // Gehäuse
  size: Vec3;
  face: Face;              // Abstrahlrichtung: front = in den Raum (+z), back = zur Front (−z), left = −x, right = +x, down = −y
  drivers: number[];       // Höhen der Tieftöner über dem Boden in m; leer = Mitte der Schallwand
  channels: string[];
  gain: number;
  polarity: 1 | -1;
  delay: number;           // ms
}
export interface ListenerElement extends ElementBase {
  kind: 'listener';
}
export type RoomElement = BlockElement | SourceElement | ListenerElement;

export interface Measurement {
  id: string;
  name: string;
  channel: string;
  listener: string;        // Element-ID des Hörplatzes
  date?: string;
  note?: string;
  points: [number, number][];   // [Hz, dB]
}

export interface SimSettings {
  channel: string;
  dx: number;
  duration: number;
  planes: { y: number; x: number; z: number };
}

export interface Project {
  id: string;
  name: string;
  description?: string;
  version: number;
  room: { width: number; length: number; height: number };
  sim: SimSettings;
  elements: RoomElement[];
  measurements: Measurement[];
  created?: string;
  updated?: string;
}

export interface ProjectInfo { id: string; name: string; updated: string | null; elements: number }
export interface TemplateInfo { id: string; name: string; description: string }

// Faces → Richtungsvektor
export const FACE_DIR: Record<Face, Vec3> = {
  front: [0, 0, 1], back: [0, 0, -1], left: [-1, 0, 0], right: [1, 0, 0], down: [0, -1, 0], up: [0, 1, 0]
};
export const FACE_LABEL: Record<Face, string> = {
  front: 'nach hinten in den Raum', back: 'nach vorn zur Front', left: 'nach links', right: 'nach rechts', down: 'nach unten', up: 'nach oben'
};
