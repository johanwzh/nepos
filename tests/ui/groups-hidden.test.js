// Groups of lines are hidden from the UI, in every build (user 2026-11-06, backlog 132), until the design is reassessed.
import { describe, it, expect } from 'vitest';
import { GROUPS_UI } from '../../src/ui/features.js';

describe('groups of lines in the UI', () => {
  it('are off by default: no New group, Add to group or group chips', () => {
    expect(GROUPS_UI).toBe(false);
  });
});
