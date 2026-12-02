import { describe, it, expect } from 'vitest';
import { loadConfig, describeConfig, ConfigError } from './config.js';
import { withChecksum } from './client/token.js';

const TOKEN = withChecksum(`qclp_${'deadbeef'.repeat(8)}`);
const LEGACY = `qclp_${'deadbeef'.repeat(8)}`;

describe('FR-1, FR-8, NFR-1: configuration', () => {
    const good = { QC_LINK_API_URL: 'http://localhost:3000/api/v1', QC_LINK_TOKEN: TOKEN };

    it('[FR-1] AC-1.6 FC-TOK-12: a missing token names the variable', () => {
        expect(() => loadConfig({ QC_LINK_API_URL: good.QC_LINK_API_URL })).toThrow(/QC_LINK_TOKEN/);
    });

    it('[FR-8] AC-8.4 FC-TOK-16: with neither address set the failure names both variables', () => {
        expect(() => loadConfig({ QC_LINK_TOKEN: TOKEN })).toThrow(/QC_LINK_API_URL.*QC_LINK_URL/);
    });

    it('[FR-8] rejects a non-URL address, echoing it since a URL is not a secret', () => {
        expect(() => loadConfig({ ...good, QC_LINK_API_URL: 'not a url' })).toThrow(ConfigError);
        expect(() => loadConfig({ QC_LINK_URL: 'not a url', QC_LINK_TOKEN: TOKEN })).toThrow(/QC_LINK_URL/);
    });

    it('[FR-8] rejects a non-http scheme', () => {
        expect(() => loadConfig({ ...good, QC_LINK_API_URL: 'file:///etc/passwd' })).toThrow(/http/);
    });

    it('[FR-8] trims a trailing slash so paths join predictably', () => {
        expect(loadConfig({ ...good, QC_LINK_API_URL: 'http://x/api/v1//' }).apiUrl).toBe('http://x/api/v1');
    });

    it('[FR-8] AC-8.1 FC-TOK-13: only QC_LINK_API_URL behaves as before', () => {
        const config = loadConfig(good);
        expect(config.apiUrl).toBe('http://localhost:3000/api/v1');
        expect(config.qcLinkUrl).toBeUndefined();
    });

    it('[FR-8] AC-8.2 FC-TOK-14: only QC_LINK_URL is enough and is reduced to its origin', () => {
        const config = loadConfig({ QC_LINK_URL: 'https://api.example.com/some/path/', QC_LINK_TOKEN: TOKEN });
        expect(config.apiUrl).toBeUndefined();
        expect(config.qcLinkUrl).toBe('https://api.example.com');
    });

    it('[FR-8] AC-8.3 FC-TOK-15: with both set, both are kept (the API address wins for requests)', () => {
        const config = loadConfig({ ...good, QC_LINK_URL: 'https://api.example.com' });
        expect(config.apiUrl).toBe('http://localhost:3000/api/v1');
        expect(config.qcLinkUrl).toBe('https://api.example.com');
    });

    it('[FR-1] AC-1.4: the token is trimmed; a legacy token is flagged', () => {
        expect(loadConfig({ ...good, QC_LINK_TOKEN: `${TOKEN}\n` }).token).toBe(TOKEN);
        expect(loadConfig({ ...good, QC_LINK_TOKEN: LEGACY }).legacyToken).toBe(true);
        expect(loadConfig(good).legacyToken).toBe(false);
    });

    it('[FR-1] AC-1.2 FC-TOK-3: a malformed token is refused at configuration time', () => {
        expect(() => loadConfig({ ...good, QC_LINK_TOKEN: 'qclp_abc' })).toThrow(/QC_LINK_TOKEN/);
    });

    it('[NFR-1] FC-MCP-62: the only rendering of config omits the token', () => {
        const rendered = describeConfig(loadConfig(good));

        expect(rendered).not.toContain(TOKEN);
        expect(rendered).toContain('http://localhost:3000/api/v1');
    });

    it('[NFR-1] a configuration error never quotes the token', () => {
        const secret = `${TOKEN.slice(0, -8)}`;
        for (const env of [
            { QC_LINK_TOKEN: secret, QC_LINK_API_URL: 'nonsense' },
            { QC_LINK_TOKEN: secret, QC_LINK_API_URL: good.QC_LINK_API_URL },
        ]) {
            let message = '';
            try {
                loadConfig(env);
            } catch (error) {
                message = String(error);
            }
            expect(message).not.toBe('');
            expect(message).not.toContain(secret.slice(10, 30));
        }
    });
});
