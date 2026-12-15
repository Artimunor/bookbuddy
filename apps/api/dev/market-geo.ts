export const marketGeoAssets = {
  async fetch(url: string) {
    const path = new URL(url).pathname;
    if (!/^\/[A-Z]{2}\.json$/.test(path)) return new Response(null, { status: 404 });
    return new Response(Bun.file(new URL(`../market-geo${path}`, import.meta.url)));
  },
};
