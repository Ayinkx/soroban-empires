export type ResourceType = 'Iron' | 'Energy' | 'Plasma';

const RESOURCE_TYPES: readonly string[] = ['Iron', 'Energy', 'Plasma'];

/**
 * Reads a contract `ResourceType`. A Soroban enum variant without data decodes
 * to a one-item array such as `['Iron']`; the backend sends the name alone.
 *
 * @throws If the value is not a known resource.
 */
export function parseResourceType(value: string[] | string): ResourceType {
  const resource = Array.isArray(value) ? value[0] : value;
  if (!RESOURCE_TYPES.includes(resource)) {
    throw new Error(`Unknown resource type returned: ${resource}`);
  }
  return resource as ResourceType;
}
