import { existsSync, readFileSync } from 'node:fs';
const origin = 'https://automation.houdaifa.dev';
for (const [path, expected] of [['/api/health', 200], ['/api/me', 401], ['/api/environment', 200], ['/auth/dev', 404]]) {
  const response = await fetch(origin + path, { redirect: 'manual', signal: AbortSignal.timeout(20000) });
  if (response.status !== expected) throw new Error(`${path}: expected ${expected}, received ${response.status}`);
  if (path === '/api/health' && (await response.json()).ok !== true) throw new Error('Health response was not confirmed.');
  if (path === '/api/environment' && (await response.json()).local !== false) throw new Error('Production must never enable local sign-in.');
  console.log(`${path}: ${response.status}`);
}

// A missing file is answered with the page itself, so check that the real files arrive.
const builtFiles = (html) => [...html.matchAll(/(?:src|href)="(\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]);
const expectedFiles = existsSync('dist/index.html') ? builtFiles(readFileSync('dist/index.html', 'utf8')).join() : null;
async function filesProblem() {
  const page = await fetch(origin + '/', { signal: AbortSignal.timeout(20000) });
  const files = builtFiles(await page.text());
  if (!files.some((f) => f.endsWith('.js'))) return 'The page has no script.';
  if (expectedFiles !== null && files.join() !== expectedFiles) return 'The previous version is still served.';
  for (const file of files) {
    const response = await fetch(origin + file, { signal: AbortSignal.timeout(20000) });
    const type = response.headers.get('content-type') || '';
    await response.body?.cancel();
    if (!response.ok || !type.includes(file.endsWith('.js') ? 'javascript' : 'css')) return `${file}: received ${response.status} ${type}`;
    if (/immutable/.test(response.headers.get('cache-control') || '')) return `${file}: a wrong copy could be kept for a year.`;
  }
  return null;
}
let good = 0, problem;
for (let attempt = 0; attempt < 30 && good < 3; attempt++) {
  if (attempt) await new Promise((resolve) => setTimeout(resolve, 3000));
  problem = await filesProblem().catch((error) => error.message);
  good = problem ? 0 : good + 1;
}
if (good < 3) throw new Error(`Website files: ${problem}`);
console.log('Website files: correct');
