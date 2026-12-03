
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/status") {
      return Response.json({
        success: true,
        project: "Study Care BD",
        platform: "Class 6-10 & SSC",
        message: "Worker API is running"
      });
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response(
      "Study Care BD Worker is running!",
      { status: 200 }
    );
  }
};
