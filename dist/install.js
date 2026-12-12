'use strict';
// Installing Strand TV without sideloading. Android Chrome gets the browser's one-tap install, iPhone and iPad get
// a guided "Add to Home Screen", and the signed APK stays available for Android TV and older phones.
const AppInstall = (() => {
  const ua = navigator.userAgent;
  const inApp = ua.includes('StrandTVAndroid/');
  const android = !inApp && /Android/i.test(ua);
  const apple = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const apk = new URL('./strand-tv.apk', location.href).href;
  const SNOOZE_KEY = 'strand.appPrompt', SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;
  let offer = null; // The browser's deferred install prompt, when it has one.

  addEventListener('beforeinstallprompt', event => { event.preventDefault(); offer = event; });
  addEventListener('appinstalled', () => {
    offer = null;
    document.querySelector('.app-banner')?.remove();
    if (typeof modal !== 'undefined' && modal.open) modal.close();
    if (typeof notice === 'function') notice('Strand TV is installed. Find it on your home screen.');
  });

  const snooze = () => { try { localStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_MS)); } catch {} };
  const snoozed = () => { try { return Date.now() < (Number(localStorage.getItem(SNOOZE_KEY)) || 0); } catch { return false; } };
  const shareIcon = '<svg class="share-icon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 3v12M8 7l4-4 4 4M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const done = '<div class="actions"><button class="primary" id="installDone">Got it</button></div>';
  const finish = () => { $('#installDone').onclick = () => modal.close(); $('#installDone').focus(); };

  function iosSteps() {
    const inAppBrowser = /FBAN|FBAV|Instagram|Line\/|Snapchat|TikTok/i.test(ua);
    show('Add Strand TV to your Home Screen', inAppBrowser
      ? '<p>Open this page in <strong>Safari</strong> first (use the ••• menu, then <strong>Open in Browser</strong>), then follow the steps again.</p>' + done
      : '<ol class="install-steps"><li>Tap the <strong>Share</strong> button ' + shareIcon + ' at the bottom (or top) of your browser.</li>' +
        '<li>Scroll down and tap <strong>Add to Home Screen</strong>.</li><li>Tap <strong>Add</strong>. Strand TV opens full screen like any other app.</li></ol>' +
        '<p class="muted">No download and no settings to change.</p>' + done);
    finish();
  }

  function androidSteps() {
    show('Install Strand TV', '<ol class="install-steps"><li>Tap the <strong>⋮</strong> menu in your browser.</li>' +
      '<li>Tap <strong>Install app</strong> (or <strong>Add to Home screen</strong>).</li><li>Tap <strong>Install</strong>. Strand TV opens full screen from your home screen.</li></ol>' +
      '<p class="muted">Using an Android TV or an older phone? <a href="' + apk + '" download>Download the TV app (.apk)</a> instead.</p>' + done);
    finish();
  }

  async function get() {
    snooze();
    document.querySelector('.app-banner')?.remove();
    if (apple) return iosSteps();
    if (offer) {
      offer.prompt();
      try { await offer.userChoice; } catch {}
      offer = null;
      return;
    }
    androidSteps();
  }

  function banner() {
    if ((!android && !apple) || standalone() || snoozed()) return;
    const el = document.createElement('aside');
    el.className = 'app-banner';
    el.setAttribute('aria-label', 'Install Strand TV');
    el.innerHTML = '<div class="app-banner-text"><strong>Install Strand TV on your ' + (apple ? 'iPhone or iPad' : 'phone') + '</strong>' +
      '<span>One tap, full screen, and it works offline. No download needed.</span></div>' +
      '<div class="app-banner-actions"><button data-later>Not now</button><button class="primary" data-get>' + (apple ? 'Show me how' : 'Install app') + '</button></div>';
    el.querySelector('[data-get]').onclick = get;
    el.querySelector('[data-later]').onclick = () => { snooze(); el.remove(); };
    document.body.append(el);
  }

  return {android, apple, inApp, get, banner, standalone};
})();
