import { describe, it, expect } from 'vitest';
import { loadConfig, DEFAULT_SOURCE_REPO } from './config.js';
import { withChecksum } from './client/token.js';

const TOKEN = withChecksum(`qclp_${'deadbeef'.repeat(8)}`);
const base = { QC_LINK_API_URL: 'http://localhost:3000/api/v1', QC_LINK_TOKEN: TOKEN };

describe('[FR-5] AC-5.2: QC_LINK_SOURCE_REPO', () => {
    it('[FR-5] AC-5.2: defaults to example-functional-cases', () => {
        expect(loadConfig(base).sourceRepo).toBe('example-functional-cases');
        expect(DEFAULT_SOURCE_REPO).toBe('example-functional-cases');
    });

    it('[FR-5] AC-5.2: a set value is used, trimmed', () => {
        expect(loadConfig({ ...base, QC_LINK_SOURCE_REPO: '  my-repo ' }).sourceRepo).toBe('my-repo');
    });

    it('[FR-5] AC-5.2: a blank value falls back to the default', () => {
        expect(loadConfig({ ...base, QC_LINK_SOURCE_REPO: '   ' }).sourceRepo).toBe('example-functional-cases');
        expect(loadConfig({ ...base, QC_LINK_SOURCE_REPO: '' }).sourceRepo).toBe('example-functional-cases');
    });
});
