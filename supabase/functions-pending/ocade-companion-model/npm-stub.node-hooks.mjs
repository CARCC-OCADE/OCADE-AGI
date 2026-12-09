/**
 * Node-only resolve hook for index.node-harness.ts. Maps the Deno npm: specifier that index.ts
 * imports to npm-stub.node.mjs. Nothing here runs under Deno.
 */
export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("npm:")) {
    return { url: new URL("./npm-stub.node.mjs", import.meta.url).href, shortCircuit: true };
  }

  return nextResolve(specifier, context);
}
