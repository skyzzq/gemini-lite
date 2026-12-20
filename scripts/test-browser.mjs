// node scripts/test-browser.mjs [path/to/chrome]
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const chrome = process.argv[2] || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium'
].find(existsSync);
if (!chrome) throw Error('Pass a Chrome/Edge executable as the first argument');
const prefix = join(realpathSync(tmpdir()), 'gemini-lite-test-');
const profile = mkdtempSync(prefix);
const requests=[];
let postedReport, notify;
const ready = new Promise(resolve=>{notify=resolve;});
const server = createServer((req, res) => {
  requests.push(req.url);
  if (req.method==='POST' && req.url==='/report') {
    let report='';
    req.on('data',data=>{report+=data});
    req.on('end',()=>{postedReport=report;res.writeHead(204).end();notify();});
    return;
  }
  if (!['/test-browser.html','/popup.html','/popup.js','/bridge.js','/export.js','/lite.js'].includes(req.url)) {
    res.writeHead(404).end();return;
  }
  const html = req.url.endsWith('.html');
  res.setHeader('Content-Type', (html?'text/html':'text/javascript')+'; charset=utf-8');
  const path = new URL((req.url==='/test-browser.html'?'.':'..')+req.url,import.meta.url);
  let body = readFileSync(path,'utf8');
  if (req.url==='/popup.html') {
    body = body.replace('<script src="popup.js">','<script>parent.initPopup(window)</script><script src="popup.js">');
  }
  res.end(body);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
try {
  const {stdout,stderr} = await promisify(execFile)(chrome, [
    '--headless=new', '--disable-background-networking', '--no-first-run', '--no-default-browser-check',
    '--user-data-dir=' + profile, '--virtual-time-budget=180000', '--dump-dom',
    'http://127.0.0.1:'+server.address().port+'/test-browser.html'
  ], { encoding:'utf8', timeout:60000, maxBuffer:16*1024*1024, windowsHide:true });
  // Some Edge launchers exit before the headless browser has returned its report.
  if (!stdout && !postedReport) {
    let timer;
    await Promise.race([ready, new Promise(resolve=>{timer=setTimeout(resolve,15000)})]);
    clearTimeout(timer);
    await new Promise(resolve=>setTimeout(resolve,500));
  }
  const report = postedReport || stdout.match(/<pre id="result">([^<]*)<\/pre>/)?.[1];
  if (!report) throw Error(stderr || stdout.slice(0,400) || 'Browser returned empty output '+requests.join(' '));
  console.log(report);
  if (!report.startsWith('PASS ')) process.exitCode=1;
} finally {
  server.close();
  if (realpathSync(profile) === profile && profile.startsWith(prefix)) {
    rmSync(profile,{recursive:true,maxRetries:5,retryDelay:250});
  }
}
