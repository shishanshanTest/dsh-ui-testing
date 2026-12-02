import remote, { workflowDescriptor } from '../shared/remote.js';

// Loader validates this face and owns its registration; do not also register it in the Service.
export const TYPERT = Object.freeze({
  package: remote.package,
  face: 'host',
  schemas: Object.freeze([]),
  model: Object.freeze({ services: [], events: [], objects: [] }),
  invocations: Object.freeze([...remote.descriptors,workflowDescriptor]),
});
