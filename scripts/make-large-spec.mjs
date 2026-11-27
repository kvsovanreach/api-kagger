// Generates a large synthetic OpenAPI document for performance checks.
// Usage: node scripts/make-large-spec.mjs [operations=600] > large.json
const count = Number(process.argv[2] ?? 600);
const resources = Math.ceil(count / 5);

const schemas = {
  Error: { type: 'object', properties: { code: { type: 'string' }, message: { type: 'string' } } },
};
const paths = {};
const tags = [];

for (let i = 0; i < resources; i++) {
  const name = `Resource${i}`;
  const tag = `Group ${Math.floor(i / 6)}`;
  if (!tags.some((t) => t.name === tag)) tags.push({ name: tag, description: `Operations in ${tag.toLowerCase()}.` });
  schemas[name] = {
    type: 'object',
    required: ['id', 'name'],
    properties: Object.fromEntries([
      ['id', { type: 'string', format: 'uuid' }],
      ['name', { type: 'string', description: `Display name of resource ${i}.` }],
      ...Array.from({ length: 12 }, (_, f) => [
        `field_${f}`,
        f % 4 === 0
          ? { type: 'array', items: { $ref: `#/components/schemas/Resource${(i + f + 1) % resources}` } }
          : { type: ['string', 'integer', 'boolean'][f % 3], description: `Field ${f} of resource ${i}.` },
      ]),
    ]),
  };
  const ref = { $ref: `#/components/schemas/${name}` };
  const json = (schema) => ({ 'application/json': { schema } });
  const errors = { 404: { description: 'Not found.', content: json({ $ref: '#/components/schemas/Error' }) } };
  const idParam = { name: 'id', in: 'path', required: true, schema: { type: 'string' } };
  paths[`/resource-${i}`] = {
    get: {
      tags: [tag], operationId: `list${name}`, summary: `List resource ${i}`,
      parameters: [
        { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
        { name: 'cursor', in: 'query', schema: { type: 'string' } },
        { name: 'sort', in: 'query', schema: { type: 'string', enum: ['asc', 'desc'] } },
      ],
      responses: { 200: { description: 'A page.', content: json({ type: 'array', items: ref }) } },
    },
    post: {
      tags: [tag], operationId: `create${name}`, summary: `Create resource ${i}`,
      requestBody: { required: true, content: json(ref) },
      responses: { 201: { description: 'Created.', content: json(ref) }, ...errors },
    },
  };
  paths[`/resource-${i}/{id}`] = {
    parameters: [idParam],
    get: { tags: [tag], operationId: `get${name}`, summary: `Get resource ${i}`, responses: { 200: { description: 'Found.', content: json(ref) }, ...errors } },
    patch: { tags: [tag], operationId: `update${name}`, summary: `Update resource ${i}`, requestBody: { content: json(ref) }, responses: { 200: { description: 'Updated.', content: json(ref) }, ...errors } },
    delete: { tags: [tag], operationId: `delete${name}`, summary: `Delete resource ${i}`, responses: { 204: { description: 'Deleted.' }, ...errors } },
  };
}

process.stdout.write(
  JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'Large API', version: '1.0.0', description: `A synthetic spec with ${resources * 5} operations.` },
    servers: [{ url: 'https://large.example' }],
    tags,
    paths,
    components: { schemas, securitySchemes: { token: { type: 'http', scheme: 'bearer' } } },
    security: [{ token: [] }],
  }),
);
