// Made-up sample data for the demo (scripts/lab-demo.sh). Invented firms, an invented person, example addresses.
//   node scripts/demo-data.mjs OUT_DIR
// Writes OUT_DIR/jobs.jsonl (dates counted back from today, so the list never goes stale) and OUT_DIR/packs/ with one
// ready application. Nothing here is real, and nothing is fetched.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const out = process.argv[2];
if (!out) { console.error('usage: node scripts/demo-data.mjs OUT_DIR'); process.exit(2); }
const day = (ago) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
const id = (n) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`;
const need = (must, nice = []) => `<h3>What you need</h3><ul>${must.map((x) => `<li>${x}</li>`).join('')}</ul>${nice.length ? `<h3>Nice to have</h3><ul>${nice.map((x) => `<li>${x}</li>`).join('')}</ul>` : ''}`;

// [org, firm, title, location, remote, days ago, intro, must, nice]
const JOBS = [
  ['marigold', 'Marigold Systems', 'Senior Platform Engineer', 'Stockholm, Sweden', false, 2, 'Our tools are used by 40,000 customers. We care about craft and attention to detail.', ['5+ years building services with TypeScript', 'Node.js in production', 'SQLite or PostgreSQL'], ['Rust']],
  ['tailspin', 'Tailspin', 'Frontend Engineer', 'Gothenburg, Sweden', false, 5, 'A small team with a high quality bar.', ['Experience with Vue', 'TypeScript'], ['Accessibility']],
  ['cobaltharbor', 'Cobalt Harbor', 'Full-stack Engineer', 'Remote, Europe', true, 3, 'We build planning tools that customers use every day.', ['TypeScript and Node.js', 'Experience with React'], ['Rust']],
  ['brightline', 'Brightline Robotics', 'Senior Full-stack Engineer, Fleet', 'Berlin, Germany', false, 9, 'Software for warehouse robot fleets. Reliability matters here.', ['Node.js services', 'Experience with Vue or React', 'PostgreSQL in production'], []],
  ['northwind', 'Northwind Labs', 'Product Engineer', 'Malmö, Sweden', false, 12, 'We ship weekly to real users.', ['3+ years with TypeScript', 'Experience with React'], ['SQLite']],
  ['quillmark', 'Quillmark', 'Staff Backend Engineer', 'Lisbon, Portugal', false, 6, 'Document tooling with a strong testing culture.', ['Rust in production', 'SQLite or PostgreSQL'], ['Kafka']],
  ['alderfinch', 'Alder & Finch', 'Senior Software Engineer, Agents', 'Amsterdam, Netherlands', true, 1, 'We build agentic tools for small firms.', ['Experience building LLM agents', 'TypeScript and Node.js'], ['MCP']],
  ['orbitkit', 'Orbitkit', 'Frontend Engineer', 'Remote (EMEA timezones)', true, 15, 'Mission planning screens for satellite operators.', ['Experience with React', 'TypeScript'], ['WebGL']],
  ['marigold', 'Marigold Systems', 'Developer Productivity Engineer', 'Stockholm, Sweden', false, 20, 'Internal tools for a team of sixty engineers.', ['Node.js', 'Experience with CI systems'], ['Rust']],
  ['ledgerly', 'Ledgerly', 'Senior Backend Engineer', 'New York, NY', false, 4, 'Visa sponsorship is available. Used by thousands of customers.', ['5+ years with Java', 'Kafka and distributed systems'], []],
  ['rovr', 'Rovr Robotics', 'Software Engineer, Fleet UI', 'San Francisco, CA', false, 7, 'Humanoid robot fleet software.', ['3+ years with React', 'Experience with WebGL'], ['ROS']],
  ['tailspin', 'Tailspin', 'Senior Product Engineer', 'Remote, US only', true, 10, 'A product used by millions of people.', ['TypeScript', 'Experience with Vue'], []],
  ['cobaltharbor', 'Cobalt Harbor', 'Infrastructure Engineer', 'Austin, Texas', false, 18, 'Visa sponsorship is available.', ['Kubernetes', 'Go'], []],
  ['northwind', 'Northwind Labs', 'Full-stack Engineer', 'Anywhere', true, 8, 'A remote team with a craft culture.', ['TypeScript and Node.js', 'SQLite'], ['Vue']],
];

mkdirSync(join(out, 'packs'), { recursive: true });
const rows = JOBS.map(([org, firm, title, location, remote, ago, intro, must, nice], i) => ({
  url: `https://jobs.ashbyhq.com/${org}/${id(i + 1)}`, source: 'sample', company: firm, title, location, remote, status: 'open',
  posted_at: day(ago), description: `<p>${intro}</p>${need(must, nice)}`,
}));
writeFileSync(join(out, 'jobs.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');

// One application with answers ready, for the first job in the list.
const dir = join(out, 'packs', `${day(1)}-marigold-systems-senior-platform-engineer`);
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'PACK.md'), `# Marigold Systems: Senior Platform Engineer: v1, sample

**Status:** Ready. Not submitted.
**Link:** ${rows[0].url}
**CV:** \`cv-sample.pdf\`

## Note to hiring team (paste-ready)
Hello Marigold Systems,

I built statechart-lab, a TypeScript and Node.js service, and tiny-sqlite-log, an append-only log on SQLite.
I would like to bring that care for small, well-tested services to your platform team.

Sam Example

## Form fields (* = required)
- Full name*: Sam Example
- Email*: sam@example.test
- Phone*: **[HE FILLS IN]**
- Location*: Stockholm, Sweden
- Link to your work: https://example.test/sam
- Do you need a work permit in Sweden?*: No
`);
// A one-page PDF that says it is a sample (plain text PDF, written here so no binary sits in git).
const stream = 'BT /F1 18 Tf 72 720 Td (Sample CV. Sam Example is an invented person.) Tj ET';
const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
  `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
let pdf = '%PDF-1.4\n'; const at = [];
objs.forEach((o, i) => { at.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
const xref = pdf.length;
pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((a) => `${String(a).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
writeFileSync(join(dir, 'cv-sample.pdf'), pdf);
console.log(`${rows.length} sample jobs and 1 sample application written to ${out}`);
