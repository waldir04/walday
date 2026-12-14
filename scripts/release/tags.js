/**
 * Component tag parsing.
 *
 * A release tag satisfies a package only when it matches
 * `^<component>-v<MAJOR.MINOR.PATCH>$`. Because both packages share the `v`
 * version marker, the component prefix is the only discriminator.
 *
 * @typedef {{ component: string, version: string, name: string }} ComponentTag
 * @typedef {{ tag: string, reason: string }} RejectedTag
 * @typedef {{ component: string, matchingTags: string[], rejected: RejectedTag[] }} TagMatchResult
 */

import { PACKAGES, TAG_PREFIXES, buildComponentTagMatcher } from './constants.js';

/** @type {Map<string, RegExp>} */
const matchers = new Map(PACKAGES.map((component) => [component, buildComponentTagMatcher(component)]));

/**
 * Parse a tag into its component and version.
 *
 * @param {unknown} name Candidate tag name.
 * @returns {ComponentTag | null} The parsed tag, or `null` when it is not a
 *   valid component tag for any package.
 */
export function parseComponentTag(name) {
  if (typeof name !== 'string') return null;

  for (const component of PACKAGES) {
    const matcher = matchers.get(component);
    if (matcher && matcher.test(name)) {
      return {
        component,
        version: name.slice(TAG_PREFIXES[component].length),
        name,
      };
    }
  }

  return null;
}

/**
 * Match tag names against exactly one package and report rejected entries.
 *
 * @param {unknown} tags Raw tag names.
 * @param {string} component Package to match (`frontend` or `backend`).
 * @returns {TagMatchResult}
 */
export function matchComponentTags(tags, component) {
  if (!TAG_PREFIXES[component]) {
    throw new Error(`Unknown release component: ${component}`);
  }
  if (!Array.isArray(tags)) {
    throw new TypeError('Tag list must be an array of names.');
  }

  /** @type {string[]} */
  const matchingTags = [];
  /** @type {RejectedTag[]} */
  const rejected = [];

  for (const tag of tags) {
    if (typeof tag !== 'string') {
      rejected.push({ tag: String(tag), reason: 'Tag is not a string.' });
      continue;
    }

    const parsed = parseComponentTag(tag);
    if (!parsed) {
      rejected.push({ tag, reason: `Tag does not match ${component}-vMAJOR.MINOR.PATCH.` });
      continue;
    }
    if (parsed.component !== component) {
      rejected.push({ tag, reason: `Tag belongs to ${parsed.component}, not ${component}.` });
      continue;
    }

    matchingTags.push(tag);
  }

  return { component, matchingTags, rejected };
}
