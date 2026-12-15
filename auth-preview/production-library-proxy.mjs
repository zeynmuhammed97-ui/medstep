export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === "/library/catalog.json" || pathname.startsWith("/library/files/") ||
        pathname === "/admin/api" || pathname.startsWith("/admin/api/")) {
      return env.MEDSTEP_LIBRARY_SERVICE.fetch(request);
    }
    return env.ASSETS.fetch(request);
  }
};
