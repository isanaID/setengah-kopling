// salinan dari kemudipeta e3b0e55
// The shared map core, as one import for kemudipeta and the simulator's vendor copy.
// Pure modules plus the injected-network sources; relative imports only.
export * from './tiles.js';
export * from './terrain.js';
export * from './roads.js';
// The touch index (growRoadTouches, roadTouches, roadTouchesDone) stays private: junction-shape.js
// and arm-path.js import it directly, and prepareJunctionShapes is the way to build it ahead (R20).
export { CLUSTER_MAX_M, CLUSTER_GAP_PAD_M, junctionGraph } from './junctions.js';
export * from './junction-shape.js';
export * from './tile.js';
export * from './pack.js';
export * from './sources.js';
