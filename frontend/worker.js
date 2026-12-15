/**
 * Minimal Cloudflare Worker entry for the SPA static assets.
 *
 * Assets are normally served directly by the assets layer. This entry ensures
 * deploys replace any pre-existing Worker script and forwards unmatched paths
 * to the assets binding, where SPA fallback and `_headers` rules apply.
 */
export default {
  async fetch(request, env) {
    return env.ASSETS.fetch(request)
  },
}
