const valid = "valid";
const invalid = "invalid";
const unsupported = "unsupported";
const maxDepth = 24;
const maxSteps = 4096;

const knownKeywords = new Set([
  "type", "properties", "required", "additionalProperties", "items", "enum", "const",
  "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum",
  "minLength", "maxLength", "minItems", "maxItems", "minProperties", "maxProperties",
  "title", "description", "default", "examples", "deprecated", "readOnly", "writeOnly", "$comment",
]);
const draft2020 = "https://json-schema.org/draft/2020-12/schema";
const draft7 = "http://json-schema.org/draft-07/schema#";
const supportedDialects = new Set([draft2020, "https://json-schema.org/draft/2019-09/schema", draft7]);

function record(value) {
  if (value === null || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

const types = new Map([
  ["object", record], ["array", Array.isArray], ["null", value => value === null],
  ["integer", Number.isInteger], ["number", Number.isFinite],
  ["boolean", value => typeof value === "boolean"], ["string", value => typeof value === "string"],
]);

function* ownKeys(value) {
  for (const key in value) if (Object.hasOwn(value, key)) yield key;
}

// Validate only the constraints understood here. The peer still validates every call.
export function validateDiscoveredArguments(inputSchema, args) {
  let steps = maxSteps;
  const withinBudget = (depth = 0) => steps-- > 0 && depth <= maxDepth;

  function equal(left, right, depth) {
    if (!withinBudget(depth)) return unsupported;
    if (left === right) return valid;
    const array = Array.isArray(left);
    if (array ? !Array.isArray(right) || left.length !== right.length : !record(left) || !record(right)) return invalid;
    let outcome = valid;
    for (const key of ownKeys(left)) {
      if (!withinBudget(depth)) return unsupported;
      if (!Object.hasOwn(right, key)) return invalid;
      const match = equal(left[key], right[key], depth + 1);
      if (match === invalid) return invalid;
      if (match === unsupported) outcome = unsupported;
    }
    if (!array) for (const key of ownKeys(right)) {
      if (!withinBudget(depth)) return unsupported;
      if (!Object.hasOwn(left, key)) return invalid;
    }
    return outcome;
  }

  function member(value, alternatives, depth) {
    let outcome = invalid;
    for (const alternative of alternatives) {
      const match = equal(value, alternative, depth);
      if (match === valid) return valid;
      if (match === unsupported) outcome = unsupported;
      if (steps <= 0) break;
    }
    return outcome;
  }

  function checkType(value, type) {
    if (typeof type === "string") return types.has(type) ? (types.get(type)(value) ? valid : invalid) : unsupported;
    if (!Array.isArray(type) || !type.length) return unsupported;
    let outcome = invalid;
    for (const choice of type) {
      if (!withinBudget()) return unsupported;
      if (!types.has(choice)) outcome = unsupported;
      else if (types.get(choice)(value)) return valid;
    }
    return outcome;
  }

  function walk(schema, value, depth, dialect = draft2020) {
    if (!withinBudget(depth)) return unsupported;
    if (schema === true) return valid;
    if (schema === false) return invalid;
    if (!record(schema)) return unsupported;
    if (schema.$schema !== undefined) dialect = schema.$schema;
    if (!supportedDialects.has(dialect)) return unsupported;
    if (dialect === draft7 && Object.hasOwn(schema, "$ref")) return unsupported;
    let uncertain = false;
    const fails = result => {
      if (result === unsupported) uncertain = true;
      return result === invalid;
    };
    const bounds = (actual, min, max, exclusive = false) => {
      if ((min !== undefined && !Number.isFinite(min)) || (max !== undefined && !Number.isFinite(max))) uncertain = true;
      return (Number.isFinite(min) && (exclusive ? actual <= min : actual < min)) ||
        (Number.isFinite(max) && (exclusive ? actual >= max : actual > max));
    };
    if (schema.type !== undefined && fails(checkType(value, schema.type))) return invalid;
    if (Object.hasOwn(schema, "const") && fails(equal(value, schema.const, depth))) return invalid;
    if (schema.enum !== undefined) {
      const values = schema.enum;
      if (fails(Array.isArray(values) && values.length ? member(value, values, depth) : unsupported)) return invalid;
    }
    if (Number.isFinite(value) && (bounds(value, schema.minimum, schema.maximum) ||
        bounds(value, schema.exclusiveMinimum, schema.exclusiveMaximum, true))) return invalid;
    if (typeof value === "string" && (schema.minLength !== undefined || schema.maxLength !== undefined)) {
      if (value.length <= 80_000) {
        let length = 0;
        for (const _ of value) length++;
        if (bounds(length, schema.minLength, schema.maxLength)) return invalid;
      } else uncertain = true;
    }
    if (Array.isArray(value)) {
      if (bounds(value.length, schema.minItems, schema.maxItems)) return invalid;
      if (schema.items !== undefined) {
        const items = schema.items;
        // The peer checks prefixItems. In Draft 2020-12, items starts after that prefix.
        const prefix = dialect === draft2020 ? schema.prefixItems : undefined;
        if ((prefix !== undefined && !Array.isArray(prefix)) || (!record(items) && typeof items !== "boolean")) uncertain = true;
        else for (let index = prefix?.length ?? 0; index < value.length; index++) {
          if (steps <= 0) { uncertain = true; break; }
          if (fails(walk(items, value[index], depth + 1, dialect))) return invalid;
        }
      }
    }
    if (record(value)) {
      const { properties, required, additionalProperties } = schema;
      if (required !== undefined) {
        if (!Array.isArray(required)) uncertain = true;
        else for (const key of required) {
          if (!withinBudget(depth)) return unsupported;
          if (typeof key !== "string") uncertain = true;
          else if (!Object.hasOwn(value, key)) return invalid;
        }
      }
      const named = record(properties);
      if (properties !== undefined && !named) uncertain = true;
      let count = 0;
      for (const key of ownKeys(value)) {
        if (!withinBudget(depth)) return unsupported;
        count++;
        if (Number.isFinite(schema.maxProperties) && count > schema.maxProperties) return invalid;
        if (named && Object.hasOwn(properties, key)) {
          if (fails(walk(properties[key], value[key], depth + 1, dialect))) return invalid;
        } else if (properties === undefined || named) {
          // An unsupported patternProperties rule can classify a key as declared.
          if (!Object.hasOwn(schema, "patternProperties") && additionalProperties !== undefined &&
              fails(walk(additionalProperties, value[key], depth + 1, dialect))) return invalid;
        }
      }
      if (bounds(count, schema.minProperties, schema.maxProperties)) return invalid;
    }
    for (const keyword of ownKeys(schema)) {
      if (!withinBudget(depth)) return unsupported;
      if (keyword !== "$schema" && !knownKeywords.has(keyword)) uncertain = true;
    }
    return uncertain ? unsupported : valid;
  }

  if (!record(args)) return invalid;
  return walk(inputSchema, args, 0);
}
