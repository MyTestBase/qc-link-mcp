import { Client } from '../../node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js';
import { StdioClientTransport } from '../../node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js';
import { readFileSync } from 'node:fs';
import { Session } from './lib.mjs';
const st = JSON.parse(readFileSync(process.env.WALK_STATE));
const results = []; const allTokens = new Set(); const outputs = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + String(detail).slice(0, 220) : ''}`); };

const connect = async (token) => {
  const stderr = [];
  const transport = new StdioClientTransport({ command: 'node', args: ['../../dist/index.js'], env: { PATH: process.env.PATH, QC_LINK_API_URL: 'http://localhost:3099/api/v1', QC_LINK_TOKEN: token }, stderr: 'pipe' });
  transport.stderr?.on('data', (d) => stderr.push(String(d)));
  const client = new Client({ name: 'walk151', version: '1.0.0' }); await client.connect(transport);
  return { client, stderr, close: () => client.close() };
};
const call = async (c, name, args) => { const r = await c.client.callTool({ name, arguments: args }); const text = r.content.map((x) => x.text ?? '').join('\n'); outputs.push({ name, text }); return { isError: !!r.isError, text }; };
const arg = { projectId: st.pid, cycleId: st.cid };
const tokenOf = (link) => link.split('#')[1];
const publicGet = (t) => fetch('http://localhost:3099/api/v1/public/cycle-report', { headers: { 'X-Report-Token': t } });

// A — read token
const ro = await connect(st.ro);
const roTools = (await ro.client.listTools()).tools.map((t) => t.name);
check('A1 read token is offered list_cycle_report_shares', roTools.includes('list_cycle_report_shares'));
check('A2 read token is NOT offered create_cycle_report_share', !roTools.includes('create_cycle_report_share'));
let r = await call(ro, 'list_cycle_report_shares', arg); let v = JSON.parse(r.text);
check('A3 list on a fresh cycle: sharingEnabled false, 0 links, note names Company Admin', !r.isError && v.sharingEnabled === false && v.count === 0 && /Company Admin/.test(v.note ?? ''), r.text.slice(0, 120));

// B — create while the company has not opted in
const admin = await connect(st.rw);
const rwTools = (await admin.client.listTools()).tools.map((t) => t.name);
check('B1 read-write token is offered create_cycle_report_share', rwTools.includes('create_cycle_report_share'));
r = await call(admin, 'create_cycle_report_share', arg);
check('B2 create with public reports OFF is refused in words (Company Admin must turn it on), nothing created', r.isError && /Company Admin/.test(r.text) && /No link was created/.test(r.text), r.text.split('\n').slice(2, 4).join(' '));

// C — a Company Admin turns it on (not something the MCP can do)
const sess = new Session(); await sess.login('walkadmin@example.com');
const on = await sess.call('PUT', `/companies/${st.co}/report-sharing`, { publicCycleReportsEnabled: true });
check('C1 Company Admin enables public reports through the web API', on.status === 200 && on.body?.data?.publicCycleReportsEnabled === true);

// D — default create
r = await call(admin, 'create_cycle_report_share', arg); let d = r.isError ? {} : JSON.parse(r.text);
check('D1 default create succeeds and gives a full link on the QC-Link web address', !r.isError && /^http:\/\/localhost:5173\/shared\/cycle-report#[A-Za-z0-9_-]{43}$/.test(d.link ?? ''), d.link ? d.link.replace(/#.*/, '#<token>') : r.text.slice(0, 200));
const t1 = d.link ? tokenOf(d.link) : ''; allTokens.add(t1);
const days = d.expiresAt ? Math.round((new Date(d.expiresAt) - Date.now()) / 864e5) : -1;
check('D2 default expiry is 30 days and everything extra is hidden', days === 30 && /hidden/.test(d.visibility ?? '') && Object.values(d.include ?? {}).every((x) => x === false), `days=${days} ${d.visibility}`);
check('D3 answer says anyone with the link can read it and it is shown once', /anyone who holds this link/i.test(d.reminder ?? '') && /cannot show the address again/i.test(d.reminder ?? ''));
const pub = await publicGet(t1); const pubBody = await pub.json().catch(() => ({}));
check('D4 the returned secret really opens the public report (X-Report-Token, no login)', pub.status === 200 && pubBody?.success === true, `status ${pub.status}`);

// E — expiry + visibility
r = await call(admin, 'create_cycle_report_share', { ...arg, expiresInDays: 7, include: { failureMessages: true, notes: true } }); d = r.isError ? {} : JSON.parse(r.text);
const t2 = d.link ? tokenOf(d.link) : ''; allTokens.add(t2);
const days2 = d.expiresAt ? Math.round((new Date(d.expiresAt) - Date.now()) / 864e5) : -1;
check('E1 7 days with failure messages and notes shown is recorded and echoed', !r.isError && days2 === 7 && d.include?.failureMessages === true && d.include?.notes === true && d.include?.people === false, `days=${days2} ${d.visibility}`);
const direct = await sess.call('GET', `/projects/${st.pid}/test-cycles/${st.cid}/report-shares`);
check('E2 QC-Link itself holds 2 active links for the cycle', direct.body?.data?.shares?.length === 2 && direct.body.data.shares.every((x) => x.status === 'active'));

// F — invalid expiry never reaches QC-Link
for (const bad of [0, 91, 1.5]) { r = await call(admin, 'create_cycle_report_share', { ...arg, expiresInDays: bad }); check(`F expiresInDays ${bad} is refused at the boundary`, r.isError, r.text.slice(0, 90)); }
const after = await sess.call('GET', `/projects/${st.pid}/test-cycles/${st.cid}/report-shares`);
check('F4 still 2 links after the three refused calls (nothing sent)', after.body?.data?.shares?.length === 2);

// G — list
r = await call(ro, 'list_cycle_report_shares', arg); v = JSON.parse(r.text);
check('G1 list (read token) shows 2 active links, sharing on', v.count === 2 && v.sharingEnabled === true && v.shares.every((x) => x.status === 'active'));
check('G2 the opened link has viewCount >= 1', v.shares.some((x) => x.viewCount >= 1), JSON.stringify(v.shares.map((x) => x.viewCount)));
check('G3 list carries no token, hash or snapshot and shows only the last four characters', ![...allTokens].some((t) => r.text.includes(t)) && !/tokenHash|snapshot/.test(r.text) && v.shares.every((x) => /^[A-Za-z0-9_-]{4}$/.test(x.tokenLast4)));

// H — Viewer
const viewer = await connect(st.viewer);
r = await call(viewer, 'create_cycle_report_share', arg); check('H1 Viewer create is refused by name (403), no link', r.isError && /Reason: refused/.test(r.text), r.text.split('\n').slice(2, 3).join(''));
r = await call(viewer, 'list_cycle_report_shares', arg); check('H2 Viewer list is refused by name (403)', r.isError && /Reason: refused/.test(r.text));
// I — unknown cycle
r = await call(admin, 'create_cycle_report_share', { projectId: st.pid, cycleId: '00000000-0000-4000-8000-000000000000' }); check('I1 unknown cycle is not_found', r.isError && /not_found/.test(r.text));

// J — limits: 10 creates/hour/user, 20 active per cycle
let made = 2; let last;
for (let i = 0; i < 8; i++) { last = await call(admin, 'create_cycle_report_share', arg); if (!last.isError) { allTokens.add(tokenOf(JSON.parse(last.text).link)); made++; } }
check('J1 admin reaches 10 creates', made === 10, `made ${made}`);
last = await call(admin, 'create_cycle_report_share', arg);
check('J2 the 11th create in the hour is refused as rate limited, not retried, nothing created', last.isError && /rate_limited/.test(last.text), last.text.split('\n').slice(2, 4).join(' '));
const tester = await connect(st.tester); let tmade = 0;
for (let i = 0; i < 10; i++) { last = await call(tester, 'create_cycle_report_share', arg); if (!last.isError) { allTokens.add(tokenOf(JSON.parse(last.text).link)); tmade++; } }
check('J3 a Tester can create too (10 links)', tmade === 10, `made ${tmade}`);
last = await call(tester, 'create_cycle_report_share', arg);
check('J4 with 20 active links the next create is refused (cap or hourly limit), nothing created', last.isError && /SHARE_LIMIT_REACHED|rate_limited/.test(last.text), last.text.split('\n').slice(2, 4).join(' ').slice(0, 200));
const final = await sess.call('GET', `/projects/${st.pid}/test-cycles/${st.cid}/report-shares`);
check('J5 QC-Link holds exactly 20 active links', final.body?.data?.shares?.length === 20, `has ${final.body?.data?.shares?.length}`);

// K — the secret appears only in create answers; never on the server's stderr
const leaked = outputs.filter((o) => o.name !== 'create_cycle_report_share').some((o) => [...allTokens].some((t) => t && o.text.includes(t)));
check('K1 no secret appears in any answer other than a create answer', !leaked);
const errText = [...ro.stderr, ...admin.stderr, ...viewer.stderr, ...tester.stderr].join('');
check('K2 no secret appears on the MCP server stderr', ![...allTokens, st.rw, st.ro].some((t) => t && errText.includes(t)));
for (const c of [ro, admin, viewer, tester]) await c.close();
console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`);
