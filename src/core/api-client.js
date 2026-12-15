/**
 * @file api-client.js
 * @description Frontend API Client handling AJAX operations for authentication, item reports, claims, messages, and audit trails.
 * Synchronizes client-side state with the backend database.
 * @authors Ayaan Rustagi, Sree Kondapalli, Tushaar Singh
 */

const API_BASE = '/api';

/**
 * Synchronizes local in-memory items and claims with the backend.
 * Triggered on load and after major mutations to refresh lists across all active views.
 * 
 * @async
 * @function apiSync
 * @returns {Promise<void>}
 */
async function apiSync() {
    // pull data from the cloud
    try {
        const [itemsRes, claimsRes] = await Promise.all([
            fetch(`${API_BASE}/items`),
            fetch(`${API_BASE}/claims`)
        ]);

        if (!itemsRes.ok) throw new Error("Failed to fetch items");
        if (!claimsRes.ok) throw new Error("Failed to fetch claims");

        window.items = await itemsRes.json();
        window.claims = await claimsRes.json();

        // Sort items by date desc
        window.items.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));

        requestAnimationFrame(() => {
            if (window.renderFound) window.renderFound();
            if (window.renderClaimSelect) window.renderClaimSelect();
            if (window.renderDashboard) window.renderDashboard();
            if (window.renderAdmin) window.renderAdmin();
        });

    } catch (err) {
        console.error("SYNC FAILED:", err);
    }
}
window.apiSync = apiSync;

/**
 * Send a JSON request. The signed session cookie travels on its own, so no user
 * id or email is ever attached here.
 *
 * @async
 * @function apiRequest
 * @param {String} path - Path below /api, such as "/items"
 * @param {String} [method] - HTTP method
 * @param {Object} [body] - JSON body
 * @returns {Promise<Object>} The server's reply
 * @throws {Error} With the server's own message, also available as err.error
 */
async function apiRequest(path, method = 'GET', body) {
    const res = await fetch(`${API_BASE}${path}`, {
        method,
        credentials: 'same-origin',
        headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        const err = new Error(data.error || 'Request failed');
        err.error = err.message;
        err.status = res.status;
        throw err;
    }
    return data;
}
window.apiRequest = apiRequest;

/**
 * Create a record, or update one if signed in as staff.
 *
 * @async
 * @function apiUpsert
 * @param {String} resource - 'items', 'claims' or 'messages'
 * @param {Object} record - The record to save
 * @returns {Promise<Boolean>} True if it was saved
 */
async function apiUpsert(resource, record) {
    try {
        await apiRequest(`/${resource}`, 'POST', record);
        return true;
    } catch (err) {
        console.error(`API ERROR (${resource}):`, err);
        if (window.showError) window.showError(err.message);
        return false;
    }
}
window.apiUpsert = apiUpsert;

/**
 * Delete a record by ID. Throws if the server refuses.
 *
 * @async
 * @function apiDelete
 * @param {String} resource - 'items' or 'claims'
 * @param {String} id - Record ID
 * @returns {Promise<void>}
 */
async function apiDelete(resource, id) {
    await apiRequest(`/${resource}/${encodeURIComponent(id)}`, 'DELETE');
}
window.apiDelete = apiDelete;

// Accounts. Each call that signs someone in also sets the session cookie.
window.apiLogin = (email, password) => apiRequest('/auth/login', 'POST', { email, password });
window.apiLoginWithCode = (email, code) => apiRequest('/auth/login-code', 'POST', { email, code });
window.apiRequestCode = (email, purpose) => apiRequest('/auth/code', 'POST', { email, purpose });
window.apiRegister = userData => apiRequest('/auth/register', 'POST', userData);
window.apiLogout = () => apiRequest('/auth/logout', 'POST', {});
window.apiGetMe = () => apiRequest('/auth/me');
window.apiGetAuthOptions = () => apiRequest('/auth/options');

// Staff dashboard.
window.apiGetAuditLogs = () => apiRequest('/audit');
window.apiGetBoxStatus = () => apiRequest('/sensors/box-status');

/**
 * Load the signed-in user's messages, or the shared staff inbox.
 *
 * @async
 * @function apiGetMessages
 * @param {String} inbox - The user's email, or the staff inbox label
 * @returns {Promise<Array>} Messages, newest first
 */
async function apiGetMessages(inbox) {
    try {
        return await apiRequest(`/messages?email=${encodeURIComponent(inbox)}`);
    } catch (err) {
        console.error("GET MESSAGES FAILED:", err);
        return [];
    }
}
window.apiGetMessages = apiGetMessages;

// Initial sync is handled by app.js
// but we expect window.items and window.claims to be available globally
window.items = window.items || [];
window.claims = window.claims || [];

   