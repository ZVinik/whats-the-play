export type Route = { page: "list" } | { page: "puzzle"; id: string };

// The ID goes into a fetch URL, so only the pipeline's own shape (<SET>-<NNN>) is accepted: no path pieces get through.
export function parseRoute(hash: string): Route {
  const id = hash.match(/^#\/p\/(.+)$/)?.[1];
  return id && /^[A-Z0-9]+-\d{3,}$/.test(id) ? { page: "puzzle", id } : { page: "list" };
}
