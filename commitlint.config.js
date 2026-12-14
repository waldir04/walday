/**
 * Single Conventional Commits grammar.
 *
 * This configuration is the only grammar used by the local `commit-msg`
 * hook, the `Validate PR title` check, and the shared corpus tests.
 */
export default {
  extends: ['@commitlint/config-conventional'],
};
