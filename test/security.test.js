/**
 * @file security.test.js
 * @description Who can see and change what, tested against the real API and a
 * throwaway in-memory database.
 *
 *     node --test test/security.test.js
 * @authors Ayaan Rustagi, Sree Kondapalli, Tushaar Singh
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const ADMIN_CODE = 'test-admin-code';
process.env.JWT_SECRET = 'test-secret';
process.env.ADMIN_SECRET = ADMIN_CODE;
process.env.SENSOR_KEY = 'test-sensor-key';
delete process.env.GROQ_API_KEY;
delete process.env.MONGO_URI;

const mailer = require('../backend/utils/mailer');
const sent = [];
let mailWorks = true;
mailer.isReady = async () => mailWorks;
mailer.send = async mail => { sent.push(mail); return mailWorks; };

const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const Item = require('../backend/models/Item');
const Claim = require('../backend/models/Claim');
const User = require('../backend/models/User');
const Message = require('../backend/models/Message');
const AuditLog = require('../backend/models/AuditLog');

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const PASSWORD = 'correct horse battery';
let server, base, mongo;

/** A tiny browser: remembers its cookie between calls. */
function client() {
    let cookie = '';
    return async (method, path, body, headers = {}) => {
        const res = await fetch(base + path, {
            method,
            headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), cookie, ...headers },
            body: body ? JSON.stringify(body) : undefined
        });
        const set = res.headers.get('set-cookie');
        if (set) cookie = set.split(';')[0];
        const text = await res.text();
        return { status: res.status, body: text ? JSON.parse(text) : null, text, setCookie: set };
    };
}

const lastCode = () => sent.at(-1).text.match(/\b\d{6}\b/)[0];

async function signUp(email, extra = {}) {
    const call = client();
    await call('POST', '/api/auth/code', { email, purpose: 'signup' });
    const res = await call('POST', '/api/auth/register',
        { email, full_name: 'Test User', password: PASSWORD, code: lastCode(), ...extra });
    return { call, res };
}

const report = (id, extra = {}) => ({
    id, title: 'Blue bottle', location: 'Gym', category: 'Bottle', date_found: '2026-12-01',
    contact_name: 'Robin Reporter', contact_email: 'robin@example.com', image: PNG, ...extra
});

let admin, student, other, guest;

before(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGO_URI = mongo.getUri();
    const app = require('../backend/app');
    await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;

    guest = client();
    admin = (await signUp('staff@example.com', { role: 'admin', admin_code: ADMIN_CODE })).call;
    student = (await signUp('sam@example.com')).call;
    other = (await signUp('olive@example.com')).call;

    await Item.create([
        { _id: 'item_ok', title: 'Calculator', location: 'Library', status: 'approved', contact_name: 'Robin Reporter', contact_email: 'robin@example.com', created_by: 'robin@example.com', _requester: { id: 'user_x', email: 'robin@example.com' }, address: '1 Raider Way', lat: 30.5, lng: -97.8, image: PNG },
        { _id: 'item_pending', title: 'Phone', location: 'Gym', status: 'pending', contact_email: 'sam@example.com', created_by: 'sam@example.com' },
        { _id: 'item_bad', title: '<img src=x onerror=alert(1)>', location: "x');alert(1)//", status: 'approved', image: 'https://evil.example/x.png' }
    ]);
});

after(async () => {
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
    await mongo.stop();
});

test('public list has approved items only and no personal data', async () => {
    const { status, body, text } = await guest('GET', '/api/items');
    assert.equal(status, 200);
    assert.deepEqual(body.map(i => i.id).sort(), ['item_bad', 'item_ok']);
    for (const secret of ['robin@example.com', 'Robin', 'user_x', '_requester', 'Raider Way', 'contact_', 'created_by', '"lat"']) {
        assert.ok(!text.includes(secret), `leaked ${secret}`);
    }
});

test('saved markup is neutralised and outside images are dropped', async () => {
    const bad = (await guest('GET', '/api/items')).body.find(i => i.id === 'item_bad');
    assert.ok(!/[<>"'`]/.test(bad.title + bad.location));
    assert.equal(bad.image, null);
});

test('visitors cannot read claims, messages, the audit log or sensors', async () => {
    assert.deepEqual((await guest('GET', '/api/claims')).body, []);
    for (const path of ['/api/messages', '/api/audit', '/api/sensors/box-status', '/api/auth/me']) {
        assert.equal((await guest('GET', path)).status, 401, path);
    }
});

test('students cannot use staff actions', async () => {
    assert.equal((await student('GET', '/api/audit')).status, 403);
    assert.equal((await student('GET', '/api/sensors/box-status')).status, 403);
    assert.equal((await student('GET', '/api/messages?email=admin@reunite.com')).status, 403);
    assert.equal((await student('DELETE', '/api/items/item_ok')).status, 403);
    assert.equal((await student('POST', '/api/items', report('item_ok', { status: 'claimed' }))).status, 403);
    assert.equal((await guest('DELETE', '/api/items/item_ok')).status, 401);
    assert.ok(await Item.exists({ _id: 'item_ok' }));
});

test('the old trick of sending someone else\'s id no longer works', async () => {
    const staff = await User.findOne({ email: 'staff@example.com' }).lean();
    const headers = { 'x-user-id': staff._id };
    assert.equal((await guest('GET', `/api/messages?email=admin@reunite.com&requester_id=${staff._id}`, undefined, headers)).status, 401);
    assert.equal((await guest('DELETE', `/api/items/item_ok?requester_id=${staff._id}`, undefined, headers)).status, 401);
    assert.equal((await guest('GET', '/api/auth/profile?email=staff@example.com')).status, 404);
});

test('forged, altered and expired session cookies are rejected', async () => {
    const forged = Buffer.from(JSON.stringify({ uid: 'user_x', exp: Date.now() + 1e9 })).toString('base64url');
    for (const cookie of [`reunite_sid=${forged}.AAAA`, `reunite_sid=${forged}`, 'reunite_sid=x.y.z', 'reunite_sid=']) {
        assert.equal((await client()('GET', '/api/auth/me', undefined, { cookie })).status, 401, cookie);
    }
    const { keyedHash } = require('../backend/utils/session');
    const staff = await User.findOne({ email: 'staff@example.com' }).lean();
    const old = Buffer.from(JSON.stringify({ uid: staff._id, exp: Date.now() - 1 })).toString('base64url');
    const cookie = `reunite_sid=${old}.${keyedHash('session', old)}`;
    assert.equal((await client()('GET', '/api/auth/me', undefined, { cookie })).status, 401);
});

test('a new report is always pending, whatever the sender asks for', async () => {
    const res = await guest('POST', '/api/items', report('item_new1', { status: 'approved', owner_id: 'someone', role: 'admin' }));
    assert.equal(res.status, 201);
    const saved = await Item.findById('item_new1').lean();
    assert.equal(saved.status, 'pending');
    assert.equal(saved.owner_id, null);
    assert.equal(saved.role, undefined);
    assert.ok(!(await guest('GET', '/api/items')).text.includes('item_new1'));
});

test('bad input is refused', async () => {
    for (const body of [{}, report({ $gt: '' }), report('bad id!'), report('item_x', { title: '' }), report('item_x', { contact_email: 'nope' })]) {
        assert.equal((await guest('POST', '/api/items', body)).status, 400);
    }
});

test('staff can approve and delete, and both are logged under their own name', async () => {
    const queue = (await admin('GET', '/api/items')).body.find(i => i.id === 'item_new1');
    assert.equal(queue.contact_email, 'robin@example.com');
    assert.equal((await admin('POST', '/api/items', { ...queue, status: 'approved' })).status, 200);
    const saved = await Item.findById('item_new1').lean();
    assert.equal(saved.status, 'approved');
    assert.equal(saved.contact_email, 'robin@example.com');
    assert.equal(saved.image, PNG);
    assert.equal((await admin('DELETE', '/api/items/item_new1')).status, 200);
    assert.equal((await admin('DELETE', '/api/items/item_new1')).status, 404);
    const log = await AuditLog.findOne({ action: 'ITEM_DELETE', resourceId: 'item_new1' }).lean();
    assert.equal(log.userEmail, 'staff@example.com');
});

test('a student sees their own pending report, including one from before this change', async () => {
    const mine = (await student('GET', '/api/items')).body.find(i => i.id === 'item_pending');
    assert.equal(mine.mine, true);
    assert.equal((await other('GET', '/api/items')).body.find(i => i.id === 'item_pending'), undefined);
});

test('claims are private to the claimant and staff', async () => {
    const claim = { id: 'claim_1', item_id: 'item_ok', claimant_name: 'Sam', claimant_email: 'sam@example.com', message: 'Has my name on it', status: 'approved' };
    assert.equal((await student('POST', '/api/claims', claim)).status, 201);
    assert.equal((await Claim.findById('claim_1').lean()).status, 'pending');
    assert.equal(sent.at(-1).to, 'robin@example.com');
    assert.ok(!sent.at(-1).text.includes('sam@example.com'));

    assert.equal((await student('GET', '/api/claims')).body.length, 1);
    assert.equal((await other('GET', '/api/claims')).body.length, 0);
    assert.equal((await admin('GET', '/api/claims')).body.length, 1);

    assert.equal((await other('DELETE', '/api/claims/claim_1')).status, 404);
    assert.equal((await student('POST', '/api/claims', { id: 'claim_1', status: 'approved' })).status, 403);
    assert.equal((await admin('POST', '/api/claims', { id: 'claim_1', status: 'approved' })).status, 200);
    assert.equal((await student('DELETE', '/api/claims/claim_1')).status, 409);
    assert.equal((await admin('DELETE', '/api/claims/claim_1')).status, 200);
});

test('claims on hidden or missing items are refused', async () => {
    for (const item_id of ['item_pending', 'nothing', { $ne: null }]) {
        const res = await other('POST', '/api/claims', { id: 'claim_2', item_id, claimant_name: 'O', claimant_email: 'olive@example.com' });
        assert.equal(res.status, 400);
    }
});

test('messages reach the reporter without revealing their address', async () => {
    await User.create({ _id: 'user_robin', email: 'Robin@example.com', password: 'legacy-plain-text', role: 'student', full_name: 'Robin' });
    const res = await guest('POST', '/api/messages', { item_id: 'item_ok', recipient: 'reporter', sender_name: 'Gus', sender_email: 'gus@example.com', message: 'Is it blue? <b>' });
    assert.equal(res.status, 201);
    assert.ok(!res.text.includes('robin'));

    const robin = client();
    assert.equal((await robin('POST', '/api/auth/login', { email: 'robin@example.com', password: 'legacy-plain-text' })).status, 200);
    const inbox = (await robin('GET', '/api/messages')).body;
    assert.equal(inbox.length, 1);
    assert.ok(!inbox[0].message.includes('<'));
    assert.equal((await other('GET', '/api/messages?email=robin@example.com')).body.length, 0);
    assert.match((await User.findById('user_robin').lean()).password, /^\$2/, 'old plain-text password was upgraded');
});

test('general messages go to staff only', async () => {
    await student('POST', '/api/messages', { recipient: 'admin', sender_name: 'Sam', message: 'Hello', sender_email: 'spoof@example.com' });
    const inbox = (await admin('GET', '/api/messages?email=admin@reunite.com')).body;
    assert.equal(inbox.length, 1);
    assert.equal(inbox[0].sender_email, 'sam@example.com');
});

test('sign-in: wrong password, query objects and letter case', async () => {
    const call = client();
    assert.equal((await call('POST', '/api/auth/login', { email: 'sam@example.com', password: 'nope' })).status, 401);
    assert.equal((await call('POST', '/api/auth/login', { email: { $ne: null }, password: { $ne: null } })).status, 400);
    const ok = await call('POST', '/api/auth/login', { email: 'SAM@example.com', password: PASSWORD });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.password, undefined);
    assert.match(ok.setCookie, /HttpOnly/i);
    assert.equal((await call('POST', '/api/auth/logout', {})).status, 200);
    assert.equal((await call('GET', '/api/auth/me')).status, 401);
});

test('email codes are checked by the server, once, with limited tries', async () => {
    const call = client();
    assert.equal((await call('POST', '/api/auth/login-code', { email: 'olive@example.com', code: '123456' })).status, 401);

    const before = sent.length;
    assert.equal((await call('POST', '/api/auth/code', { email: 'nobody@example.com', purpose: 'login' })).status, 200);
    assert.equal(sent.length, before, 'no email to unknown addresses');

    await call('POST', '/api/auth/code', { email: 'olive@example.com', purpose: 'login' });
    const code = lastCode();
    assert.equal((await client()('POST', '/api/auth/login-code', { email: 'olive@example.com', code })).status, 200);
    assert.equal((await client()('POST', '/api/auth/login-code', { email: 'olive@example.com', code })).status, 401, 'reused');

    await call('POST', '/api/auth/code', { email: 'olive@example.com', purpose: 'login' });
    const fresh = lastCode();
    const wrong = fresh === '111111' ? '222222' : '111111';
    for (let i = 0; i < 5; i++) await call('POST', '/api/auth/login-code', { email: 'olive@example.com', code: wrong });
    assert.equal((await call('POST', '/api/auth/login-code', { email: 'olive@example.com', code: fresh })).status, 401, 'locked after 5');
});

test('a sign-up code cannot be used to sign in, and sign-up needs one', async () => {
    const call = client();
    assert.equal((await call('POST', '/api/auth/register', { email: 'new@example.com', full_name: 'N', password: PASSWORD })).status, 400);
    await call('POST', '/api/auth/code', { email: 'new@example.com', purpose: 'signup' });
    assert.equal((await call('POST', '/api/auth/login-code', { email: 'new@example.com', code: lastCode() })).status, 401);
});

test('staff sign-up needs the real code and stays shut if it is missing or was published', async () => {
    assert.equal((await signUp('a1@example.com', { role: 'admin', admin_code: 'guess' })).res.status, 403);
    for (const secret of ['FBLA2025', '']) {
        process.env.ADMIN_SECRET = secret;
        assert.equal((await signUp('a2@example.com', { role: 'admin', admin_code: secret })).res.status, 403);
        assert.equal((await signUp('a3@example.com', { role: 'admin' })).res.status, 403);
    }
    delete process.env.ADMIN_SECRET;
    assert.equal((await signUp('a4@example.com', { role: 'admin' })).res.status, 403);
    process.env.ADMIN_SECRET = ADMIN_CODE;
});

test('without email, sign-up works but the address proves nothing', async () => {
    mailWorks = false;
    const call = client();
    const res = await call('POST', '/api/auth/register', { email: 'finder@example.com', full_name: 'F', password: PASSWORD });
    mailWorks = true;
    assert.equal(res.status, 201);
    await Item.create({ _id: 'item_f', title: 'Ring', location: 'Gym', status: 'pending', contact_email: 'finder@example.com' });
    await Message.create({ _id: 'msg_f', recipient_email: 'finder@example.com', message: 'secret', sender_name: 'x' });
    assert.equal((await call('GET', '/api/items')).body.find(i => i.id === 'item_f'), undefined);
    assert.equal((await call('GET', '/api/messages')).body.length, 0);
});

test('removing a staff role takes effect at once', async () => {
    const { call } = await signUp('temp@example.com', { role: 'admin', admin_code: ADMIN_CODE });
    assert.equal((await call('GET', '/api/audit')).status, 200);
    await User.updateOne({ email: 'temp@example.com' }, { role: 'student' });
    assert.equal((await call('GET', '/api/audit')).status, 403);
});

test('writes from another site are blocked', async () => {
    const res = await admin('DELETE', '/api/items/item_ok', undefined, { origin: 'https://evil.example' });
    assert.equal(res.status, 403);
    assert.equal((await admin('POST', '/api/items', report('item_o'), { origin: 'null' })).status, 403);
    assert.equal((await admin('POST', '/api/items', report('item_o'), { origin: base })).status, 201);
});

test('sensor readings need the device key', async () => {
    const reading = { deviceId: 'box-1', fillPercent: 40 };
    assert.equal((await guest('POST', '/api/sensors/box-status', reading)).status, 401);
    assert.equal((await guest('POST', '/api/sensors/box-status', reading, { 'x-sensor-key': 'test-sensor-key' })).status, 200);
    assert.equal((await admin('GET', '/api/sensors/box-status')).body[0].fillPercent, 40);
});

test('repeated wrong passwords are slowed down', async () => {
    const call = client();
    let status;
    for (let i = 0; i < 12; i++) ({ status } = await call('POST', '/api/auth/login', { email: 'staff@example.com', password: 'guess' }));
    assert.equal(status, 429);
});

test('broken requests get a plain answer, not a stack trace', async () => {
    const res = await fetch(`${base}/api/items`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{oops' });
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: 'Bad request.' });
    assert.equal((await guest('GET', '/api/nothing')).status, 404);
    assert.deepEqual((await guest('GET', '/api/config')).body, { aiMatch: false });
});
