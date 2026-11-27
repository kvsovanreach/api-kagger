import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BuiltRequest } from '../src/lib/request';
import { LANGS, renderSnippet, type Lang } from '../src/lib/snippets';

/**
 * The generated code samples are run for real against a local server, in every
 * language whose toolchain is installed, and the request that arrives is
 * compared with the one that was asked for. Languages without a toolchain on
 * this machine are skipped (and reported as such), not assumed to work.
 */

interface Received {
  method: string;
  url: string;
  headers: IncomingMessage['headers'];
  body: Buffer;
}

let server: Server;
let origin = '';
const received: Received[] = [];
const useDocker = process.env.KAGGER_DOCKER === '1';
// Containers can only see folders the runtime shares with them. The system temp folder often
// is not one of those, so in Docker mode the samples are written inside the project instead.
const dir = realpathSync(mkdtempSync(join(useDocker ? fileURLToPath(new URL('..', import.meta.url)) : tmpdir(), '.kagger-snippets-')));
const FILE_BYTES = Buffer.from([0, 1, 2, 250, 251, 252, 10, 13, 65, 66]);

beforeAll(async () => {
  writeFileSync(join(dir, 'upload.bin'), FILE_BYTES);
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      received.push({ method: req.method!, url: req.url!, headers: req.headers, body: Buffer.concat(chunks) });
      res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}');
    });
  });
  // Containers reach the server through the host's network, so listen on every interface then.
  await new Promise<void>((resolve) => server.listen(0, useDocker ? '0.0.0.0' : '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

const TRICKY = `Ada "Q" O'Neil \\ $HOME #{x} é`;
const file = () => new File([FILE_BYTES], 'upload.bin');

const cases: Record<string, { usesFile: boolean; build: () => BuiltRequest; verify: (r: Received) => void }> = {
  'JSON body with headers and a query string': {
    usesFile: false,
    build: () => ({
      method: 'POST',
      url: `${origin}/things?limit=5&q=a%20b`,
      headers: { Authorization: 'Bearer abc.def', 'X-Trace': TRICKY.replace('é', 'e'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: TRICKY, count: 2, nested: { ok: true, list: [1, 'two'] } }, null, 2),
    }),
    verify: (r) => {
      expect(r.method).toBe('POST');
      expect(r.url).toBe('/things?limit=5&q=a%20b');
      expect(r.headers.authorization).toBe('Bearer abc.def');
      expect(r.headers['x-trace']).toBe(TRICKY.replace('é', 'e'));
      expect(r.headers['content-type']).toMatch(/^application\/json/);
      expect(JSON.parse(r.body.toString('utf8'))).toEqual({ name: TRICKY, count: 2, nested: { ok: true, list: [1, 'two'] } });
    },
  },
  'GET with a header and no body': {
    usesFile: false,
    build: () => ({ method: 'GET', url: `${origin}/things/42`, headers: { 'X-API-Key': 'k-123' } }),
    verify: (r) => {
      expect(r.method).toBe('GET');
      expect(r.url).toBe('/things/42');
      expect(r.headers['x-api-key']).toBe('k-123');
      expect(r.body.length).toBe(0);
    },
  },
  'DELETE without a body': {
    usesFile: false,
    build: () => ({ method: 'DELETE', url: `${origin}/things/42`, headers: {} }),
    verify: (r) => {
      expect(r.method).toBe('DELETE');
      expect(r.body.length).toBe(0);
    },
  },
  'URL-encoded form': {
    usesFile: false,
    build: () => ({
      method: 'POST',
      url: `${origin}/login`,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      form: 'urlencoded',
      formFields: [['username', 'ada'], ['note', `x&y=z ${TRICKY}`]],
    }),
    verify: (r) => {
      expect(r.headers['content-type']).toMatch(/^application\/x-www-form-urlencoded/);
      expect([...new URLSearchParams(r.body.toString('utf8'))]).toEqual([['username', 'ada'], ['note', `x&y=z ${TRICKY}`]]);
    },
  },
  'multipart form with a file': {
    usesFile: true,
    build: () => ({
      method: 'POST',
      url: `${origin}/photos`,
      headers: { Authorization: 'Bearer abc', 'Content-Type': 'multipart/form-data' },
      form: 'multipart',
      formFields: [['caption', 'Sunrise over the ridge'], ['photo', file()]],
    }),
    verify: (r) => {
      expect(r.headers.authorization).toBe('Bearer abc');
      expect(r.headers['content-type']).toMatch(/^multipart\/form-data; ?boundary=/);
      const text = r.body.toString('latin1');
      expect(text).toMatch(/name="caption"\r\n(?:[^\r]+\r\n)*\r\nSunrise over the ridge\r\n/);
      expect(text).toMatch(/name="photo"; filename="upload\.bin"/);
      expect(r.body.includes(FILE_BYTES)).toBe(true);
    },
  },
  'binary file body': {
    usesFile: true,
    build: () => ({ method: 'PUT', url: `${origin}/blob`, headers: { 'Content-Type': 'application/octet-stream' }, file: file() }),
    verify: (r) => {
      expect(r.method).toBe('PUT');
      expect(r.headers['content-type']).toMatch(/^application\/octet-stream/);
      expect(r.body.equals(FILE_BYTES)).toBe(true);
    },
  },
};

const has = (command: string, args: string[]) => {
  try {
    execFileSync(command, args, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};
const run = (command: string, args: string[]) =>
  new Promise<void>((resolve, reject) =>
    execFile(command, args, { cwd: dir, timeout: 170_000 }, (err, _stdout, stderr) =>
      err ? reject(new Error(`${command} failed: ${stderr || err.message}`)) : resolve(),
    ),
  );

/**
 * Runs a sample inside a container, for languages with no toolchain on this
 * machine. Enabled with KAGGER_DOCKER=1. The sample's URL is pointed at the
 * host, where the test server is listening.
 */
function inDocker(image: string, command: string[]) {
  return run('docker', ['run', '--rm', '--add-host', 'host.docker.internal:host-gateway', '-v', `${dir}:/work`, '-w', '/work', image, ...command]);
}
const viaHost = (code: string) => code.split('127.0.0.1').join('host.docker.internal');

const python = process.env.KAGGER_PYTHON ?? 'python3';
const javaBin = process.env.JAVA_HOME ? `${process.env.JAVA_HOME}/bin/` : '';

/** How to execute a sample, per language, when its toolchain exists here. */
const runners: Partial<Record<Lang, { available: boolean; files: boolean; exec: (code: string) => Promise<void> }>> = {
  curl: {
    available: has('curl', ['--version']),
    files: true,
    exec: (code) => run('sh', ['-c', `${code} --silent --show-error --fail-with-body -o /dev/null`]),
  },
  js: {
    available: true,
    files: false, // the sample reads files from an <input>, which Node does not have
    exec: async (code) => {
      writeFileSync(join(dir, 'sample.mjs'), code);
      await run(process.execPath, ['sample.mjs']);
    },
  },
  python: {
    available: has(python, ['-c', 'import requests']),
    files: true,
    exec: async (code) => {
      writeFileSync(join(dir, 'sample.py'), code);
      await run(python, ['sample.py']);
    },
  },
  ruby: {
    available: has('ruby', ['-e', 'require "net/http"']),
    files: true,
    exec: async (code) => {
      writeFileSync(join(dir, 'sample.rb'), code);
      await run('ruby', ['sample.rb']);
    },
  },
  go: {
    available: has('go', ['version']),
    files: true,
    exec: async (code) => {
      writeFileSync(join(dir, 'main.go'), code);
      await run('go', ['run', 'main.go']);
    },
  },
  java: {
    available: has(`${javaBin}java`, ['-version']),
    files: true,
    exec: async (code) => {
      writeFileSync(join(dir, 'Main.java'), code);
      await run(`${javaBin}java`, ['Main.java']); // single-file source launch
    },
  },
  php: {
    available: has('php', ['-r', 'exit(function_exists("curl_init") ? 0 : 1);']) || useDocker,
    files: true,
    exec: async (code) => {
      const native = has('php', ['--version']);
      writeFileSync(join(dir, 'sample.php'), native ? code : viaHost(code));
      await (native ? run('php', ['sample.php']) : inDocker('php:8.3-cli', ['php', 'sample.php']));
    },
  },
  csharp: {
    // A real console project rather than a script host, so the sample is compiled as written.
    available: has('dotnet', ['--version']) || useDocker,
    files: true,
    exec: async (code) => {
      const project = join(dir, 'csharp');
      mkdirSync(project, { recursive: true });
      writeFileSync(
        join(project, 'sample.csproj'),
        '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net8.0</TargetFramework><ImplicitUsings>disable</ImplicitUsings><Nullable>disable</Nullable></PropertyGroup></Project>',
      );
      const native = has('dotnet', ['--version']);
      writeFileSync(join(project, 'Program.cs'), native ? code : viaHost(code));
      // Run from the folder holding upload.bin, as the samples refer to it by name.
      await (native ? run('dotnet', ['run', '--project', 'csharp']) : inDocker('mcr.microsoft.com/dotnet/sdk:8.0', ['dotnet', 'run', '--project', 'csharp']));
    },
  },
};

describe('code samples generate for every language', () => {
  for (const { id } of LANGS) {
    it(id, () => {
      for (const c of Object.values(cases)) {
        const code = renderSnippet(id, c.build());
        expect(code).toContain('/'); // mentions the URL
        expect(code).not.toContain('[object');
        expect(code).not.toContain('undefined');
      }
    });
  }

  it('shows placeholders when no file has been chosen yet', () => {
    const req: BuiltRequest = { method: 'POST', url: 'https://x.example/p', headers: {}, form: 'multipart', formFields: [['photo', { placeholder: 'file' }]] };
    expect(renderSnippet('curl', req)).toContain("-F 'photo=@file'");
    expect(renderSnippet('python', req)).toContain('open("file", "rb")');
    expect(renderSnippet('php', req)).toContain("new CURLFile('file')");
  });
});

for (const { id, label } of LANGS) {
  const runner = runners[id]!;
  describe.skipIf(!runner.available)(`${label} samples send the right request`, () => {
    for (const [name, c] of Object.entries(cases)) {
      it.skipIf(c.usesFile && !runner.files)(name, async () => {
        received.length = 0;
        await runner.exec(renderSnippet(id, c.build()));
        expect(received).toHaveLength(1);
        c.verify(received[0]);
      }, 180_000);
    }
  });
}
