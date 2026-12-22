/** Every instanced prop. The order defines the numeric id shared by workers and renderer. */
export const KINDS = [
  // trees
  'oak', 'birch', 'maple', 'spruce', 'pine', 'acacia', 'glowcap', 'frond',
  // undergrowth and stones
  'bush', 'heather', 'sage', 'cactus', 'rock_a', 'rock_b', 'boulder', 'crystal', 'tendril', 'icestone',
  // forest floor
  'fern', 'foxglove', 'umbel', 'shrub', 'shrub2', 'ivybush', 'tallgrass', 'log', 'stump', 'cliff_a', 'cliff_b', 'cliff_c',
  // road furniture
  'rail', 'post', 'sign_left', 'sign_right', 'sign_info', 'pole', 'deck', 'pier', 'portal', 'pylon', 'boat',
  // buildings and props
  'house_a', 'house_b', 'barn', 'turbine', 'habitat', 'lander', 'antenna', 'solar', 'probe', 'obelisk',
] as const;
export type Kind = (typeof KINDS)[number];
export const KIND_ID = Object.fromEntries(KINDS.map((k, i) => [k, i])) as Record<Kind, number>;
export const TREE_COUNT = 8;
export const FIRST_ROADSIDE = KIND_ID.rail;
/** Instance layout: x, y, z, scale, rotY, tint, pitch, kind */
export const INST = 8;
/** Collision radius in metres at scale 1. */
export const SOLID: Partial<Record<Kind, number>> = { oak: 0.45, birch: 0.2, maple: 0.34, spruce: 0.28, pine: 0.32, acacia: 0.24, glowcap: 0.4, frond: 0.24, cactus: 0.2, rock_a: 0.7, rock_b: 0.7, boulder: 1.9, crystal: 0.7, cliff_a: 2.6, cliff_b: 2.1, cliff_c: 2.7, log: 0.8, stump: 0.4, pole: 0.17, house_a: 5.2, house_b: 5.6, barn: 7, turbine: 2.2, habitat: 4.6, lander: 3.4, antenna: 1.4, solar: 1.2, probe: 0.9, obelisk: 1 };
