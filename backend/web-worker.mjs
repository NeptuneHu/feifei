// Independent public app address, backed by the existing production Worker.
// Forward the original origin, cookies and request body for same-origin auth and AI.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (['/', '/index.html', '/app', '/app/', '/app.html'].includes(url.pathname)) {
      url.pathname = '/app.html';
      return env.BACKEND.fetch(new Request(url, request));
    }
    return env.BACKEND.fetch(request);
  }
};
