import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  CORPUS,
  INVALID_MESSAGES,
  VALID_MESSAGES,
  lintThroughConfig,
} from '../messages.js';

test('the corpus contains valid, invalid, and breaking messages', () => {
  assert.ok(VALID_MESSAGES.length > 0);
  assert.ok(INVALID_MESSAGES.length > 0);
  assert.ok(CORPUS.some((entry) => entry.message.includes('!')));
  assert.ok(CORPUS.some((entry) => entry.message.includes('BREAKING CHANGE:')));
  assert.ok(CORPUS.some((entry) => entry.message.includes('BREAKING-CHANGE:')));
});

test('the local commit channel accepts and rejects the whole corpus', async () => {
  for (const entry of CORPUS) {
    const result = await lintThroughConfig(entry.message, 'commit');
    assert.equal(
      result.valid,
      entry.valid,
      `commit channel misclassified ${JSON.stringify(entry.message)}: ${JSON.stringify(result.errors)}`,
    );
  }
});

test('the pull-request-title channel classifies every carriable message identically', async () => {
  for (const entry of CORPUS) {
    if (!entry.channels.includes('pull-request-title')) continue;
    const result = await lintThroughConfig(entry.message, 'pull-request-title');
    assert.equal(
      result.valid,
      entry.valid,
      `title channel misclassified ${JSON.stringify(entry.message)}: ${JSON.stringify(result.errors)}`,
    );
  }
});

test('both channels agree for every message each channel can carry', async () => {
  for (const entry of CORPUS) {
    if (!entry.channels.includes('pull-request-title')) continue;

    const commit = await lintThroughConfig(entry.message, 'commit');
    const title = await lintThroughConfig(entry.message, 'pull-request-title');

    assert.equal(title.valid, commit.valid, entry.message);
    assert.deepEqual(
      title.errors.map((error) => error.name),
      commit.errors.map((error) => error.name),
      entry.message,
    );
  }
});

test('the header ! marker is accepted on both channels', async () => {
  for (const message of ['feat(api)!: drop legacy field', 'feat!: drop legacy field']) {
    assert.equal((await lintThroughConfig(message, 'commit')).valid, true, message);
    assert.equal((await lintThroughConfig(message, 'pull-request-title')).valid, true, message);
  }
});

test('both breaking footer spellings are accepted on the commit channel', async () => {
  for (const footer of ['BREAKING CHANGE:', 'BREAKING-CHANGE:']) {
    const message = `feat: drop legacy field\n\n${footer} clients must migrate`;
    assert.equal((await lintThroughConfig(message, 'commit')).valid, true, footer);
  }
});
