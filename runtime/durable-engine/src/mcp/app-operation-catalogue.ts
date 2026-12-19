import type { Resource, Tool } from '@earendil-works/pi-mcp';
import { readMcpAppDeclaration } from './app-declaration.ts';
import type { McpAppWireOperation } from './app-wire-grant.ts';
import { isDeepStrictEqual } from 'node:util';

type JsonSchema = boolean | Record<string, unknown>;
const integer = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value);
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const descriptive = new Set(['title', 'description', 'default', 'examples', '$comment', '$schema', 'deprecated', 'readOnly', 'writeOnly']);

/** Validate the deliberately bounded JSON Schema vocabulary a trusted Classic
 * consent surface may explain. Reject unsupported keywords, references and
 * regular expressions instead of silently presenting a weaker argument check. */
export function validateMcpAppArguments(schema: unknown, value: unknown): boolean {
  let budget = 512;
  if (!object(schema) && typeof schema !== 'boolean') return false;
  try {
    if (!object(schema) || Buffer.byteLength(JSON.stringify(schema)) > 64 * 1024) return typeof schema === 'boolean' && schema;
  } catch { return false; }
  const supported = new Set([...descriptive, 'type', 'properties', 'required', 'additionalProperties', 'enum', 'const',
    'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'minLength', 'maxLength',
    'minItems', 'maxItems', 'uniqueItems', 'items', 'prefixItems', 'minProperties', 'maxProperties', 'allOf', 'anyOf', 'oneOf']);
  let schemaBudget = 512;
  const schemaValid = (rule: JsonSchema, depth = 0): boolean => {
    if (--schemaBudget < 0 || depth > 24) return false;
    if (typeof rule === 'boolean') return true;
    if (rule.$schema !== undefined && rule.$schema !== 'http://json-schema.org/draft-07/schema#' &&
        rule.$schema !== 'https://json-schema.org/draft/2020-12/schema') return false;
    if (Object.keys(rule).some(key => !supported.has(key))) return false;
    for (const keyword of ['allOf', 'anyOf', 'oneOf'] as const) if (rule[keyword] !== undefined &&
      (!Array.isArray(rule[keyword]) || !(rule[keyword] as unknown[]).length ||
       !(rule[keyword] as unknown[]).every(part => (typeof part === 'boolean' || object(part)) && schemaValid(part as JsonSchema, depth + 1)))) return false;
    const properties = rule.properties;
    if (properties !== undefined && (!object(properties) || !Object.values(properties).every(part =>
      (typeof part === 'boolean' || object(part)) && schemaValid(part as JsonSchema, depth + 1)))) return false;
    for (const keyword of ['items', 'additionalProperties'] as const) if (rule[keyword] !== undefined &&
      !((typeof rule[keyword] === 'boolean' || object(rule[keyword])) && schemaValid(rule[keyword] as JsonSchema, depth + 1))) return false;
    if (rule.prefixItems !== undefined && (!Array.isArray(rule.prefixItems) || !rule.prefixItems.every(part =>
      (typeof part === 'boolean' || object(part)) && schemaValid(part as JsonSchema, depth + 1)))) return false;
    return true;
  };
  if (!schemaValid(schema as JsonSchema)) return false;
  const valid = (rule: JsonSchema, item: unknown, depth = 0): boolean => {
    if (--budget < 0 || depth > 24 || typeof rule === 'boolean') return budget >= 0 && (rule === true || rule !== false);

    for (const [keyword, combine] of [['allOf', 'all'], ['anyOf', 'any'], ['oneOf', 'one']] as const) {
      const variants = rule[keyword];
      if (variants === undefined) continue;
      if (!Array.isArray(variants) || !variants.length || !variants.every(part => typeof part === 'boolean' || object(part))) return false;
      const count = variants.filter(part => valid(part as JsonSchema, item, depth + 1)).length;
      if (combine === 'all' ? count !== variants.length : combine === 'any' ? count === 0 : count !== 1) return false;
    }
    if ('const' in rule && !isDeepStrictEqual(item, rule.const)) return false;
    if (Array.isArray(rule.enum) && !rule.enum.some(choice => isDeepStrictEqual(item, choice))) return false;
    if ('enum' in rule && (!Array.isArray(rule.enum) || !rule.enum.length)) return false;
    const requested = rule.type;
    if (requested !== undefined && typeof requested !== 'string' && (!Array.isArray(requested) || !requested.length ||
        requested.some(type => typeof type !== 'string'))) return false;
    const types: readonly string[] | undefined = typeof requested === 'string' ? [requested] :
      Array.isArray(requested) ? requested as string[] : undefined;
    const matches = (type: unknown) => type === 'null' ? item === null : type === 'boolean' ? typeof item === 'boolean' :
      type === 'string' ? typeof item === 'string' : type === 'integer' ? integer(item) : type === 'number' ? typeof item === 'number' && Number.isFinite(item) :
      type === 'array' ? Array.isArray(item) : type === 'object' ? object(item) : false;
    if (types !== undefined && !types.some(matches)) return false;
    if (typeof item === 'string') {
      const length = [...item].length;
      if (rule.minLength !== undefined && (!integer(rule.minLength) || rule.minLength < 0 || length < rule.minLength) ||
          rule.maxLength !== undefined && (!integer(rule.maxLength) || rule.maxLength < 0 || length > rule.maxLength)) return false;
    }
    if (typeof item === 'number') {
      for (const key of ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf'] as const)
        if (rule[key] !== undefined && (typeof rule[key] !== 'number' || !Number.isFinite(rule[key]))) return false;
      const multiple = rule.multipleOf as number | undefined;
      if (typeof rule.minimum === 'number' && item < rule.minimum || typeof rule.maximum === 'number' && item > rule.maximum ||
          typeof rule.exclusiveMinimum === 'number' && item <= rule.exclusiveMinimum || typeof rule.exclusiveMaximum === 'number' && item >= rule.exclusiveMaximum ||
          multiple !== undefined && (multiple <= 0 || Math.abs(item / multiple - Math.round(item / multiple)) > 1e-9)) return false;
    }
    if (Array.isArray(item)) {
      if (rule.minItems !== undefined && (!integer(rule.minItems) || rule.minItems < 0 || item.length < rule.minItems) ||
          rule.maxItems !== undefined && (!integer(rule.maxItems) || rule.maxItems < 0 || item.length > rule.maxItems)) return false;
      if (rule.uniqueItems === true && item.some((entry, index) => item.findIndex(other => isDeepStrictEqual(entry, other)) !== index)) return false;
      if (rule.uniqueItems !== undefined && typeof rule.uniqueItems !== 'boolean') return false;
      if ('items' in rule && (typeof rule.items === 'boolean' || object(rule.items)) && !item.every(entry => valid(rule.items as JsonSchema, entry, depth + 1))) return false;
      if ('items' in rule && typeof rule.items !== 'boolean' && !object(rule.items)) return false;
      if (rule.prefixItems !== undefined) {
        if (!Array.isArray(rule.prefixItems) || rule.prefixItems.length > item.length) return false;
        if (!rule.prefixItems.every((part, index) => (typeof part === 'boolean' || object(part)) && valid(part as JsonSchema, item[index], depth + 1))) return false;
      }
    }
    if (object(item)) {
      const keys = Object.keys(item);
      if (rule.minProperties !== undefined && (!integer(rule.minProperties) || rule.minProperties < 0 || keys.length < rule.minProperties) ||
          rule.maxProperties !== undefined && (!integer(rule.maxProperties) || rule.maxProperties < 0 || keys.length > rule.maxProperties)) return false;
      const properties = rule.properties ?? {};
      if (!object(properties)) return false;
      const required = rule.required;
      if (required !== undefined && (!Array.isArray(required) || required.some(name => typeof name !== 'string') || new Set(required).size !== required.length)) return false;
      if (required?.some(name => !Object.hasOwn(item, name))) return false;
      for (const [name, child] of Object.entries(item)) {
        if (name in properties) { if ((typeof properties[name] !== 'boolean' && !object(properties[name])) || !valid(properties[name] as JsonSchema, child, depth + 1)) return false; }
        else if (rule.additionalProperties === false) return false;
        else if (typeof rule.additionalProperties === 'boolean') { if (!rule.additionalProperties) return false; }
        else if (rule.additionalProperties !== undefined && (!object(rule.additionalProperties) || !valid(rule.additionalProperties, child, depth + 1))) return false;
      }
    }
    return true;
  };
  return valid(schema as JsonSchema, value);
}

/** Select from a publication captured by the host for the app's own connection.
 * A caller must recheck that publication, the operation schema and user consent
 * before committing an effect. No lookup or network access happens here. */
export function selectMcpAppOperation(
  catalogue: { tools: readonly Tool[]; resources: readonly Resource[]; appResourceUri: string },
  operation: McpAppWireOperation,
): { method: 'tools/call'; tool: Tool } | { method: 'resources/read'; uri: string } | undefined {
  if (operation.method === 'tools/call') {
    let match: Tool | undefined;
    for (const tool of catalogue.tools) {
      if (tool.name !== operation.name) continue;
      // Reject ambiguity even if only one declaration is visible to the app.
      if (match) return;
      match = tool;
    }
    if (!match || !readMcpAppDeclaration(match._meta).app || match.execution?.taskSupport === 'required' ||
        !validateMcpAppArguments(match.inputSchema, operation.arguments)) return;
    return { method: operation.method, tool: match };
  }
  const { uri } = operation;
  // SEP-1865 allows servers to omit the App's own declared URI from resources/list.
  // Other URIs need an exact listing; neither templates nor schemes imply a grant.
  if (uri === catalogue.appResourceUri || catalogue.resources.some(resource => resource.uri === uri))
    return { method: operation.method, uri };
}
