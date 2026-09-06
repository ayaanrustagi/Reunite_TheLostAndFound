/**
 * @file embed.js
 * @description Makes Reunite behave when it is running inside someone else's
 * page.
 *
 * The school publishes on Google Sites, which can only carry an outside app as
 * a cross-origin <iframe> that Google builds. We never see that iframe tag, so
 * anything the parent has to opt into is out of reach. Two browser rules bite:
 *
 *   - Permissions Policy defaults `camera` to 'self'. A cross-origin child is
 *     denied getUserMedia unless the parent writes allow="camera" on the frame.
 *     Google Sites does not, so live capture is gone and no amount of retrying
 *     brings it back. The file picker is not permission-gated, and on a phone
 *     it already offers "Take Photo", so that is the way through.
 *   - Safari blocks storage for a cross-origin frame outright. Chrome only
 *     partitions it per top-level site, which still reads and writes fine, so
 *     Chrome needs nothing. Safari needs the Storage Access API, and that call
 *     is only honoured from inside a user gesture -- never on load.
 *
 * The scroll hero is also stood down here. It is 440vh of scroll-driven
 * storytelling, which inside a fixed-height frame becomes four screens of
 * nested scrollbar before a visitor reaches the actual app. Embedded, the page
 * around us is doing the storytelling already.
 * @authors Ayaan Rustagi, Sree Kondapalli, Tushaar Singh
 */

(function () {
    'use strict';

    /* Same-origin frames are our own (the wizards use none today, but a
       same-origin frame would have full camera and storage anyway). Only a
       cross-origin parent changes what the browser will allow. */
    function inCrossOriginFrame() {
        if (window.self === window.top) return false;
        try {
            /* Reading the parent's origin throws exactly when it is foreign. */
            return window.top.location.origin !== window.location.origin;
        } catch (e) {
            return true;
        }
    }

    var embedded = inCrossOriginFrame();

    /* Published so the wizards can ask rather than re-deriving it, and so the
       stylesheet has something to hang an embedded layout off. */
    window.REUNITE_EMBEDDED = embedded;
    if (!embedded) return;

    document.documentElement.setAttribute('data-embedded', 'true');

    /* ---- storage ----------------------------------------------------------
       Safari hands a cross-origin frame an empty, non-persisting storage jar
       unless it is asked. The ask has to ride a real user gesture, so it goes
       on the first tap and then unsubscribes itself. If it is refused, the app
       still runs -- the user just gets signed out when the tab closes, which
       is better than a blocked call taking the page down with it. */
    function requestStorageOnce() {
        document.removeEventListener('click', requestStorageOnce, true);
        if (typeof document.requestStorageAccess !== 'function') return;

        var already = typeof document.hasStorageAccess === 'function'
            ? document.hasStorageAccess()
            : Promise.resolve(false);

        already.then(function (has) {
            if (has) return;
            return document.requestStorageAccess();
        }).catch(function () {
            /* Refused, or the browser declined to even consider it. Nothing to
               do: sessionStorage still works for the life of the frame. */
        });
    }
    document.addEventListener('click', requestStorageOnce, true);

    /* ---- scroll hero ------------------------------------------------------
       #sh-wrapper carries its 440vh inline, so it cannot be overridden from a
       stylesheet without !important. Collapsing it to one screen leaves
       homepage.js's own resting state on show and drops the nested scroll. */
    function standDownHero() {
        var wrapper = document.getElementById('sh-wrapper');
        if (wrapper) wrapper.style.height = '100vh';
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', standDownHero);
    } else {
        standDownHero();
    }
})();
