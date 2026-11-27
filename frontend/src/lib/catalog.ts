import type { RoomElement } from './types';

// Vorlagen für neue Elemente. Position wird beim Einfügen in die Raummitte gelegt.
type Tpl = { label: string; hint: string; make: () => Omit<RoomElement, 'id' | 'at'> & { size?: [number, number, number] } };

export const CATALOG: Tpl[] = [
  { label: 'Absorber 120 × 120 × 20', hint: 'Glaswolle 5 kPa·s/m²', make: () => ({ kind: 'block', name: 'Absorber 120 × 120', group: 'Absorber', material: 'gw5', size: [0.2, 1.2, 1.2], enabled: true }) },
  { label: 'Absorber 60 × 60 × 10', hint: 'Mineralwolle 6 kPa·s/m²', make: () => ({ kind: 'block', name: 'Absorber 60 × 60', group: 'Absorber', material: 'mw6', size: [0.1, 0.6, 0.6], enabled: true }) },
  { label: 'Deckenabsorber 120 × 120 × 20', hint: 'liegend unter der Decke', make: () => ({ kind: 'block', name: 'Deckenabsorber', group: 'Absorber', material: 'gw5', size: [1.2, 0.2, 1.2], enabled: true }) },
  { label: 'Eckabsorber 40 × 40, raumhoch', hint: 'Mineralwolle 10 kPa·s/m²', make: () => ({ kind: 'block', name: 'Eckabsorber', group: 'Absorber', material: 'mw10', size: [0.4, 2.3, 0.4], enabled: true }) },
  { label: 'Diffusor 60 × 60 × 15', hint: 'schallhart, Holz', make: () => ({ kind: 'block', name: 'Diffusor', group: 'Diffusoren', material: 'holz', size: [0.15, 0.6, 0.6], enabled: true }) },
  { label: 'Lochplatte 120 × 60', hint: 'vor Absorber, 16 mm', make: () => ({ kind: 'block', name: 'Lochplatte', group: 'Absorber', material: 'lochplatte', size: [0.016, 0.6, 1.2], enabled: true }) },
  { label: 'Platte, Wand', hint: 'schallhart, 2 cm', make: () => ({ kind: 'block', name: 'Platte', group: 'Bauteile', material: 'holz', size: [1.0, 1.0, 0.02], enabled: true }) },
  { label: 'Freiraum', hint: 'Luft, schneidet frei', make: () => ({ kind: 'block', name: 'Freiraum', group: 'Bauteile', material: 'luft', size: [0.5, 0.5, 0.5], enabled: true }) },
  { label: 'Sessel', hint: 'Polster', make: () => ({ kind: 'block', name: 'Sessel', group: 'Sitze', material: 'polster', size: [0.85, 1.0, 0.85], enabled: true }) },
  { label: 'Sofa', hint: 'Polster', make: () => ({ kind: 'block', name: 'Sofa', group: 'Sitze', material: 'polster', size: [2.0, 0.85, 0.9], enabled: true }) },
  { label: 'Person', hint: 'sitzend', make: () => ({ kind: 'block', name: 'Person', group: 'Sitze', material: 'person', size: [0.44, 0.8, 0.3], enabled: true }) },
  { label: 'Lautsprecher, Standbox', hint: 'strahlt in den Raum', make: () => ({ kind: 'source', name: 'Standlautsprecher', group: 'Lautsprecher', material: 'gehaeuse', size: [0.22, 1.1, 0.35], face: 'front', drivers: [0.35, 0.55], channels: ['NEU'], gain: 1, polarity: 1, delay: 0, enabled: true }) },
  { label: 'Lautsprecher, Regal/Wand', hint: 'kompakt', make: () => ({ kind: 'source', name: 'Kompaktlautsprecher', group: 'Lautsprecher', material: 'gehaeuse', size: [0.2, 0.35, 0.25], face: 'front', drivers: [], channels: ['NEU'], gain: 1, polarity: 1, delay: 0, enabled: true }) },
  { label: 'Deckenlautsprecher', hint: 'strahlt nach unten', make: () => ({ kind: 'source', name: 'Deckenlautsprecher', group: 'Lautsprecher', material: 'gehaeuse', size: [0.15, 0.1, 0.15], face: 'down', drivers: [], channels: ['NEU'], gain: 1, polarity: 1, delay: 0, enabled: true }) },
  { label: 'Subwoofer', hint: 'strahlt in den Raum', make: () => ({ kind: 'source', name: 'Subwoofer', group: 'Subwoofer', material: 'gehaeuse', size: [0.5, 0.5, 0.5], face: 'front', drivers: [], channels: ['SUB'], gain: 1, polarity: 1, delay: 0, enabled: true }) },
  { label: 'Hörplatz', hint: 'Messpunkt, Ohrhöhe', make: () => ({ kind: 'listener', name: 'Hörplatz', group: 'Hörplätze', enabled: true }) }
];
