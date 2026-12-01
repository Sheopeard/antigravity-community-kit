import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const proxyMod = require('../injector/custom-proxy-main.js');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-proxy-unit-'));
try {
    // 1. URL validation & normalization + credential masking
    {
        const ok1 = proxyMod.validateAndNormalizeProxyUrl('http://127.0.0.1:7892');
        assert.equal(ok1.isValid, true);
        assert.equal(ok1.sanitizedUrl, 'http://127.0.0.1:7892');
        assert.equal(ok1.maskedUrl, 'http://127.0.0.1:7892');
        assert.equal(ok1.hasCredentials, false);

        const okBare = proxyMod.validateAndNormalizeProxyUrl('127.0.0.1:17890');
        assert.equal(okBare.isValid, true);
        assert.equal(okBare.sanitizedUrl, 'http://127.0.0.1:17890');

        const okCreds = proxyMod.validateAndNormalizeProxyUrl('http://alice:s3cr3t@127.0.0.1:7892');
        assert.equal(okCreds.isValid, true);
        assert.equal(okCreds.sanitizedUrl, 'http://127.0.0.1:7892');
        assert.equal(okCreds.maskedUrl, 'http://***@127.0.0.1:7892');
        assert.equal(okCreds.effectiveUrl, 'http://alice:s3cr3t@127.0.0.1:7892');
        assert.equal(okCreds.username, 'alice');
        assert.equal(okCreds.password, 's3cr3t');

        assert.equal(proxyMod.validateAndNormalizeProxyUrl('http://127.0.0.1').isValid, false);
        assert.equal(proxyMod.validateAndNormalizeProxyUrl('ftp://127.0.0.1:7892').isValid, false);
        assert.equal(proxyMod.validateAndNormalizeProxyUrl('http://127.0.0.1:7892/path').isValid, false);
        assert.equal(proxyMod.validateAndNormalizeProxyUrl('http://127.0.0.1:99999').isValid, false);
        assert.equal(proxyMod.validateAndNormalizeProxyUrl('http://127.0.0.1:7892 bad').isValid, false);
    }

    // 2. Log scrubbing
    {
        const scrubbed = proxyMod.maskSensitiveText(
            'Error via http://bob:hunter2@127.0.0.1:7892 Authorization: Bearer eyJhbGciOiJIUzI1NiJ9?token=xyz123'
        );
        assert.ok(!scrubbed.includes('bob'));
        assert.ok(!scrubbed.includes('hunter2'));
        assert.ok(!scrubbed.includes('eyJhbGciOiJIUzI1NiJ9'));
        assert.ok(!scrubbed.includes('xyz123'));
        assert.ok(scrubbed.includes('http://***@127.0.0.1:7892'));
    }

    // 3. configureDefaultSessionProxy + credentials never logged + bypass rules include loopback
    {
        const cfgPath = path.join(tmpDir, 'proxy-creds.json');
        fs.writeFileSync(cfgPath, '\uFEFF' + JSON.stringify({
            schemaVersion: 1,
            enabled: true,
            proxyUrl: 'http://alice:topsecret@127.0.0.1:7892',
            noProxy: ['localhost', '127.0.0.1', '::1', '.internal.local'],
            mergeProcessNoProxy: false,
        }), 'utf8');

        const logs = [];
        const logger = {
            info: (m) => logs.push(m),
            warn: (m) => logs.push(m),
            error: (m) => logs.push(m),
        };
        let capturedSetProxy = null;
        const mockDefaultSession = {
            async setProxy(cfg) { capturedSetProxy = cfg; },
            async resolveProxy(u) {
                if (u.includes('oauth2.googleapis.com')) return 'PROXY 127.0.0.1:7892';
                return 'DIRECT';
            },
        };
        const mockWebviewSession = {
            setProxyCalled: false,
            async setProxy() { this.setProxyCalled = true; },
        };

        const res = await proxyMod.configureDefaultSessionProxy(mockDefaultSession, {
            configPath: cfgPath,
            logger,
        });
        assert.equal(res.applied, true);
        assert.equal(capturedSetProxy.mode, 'fixed_servers');
        assert.equal(capturedSetProxy.proxyRules, 'http://127.0.0.1:7892');
        assert.ok(capturedSetProxy.proxyBypassRules.includes('localhost'));
        assert.ok(capturedSetProxy.proxyBypassRules.includes('127.0.0.1'));
        assert.ok(capturedSetProxy.proxyBypassRules.includes('::1'));
        assert.ok(capturedSetProxy.proxyBypassRules.includes('[::1]'));
        assert.ok(capturedSetProxy.proxyBypassRules.includes('*.internal.local'));
        assert.equal(mockWebviewSession.setProxyCalled, false);
        const allLogs = logs.join('\n');
        assert.ok(!allLogs.includes('alice'));
        assert.ok(!allLogs.includes('topsecret'));
        assert.ok(allLogs.includes('http://***@127.0.0.1:7892'));
    }

    // 4. applyLanguageServerProxyEnv strips case variants & overrides loginShellEnv
    {
        const cfgPath = path.join(tmpDir, 'proxy-plain.json');
        fs.writeFileSync(cfgPath, JSON.stringify({
            schemaVersion: 1,
            enabled: true,
            proxyUrl: 'http://127.0.0.1:17890',
            noProxy: ['localhost', '127.0.0.1', '::1'],
            mergeProcessNoProxy: true,
        }), 'utf8');

        const logs = [];
        const logger = {
            info: (m) => logs.push(m),
            warn: (m) => logs.push(m),
            error: (m) => logs.push(m),
        };
        const env = {
            PATH: 'C:\\Windows\\System32',
            http_proxy: 'http://10.0.0.99:9999',
            Https_Proxy: 'http://10.0.0.99:9999',
            no_proxy: 'example.internal,googleapis.com',
            ANTIGRAVITY_SERVER_CSRF_TOKEN: 'super-secret-csrf',
        };
        const res = proxyMod.applyLanguageServerProxyEnv(env, { configPath: cfgPath, logger });
        assert.equal(res.applied, true);
        assert.equal(env.HTTP_PROXY, 'http://127.0.0.1:17890');
        assert.equal(env.HTTPS_PROXY, 'http://127.0.0.1:17890');
        assert.equal(env.http_proxy, undefined);
        assert.equal(env.Https_Proxy, undefined);
        assert.equal(env.no_proxy, undefined);
        assert.ok(env.NO_PROXY.startsWith('localhost,127.0.0.1,::1'));
        assert.ok(env.NO_PROXY.includes('example.internal'));
        assert.deepEqual(res.bypassingOAuth, ['googleapis.com']);
        assert.ok(logs.some((l) => l.includes('WARN') && l.includes('googleapis.com')));
        assert.ok(!logs.join('\n').includes('super-secret-csrf'));
    }

    // 5. Disabled / missing config fails safe
    {
        const disabledPath = path.join(tmpDir, 'disabled.json');
        fs.writeFileSync(disabledPath, JSON.stringify({ enabled: false, proxyUrl: 'http://127.0.0.1:7892' }), 'utf8');
        const env = { PATH: 'C:\\Windows' };
        const r1 = proxyMod.applyLanguageServerProxyEnv(env, {
            configPath: disabledPath,
            logger: { info() {}, warn() {}, error() {} },
        });
        assert.equal(r1.applied, false);
        assert.equal(r1.reason, 'disabled');
        assert.equal(env.HTTP_PROXY, undefined);

        const r2 = proxyMod.applyLanguageServerProxyEnv(env, {
            configPath: path.join(tmpDir, 'nonexistent.json'),
            logger: { info() {}, warn() {}, error() {} },
        });
        assert.equal(r2.applied, false);
        assert.equal(r2.reason, 'config_missing');
    }

    console.log('[PASS] custom-proxy-main.js unit tests (5/5 groups passed)');
} finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
}
