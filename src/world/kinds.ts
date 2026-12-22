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
