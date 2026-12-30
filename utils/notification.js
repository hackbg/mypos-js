'use strict';

const signature = require('./signature');

/**
 * [name, value] pairs, in the order myPOS sent them, from whatever form the
 * caller has: the raw urlencoded body (string or Buffer), URLSearchParams, an
 * array of pairs or a parsed object.
 */
const toPairs = (body) => {
    if (Buffer.isBuffer(body)) {
        body = body.toString('utf8');
    }
    if (typeof body === 'string') {
        return [...new URLSearchParams(body)];
    }
    if (body instanceof URLSearchParams) {
        return [...body];
    }
    if (Array.isArray(body)) {
        return body.map(([name, value]) => [String(name), value]);
    }
    return Object.entries(body || {});
};

/** Whole cents, or NaN for anything that isn't a finite amount. */
const toCents = (value) => {
    const n = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
    return Number.isFinite(n) ? Math.round(Number((n * 100).toPrecision(15))) : NaN;
};

const fail = (reason, fields) => ({ ok: false, reason, fields });

/**
 * Validate a notification myPOS POSTed to URL_Notify (IPCPurchaseNotify by
 * default), as myPOS requires before an order is marked paid:
 *
 *   1. the signature verifies against the myPOS public certificate;
 *   2. IPCmethod is the expected message (values alone are signed, so a
 *      replayed IPCPurchaseOK would otherwise pass);
 *   3. SID is this store's;
 *   4. with `order`: OrderID, Amount and Currency match the merchant's own
 *      record of the order.
 *
 * Whether the order is still awaiting payment is the caller's to check.
 * Never throws: anything malformed is `{ ok: false, reason }`.
 */
const verify = (body, options = {}) => {
    const {
        sid,
        publicCertificate,
        method = 'IPCPurchaseNotify',
        order,
    } = options;

    let pairs;
    try {
        pairs = toPairs(body);
    } catch (err) {
        return fail('unreadable body', {});
    }
    // First value wins, as myPOS sends each field once.
    const fields = {};
    for (const [name, value] of pairs) {
        if (!(name in fields)) {
            fields[name] = String(value);
        }
    }

    if (!publicCertificate) {
        return fail('no myPOS public certificate configured', fields);
    }
    if (!signature.verify(pairs, publicCertificate)) {
        return fail('signature invalid', fields);
    }
    if (fields.IPCmethod !== method) {
        return fail(`unexpected IPCmethod ${fields.IPCmethod}`, fields);
    }
    if (!sid) {
        return fail('no store SID configured', fields);
    }
    if (fields.SID !== String(sid)) {
        return fail(`SID ${fields.SID} is not this store's`, fields);
    }
    if (order) {
        if (fields.OrderID !== String(order.orderId)) {
            return fail(`OrderID ${fields.OrderID}, expected ${order.orderId}`, fields);
        }
        if (fields.Currency !== order.currency) {
            return fail(`currency ${fields.Currency}, expected ${order.currency}`, fields);
        }
        const expected = toCents(order.amount);
        if (Number.isNaN(expected) || toCents(fields.Amount) !== expected) {
            return fail(`amount ${fields.Amount}, expected ${order.amount}`, fields);
        }
    }
    return { ok: true, reason: 'valid', fields };
};

module.exports = { verify, toPairs };
