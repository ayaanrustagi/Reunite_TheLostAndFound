
/**
 * @file auth-flow.js
 * @description The sign-in and sign-up form. Passwords and email codes are checked by the server; this file only collects them.
 * @authors Ayaan Rustagi, Sree Kondapalli, Tushaar Singh
 */

let authMode = 'login';
let loginMethod = 'password';
let authStep = 'send';
// Set by the server: false when it cannot send email, which hides the code option.
let emailCodesAvailable = false;

/**
 * Configure UI styling and input groups based on the selected mode ('login' or 'signup').
 * Resets existing status messages and errors.
 * 
 * @function setAuthMode
 * @param {String} mode - Auth mode to swap into ('login'|'signup')
 * @returns {void}
 */
function setAuthMode(mode) {
    // swap between login and signup
    authMode = mode;
    authStep = 'send';

    const title = document.getElementById('authTitle');
    const submitBtn = document.getElementById('authSubmitBtn');
    const nameGroup = document.getElementById('nameGroup');
    const adminAuthGroup = document.getElementById('adminAuthGroup');
    const otpGroup = document.getElementById('otpGroup');
    const modeLink = document.getElementById('authModeLink');
    const status = document.getElementById('authStatus');

    const passwordGroup = document.getElementById('passwordGroup');
    const authPassword = document.getElementById('authPassword');
    const emailInput = document.getElementById('authEmail');

    const loginMethods = document.getElementById('loginMethods');

    if (status) status.textContent = "";
    if (otpGroup) otpGroup.classList.add('hidden');
    if (passwordGroup) passwordGroup.classList.remove('hidden');
    if (emailInput) emailInput.classList.remove('hidden');
    if (authPassword) authPassword.value = "";

    if (submitBtn) {
        submitBtn.textContent = (mode === 'login' && loginMethod === 'password') ? "Sign In" : "Continue";
        submitBtn.disabled = false;
    }


    const adminCheckbox = document.getElementById('isAdminAuth');
    const adminCodeWrap = document.getElementById('adminCodeAuthWrap');
    if (adminCheckbox) adminCheckbox.checked = false;
    if (adminCodeWrap) adminCodeWrap.classList.add('hidden');

    if (mode === 'signup') {
        if (title) title.textContent = "Create REUNITE Account";
        if (nameGroup) nameGroup.classList.remove('hidden');
        if (adminAuthGroup) adminAuthGroup.classList.remove('hidden');
        if (loginMethods) loginMethods.classList.add('hidden');
        if (modeLink) {
            modeLink.textContent = "Already have an account? Sign In";
            modeLink.setAttribute('onclick', "event.preventDefault(); setAuthMode('login')");
            modeLink.setAttribute('href', "#");
        }
    } else {
        if (title) title.textContent = "Sign in with REUNITE Account";
        if (nameGroup) nameGroup.classList.add('hidden');
        if (adminAuthGroup) adminAuthGroup.classList.add('hidden');
        if (loginMethods) loginMethods.classList.remove('hidden');


        setLoginMethod(loginMethod);

        if (modeLink) {
            modeLink.textContent = "Create Your REUNITE Account";
            modeLink.setAttribute('onclick', "event.preventDefault(); setAuthMode('signup')");
            modeLink.setAttribute('href', "#");
        }
    }
}
window.setAuthMode = setAuthMode;

/**
 * Switch the login method toggled between standard Password sign-in and one-time Passcode (OTP).
 * 
 * @function setLoginMethod
 * @param {String} method - Method to set ('password'|'otp')
 * @returns {void}
 */
function setLoginMethod(method) {
    loginMethod = method;
    const passwordGroup = document.getElementById('passwordGroup');
    const submitBtn = document.getElementById('authSubmitBtn');
    const tabPassword = document.getElementById('tabPassword');
    const tabOTP = document.getElementById('tabOTP');

    if (method === 'password') {
        if (passwordGroup) passwordGroup.classList.remove('hidden');
        if (submitBtn) submitBtn.textContent = "Sign In";
        if (tabPassword) tabPassword.classList.add('active');
        if (tabOTP) tabOTP.classList.remove('active');
    } else {
        if (passwordGroup) passwordGroup.classList.add('hidden');
        if (submitBtn) submitBtn.textContent = "Continue";
        if (tabPassword) tabPassword.classList.remove('active');
        if (tabOTP) tabOTP.classList.add('active');
    }
}
window.setLoginMethod = setLoginMethod;

/**
 * Toggle the visibility of the admin authorization key input field during registration.
 * 
 * @function toggleAdminAuth
 * @returns {void}
 */
function toggleAdminAuth() {
    const isChecked = document.getElementById('isAdminAuth').checked;
    const codeWrap = document.getElementById('adminCodeAuthWrap');
    codeWrap.classList.toggle('hidden', !isChecked);
}
window.toggleAdminAuth = toggleAdminAuth;

/**
 * Handle form submission route decisions based on active auth mode and method.
 * Redirects between password credentials verification, email OTP send steps, or OTP check steps.
 * 
 * @async
 * @function handleAuthStep
 * @returns {Promise<void>}
 */
async function handleAuthStep() {
    if (authMode === 'login' && loginMethod === 'password') {
        await loginWithPassword();
        return;
    }

    if (authStep === 'send') {
        await sendOTP();
    } else {
        await verifyOTP();
    }
}
window.handleAuthStep = handleAuthStep;

/** Shows a message under the form. */
function setAuthStatus(text, type = '') {
    const status = document.getElementById('authStatus');
    if (!status) return;
    status.textContent = text;
    status.className = `status-msg ${type}`.trim();
}

/** Remembers who signed in, for drawing the menu, then opens their dashboard. */
function finishSignIn(user) {
    localStorage.setItem("reunite_session", JSON.stringify(user));
    setAuthStatus("SIGNED IN. REDIRECTING...", 'success');
    setTimeout(() => {
        window.location.href = `index.html#${user.role === 'admin' ? 'admin' : 'dashboard'}`;
    }, 1000);
}

const fieldValue = id => document.getElementById(id)?.value.trim() || '';

/**
 * Sign in with an email and password.
 *
 * @async
 * @function loginWithPassword
 * @returns {Promise<void>}
 */
async function loginWithPassword() {
    const email = fieldValue('authEmail');
    const password = fieldValue('authPassword');
    const submitBtn = document.getElementById('authSubmitBtn');

    if (!email || !password) {
        setAuthStatus("EMAIL AND PASSWORD REQUIRED", 'error');
        return;
    }

    setAuthStatus("Checking your details...");
    submitBtn.disabled = true;
    try {
        finishSignIn(await window.apiLogin(email, password));
    } catch (err) {
        setAuthStatus(err.message.toUpperCase(), 'error');
        submitBtn.disabled = false;
    }
}
window.loginWithPassword = loginWithPassword;

/** Returns what is missing from the form, or an empty string. */
function findFormProblem() {
    if (!fieldValue('authEmail')) return "EMAIL ADDRESS IS REQUIRED";
    if (authMode !== 'signup') return '';
    if (!fieldValue('authName')) return "FULL NAME IS REQUIRED";
    if (fieldValue('authPassword').length < 8) return "USE A PASSWORD WITH AT LEAST 8 CHARACTERS";
    return '';
}

/** Swaps the form for the code box. */
function showCodeStep() {
    authStep = 'verify';
    ['nameGroup', 'passwordGroup', 'authModeLink', 'adminAuthGroup', 'loginMethods'].forEach(id => {
        document.getElementById(id)?.classList.add('hidden');
    });
    document.getElementById('authEmail')?.classList.add('hidden');
    document.getElementById('otpGroup')?.classList.remove('hidden');
    document.getElementById('resendBtn')?.classList.remove('hidden');
    const title = document.getElementById('authTitle');
    if (title) title.textContent = "Check your email";
    document.getElementById('authOTP')?.focus();
}

/**
 * Ask the server to email a code. If it cannot send email, sign-up goes ahead
 * without one and the account is marked as unconfirmed.
 *
 * @async
 * @function sendOTP
 * @returns {Promise<void>}
 */
async function sendOTP() {
    const submitBtn = document.getElementById('authSubmitBtn');
    const problem = findFormProblem();
    if (problem) {
        setAuthStatus(problem, 'error');
        return;
    }
    if (authMode === 'signup' && !emailCodesAvailable) {
        await registerAccount('');
        return;
    }

    const email = fieldValue('authEmail');
    setAuthStatus("Sending your code...");
    submitBtn.disabled = true;
    try {
        await window.apiRequestCode(email, authMode);
        showCodeStep();
        submitBtn.textContent = "Verify";
        setAuthStatus(authMode === 'signup'
            ? `WE SENT A CODE TO ${email.toUpperCase()}`
            : `IF ${email.toUpperCase()} HAS AN ACCOUNT, A CODE IS ON ITS WAY`);
    } catch (err) {
        setAuthStatus(err.message.toUpperCase(), 'error');
    }
    submitBtn.disabled = false;
}
window.sendOTP = sendOTP;

/** Creates the account. The server checks the code and any admin code. */
async function registerAccount(code) {
    const submitBtn = document.getElementById('authSubmitBtn');
    const wantsAdmin = document.getElementById('isAdminAuth')?.checked;

    setAuthStatus("Creating your account...");
    submitBtn.disabled = true;
    try {
        finishSignIn(await window.apiRegister({
            email: fieldValue('authEmail'),
            full_name: fieldValue('authName'),
            password: fieldValue('authPassword'),
            role: wantsAdmin ? 'admin' : 'student',
            admin_code: wantsAdmin ? fieldValue('adminCodeAuth') : '',
            code
        }));
    } catch (err) {
        setAuthStatus(err.message.toUpperCase(), 'error');
        submitBtn.disabled = false;
    }
}

/**
 * Send the typed code to the server to finish signing in or signing up.
 *
 * @async
 * @function verifyOTP
 * @returns {Promise<void>}
 */
async function verifyOTP() {
    const code = fieldValue('authOTP');
    if (!/^\d{6}$/.test(code)) {
        setAuthStatus("ENTER THE 6-DIGIT CODE", 'error');
        return;
    }
    if (authMode === 'signup') {
        await registerAccount(code);
        return;
    }

    setAuthStatus("Checking your code...");
    try {
        finishSignIn(await window.apiLoginWithCode(fieldValue('authEmail'), code));
    } catch (err) {
        setAuthStatus(err.message.toUpperCase(), 'error');
    }
}
window.verifyOTP = verifyOTP;

/** Offers email codes only if the server can send them. */
async function loadAuthOptions() {
    try {
        ({ emailCodes: emailCodesAvailable } = await window.apiGetAuthOptions());
    } catch (err) {
        console.error("Auth options failed:", err);
    }
    document.getElementById('tabOTP')?.classList.toggle('hidden', !emailCodesAvailable);
}

document.addEventListener('DOMContentLoaded', async () => {
    if (window.loadAccessibilitySettings) window.loadAccessibilitySettings();
    loadAuthOptions();

    // Already signed in? Ask the server, because the saved copy may be out of date.
    try {
        const user = await window.apiGetMe();
        window.location.href = `index.html#${user.role === 'admin' ? 'admin' : 'dashboard'}`;
    } catch (err) {
        if (err.status === 401) localStorage.removeItem("reunite_session");
    }
});
