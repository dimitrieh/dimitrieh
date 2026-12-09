// Opens every page listed in pay.dimitr.ie's signed payment-details.txt like a visitor, in
// Chrome, and checks that everything the page shows, copies or links to matches the list:
// where each link really goes when clicked, every IBAN, BIC, e-mail address and phone
// number shown or copied, and the bank details inside each QR code (read with zbarimg).
// Usage: node check.mjs payment-details.txt   (after minisign has verified that file)
// CHROME=/path/to/chromium uses that browser instead of the installed Google Chrome.
// TEST_SERVER=http://localhost:8080 serves pay.dimitr.ie from a local copy (to test this check).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const ORIGIN = 'https://pay.dimitr.ie';
const signedText = readFileSync(process.argv[2], 'utf8');

/** "Key: value" lines become fields; URL lines are grouped under the line above them. */
const fields = {};
const lists = {};
let heading = '';
for (const line of signedText.split('\n').map((l) => l.trim())) {
    const field = line.match(/^(Account holder|IBAN|BIC|Wero|Bizum): (\S.*)$/);
    if (field) fields[field[1]] = field[2];
    else if (/^(https|mailto):/.test(line)) lists[heading] = [...(lists[heading] ?? []), line];
    else if (line) heading = line;
}
const allowed = [
    ...(lists['Payment links'] ?? []),
    ...(lists['Other links on the pages'] ?? []),
].map((u) => new URL(u).href);
const pages = lists['Payment pages'] ?? [];
if (!fields.IBAN || !fields.BIC || !fields['Account holder'] || !allowed.length || !pages.length) {
    throw new Error('payment-details.txt is missing a section');
}

/** A link is fine if it is a signed link, or continues one after / ? & or #. */
const linkOk = (href) =>
    allowed.some(
        (a) =>
            href === a ||
            (href.startsWith(a) && (a.endsWith('/') || '/?&#'.includes(href[a.length]))),
    );

/** True when the checksum makes it a real IBAN (anything that can receive money passes it). */
const isIban = (s) => {
    const v = s.replace(/ /g, '');
    const digits = [...(v.slice(4) + v.slice(0, 4))].map((c) => parseInt(c, 36)).join('');
    return v.length >= 15 && BigInt(digits) % 97n === 1n;
};

const IBAN_RE = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?\b/g;
const MAIL_RE = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

/** Problems with one shown or copied value, judged by what it looks like. */
function valueProblems(value, where) {
    const v = value.trim();
    const out = [];
    for (const [iban] of v.matchAll(IBAN_RE)) {
        if (isIban(iban) && iban.replace(/ /g, '') !== fields.IBAN) {
            out.push(`${where}: IBAN "${iban}"`);
        }
    }
    for (const [mail] of v.matchAll(MAIL_RE)) {
        if (!signedText.includes(mail)) out.push(`${where}: e-mail address ${mail}`);
    }
    if (/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(v) && v !== fields.BIC) {
        out.push(`${where}: BIC "${v}"`);
    }
    const digits = v.replace(/[\s+()-]/g, '');
    if (/^\d{6,}$/.test(digits) && !Object.values(fields).includes(digits)) {
        out.push(`${where}: number "${v}"`);
    }
    return out;
}

const browser = await chromium.launch(
    process.env.CHROME
        ? { executablePath: process.env.CHROME, args: ['--no-sandbox'] }
        : { channel: 'chrome' },
);
const shots = mkdtempSync(join(tmpdir(), 'pay-check-'));
const problems = [];

for (const page of pages) {
    for (const url of [page, `${page}25.00`]) {
        const ctx = await browser.newContext({ deviceScaleFactor: 2 });
        await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: ORIGIN });
        const tab = await ctx.newPage();
        // Requests that leave the site are stopped and remembered: that is where a click goes.
        const left = [];
        const popups = [];
        ctx.on('page', (p) => popups.push(p));
        await tab.route('**/*', async (route) => {
            const req = route.request();
            if (new URL(req.url()).origin === ORIGIN) {
                if (!process.env.TEST_SERVER) return route.continue();
                const local = req.url().replace(ORIGIN, process.env.TEST_SERVER);
                return route.fulfill({ response: await tab.request.fetch(local) });
            }
            left.push(req.url());
            return route.abort();
        });
        const bad = (what) => problems.push(`${url}: ${what}`);
        const counts = { links: 0, copied: 0, qr: 0, iban: 0 };

        const res = await tab.goto(url);
        if (!res?.ok()) {
            bad(`page did not load (${res?.status()})`);
            await ctx.close();
            continue;
        }
        // the HTML as sent, <noscript> included (integrity hashes are random letters, not data)
        const raw = (await res.text()).replace(/integrity="[^"]*"/g, '');
        await tab.waitForSelector('body.is-ready');
        const peek = await tab.$('.methods-peek');
        if (peek) await peek.click();

        // Every link: its address, and where a click really leads.
        const links = await tab.$$eval('a[href]', (as) => as.map((a) => a.href));
        for (let i = 0; i < links.length; i++) {
            const href = links[i];
            if (href.startsWith(`${ORIGIN}/`)) continue;
            counts.links++;
            if (!linkOk(href)) bad(`link to ${href}`);
            if (!href.startsWith('https:')) continue;
            await tab.goto(url);
            await tab.waitForSelector('body.is-ready');
            if (await tab.$('.methods-peek')) await tab.click('.methods-peek');
            // hidden links (the domain note before there is an amount) cannot be clicked
            const link = tab.locator('a[href]').nth(i);
            if (!(await link.isVisible())) continue;
            left.length = 0;
            popups.length = 0;
            await link.click({ noWaitAfter: true });
            const deadline = Date.now() + 3000;
            while (!left.length && !popups.length && Date.now() < deadline) {
                await tab.waitForTimeout(100);
            }
            const went = [...left, ...popups.map((p) => p.url())];
            if (!went.length) bad(`clicking the link to ${href} went nowhere`);
            for (const to of went) if (!linkOk(to)) bad(`clicking the link to ${href} went to ${to}`);
        }
        await tab.goto(url);
        await tab.waitForSelector('body.is-ready');
        if (await tab.$('.methods-peek')) await tab.click('.methods-peek');

        // Open every panel; check what each row shows and what its copy button copies.
        // Rows are found again each time: the page redraws an open panel when focus moves.
        const panelCount = await tab.locator('details').count();
        for (let p = 0; p < panelCount; p++) {
            const panel = tab.locator('details').nth(p);
            await panel.locator('summary').click();
            await panel.locator('.method-body > *').first().waitFor({ timeout: 3000 });
            const rowCount = await panel.locator('.row').count();
            for (let r = 0; r < rowCount; r++) {
                const row = panel.locator('.row').nth(r);
                const label = (await row.locator('dt').textContent()).trim();
                const shown = await row.locator('.row-value').textContent();
                problems.push(...valueProblems(shown, `${url}: ${label} shown`));
                if (!(await row.locator('button').count())) continue;
                await tab.evaluate(() => navigator.clipboard.writeText('\u0000'));
                await row.locator('button').click();
                await tab.waitForTimeout(150);
                const copied = await tab.evaluate(() => navigator.clipboard.readText());
                if (copied === '\u0000') bad(`${label}: copy button copied nothing`);
                problems.push(...valueProblems(copied, `${url}: ${label} copied`));
                counts.copied++;
            }
            // QR codes: the bank details inside must be the signed ones.
            const qrCount = await panel.locator('.qr svg').count();
            // the "copied" message covers the code for a few seconds, as it would for a visitor
            if (qrCount) {
                await tab.waitForFunction(() =>
                    [...document.querySelectorAll('.is-visible, [role="status"]')].every(
                        (e) => !e.classList.contains('is-visible') && getComputedStyle(e).opacity === '0',
                    ),
                );
            }
            for (let q = 0; q < qrCount; q++) {
                const png = join(shots, `qr-${counts.qr}-${Date.now()}.png`);
                await panel.locator('.qr svg').nth(q).screenshot({ path: png });
                let text = '';
                try {
                    text = execFileSync('zbarimg', ['--raw', '-q', png], { encoding: 'utf8' });
                } catch {
                    bad('a QR code could not be read');
                    continue;
                }
                const [bcd, , , , bic, name, iban] = text.split('\n');
                if (bcd !== 'BCD') bad(`QR code is not a SEPA payment: "${text.slice(0, 40)}"`);
                if (bic !== fields.BIC) bad(`QR code BIC "${bic}"`);
                if (name !== fields['Account holder']) bad(`QR code name "${name}"`);
                if (iban !== fields.IBAN) bad(`QR code IBAN "${iban}"`);
                counts.qr++;
            }
        }

        // Everything on the page and in the HTML as sent: no other IBAN or e-mail address.
        const text = `${await tab.evaluate(() => document.body.innerText)}\n${raw}`;
        problems.push(...valueProblems(text, `${url}: page text`));
        counts.iban = [...text.matchAll(IBAN_RE)].filter(([m]) => isIban(m)).length;

        // Something to check must have been found, so a redesign cannot make this pass silently.
        if (!counts.qr) bad('no QR code found');
        if (!counts.iban) bad('no IBAN found');
        if (!counts.links) bad('no payment links found');
        console.log(
            `${url}: ${counts.links} links, ${counts.copied} copy buttons, ${counts.qr} QR code(s), IBAN ${counts.iban}×`,
        );
        await ctx.close();
    }
}
await browser.close();

if (problems.length) {
    for (const p of [...new Set(problems)]) console.error(`✗ ${p}`);
    process.exit(1);
}
console.log(`✓ ${pages.length} pages show only the signed payment details`);
