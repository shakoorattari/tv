import {initializeApp} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {getAuth,onAuthStateChanged,GoogleAuthProvider,signInWithCredential,signInWithPopup,signInWithEmailAndPassword,signOut} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {getFirestore,doc,onSnapshot,runTransaction,collection,query,orderBy,limitToLast,addDoc,serverTimestamp} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import {signInOnPhone} from './device-auth.js';

const empty = {categories: [], videos: []};
// The only accounts that see the admin panel. firestore.rules enforces the same list; change both together.
const panelAdmins = ['binmushtaq@gmail.com', 'ali.eliteprofast@gmail.com', 'ai.binmushtaq@gmail.com'];
const isPanelAdmin = user => Boolean(user?.emailVerified && panelAdmins.includes(user.email?.toLowerCase()));
const layersKey = 'strand.catalog.layers.v1';
const personalKey = uid => 'strand.personal.v1.' + uid;

function cached(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}

function cache(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch {}
}

function androidCredential() {
  const bridge = window.StrandGoogle;
  if (!bridge) throw Error('Google sign-in on Android needs the updated app and Android sign-in setup.');
  return new Promise((resolve, reject) => {
    bridge.onmessage = event => {
      bridge.onmessage = null;
      const result = JSON.parse(event.data);
      if (result.token) resolve(GoogleAuthProvider.credential(result.token));
      else reject(Error(result.error));
    };
    bridge.postMessage('sign-in');
  });
}

export function connect(config, seed, onChange, community) {
  const app = initializeApp(config), auth = getAuth(app), db = getFirestore(app);
  const personal = uid => doc(db, 'users', uid, 'library', 'current');
  const state = {
    library: seed, catalog: null, personal: empty, user: null, isAdmin: false, isPanelAdmin: false,
    ready: false, cloudError: '', personalError: '',
  };
  const publish = () => onChange({...state});
  const save = (ref, fallback, mutate) => runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    const next = snap.exists() ? snap.data() : structuredClone(fallback);
    mutate(next);
    tx.set(ref, next);
  });
  let stopRole = () => {}, stopPersonal = () => {}, stopChat = () => {};

  // Announcements, events and live channels are public. They update their own part of the page.
  const notices = {};
  for (const name of ['announcements', 'events', 'live']) {
    onSnapshot(doc(db, 'community', name), {includeMetadataChanges: true}, snap => {
      if (snap.metadata.fromCache && !snap.exists()) return;
      notices[name] = snap.data()?.items || [];
      // Wait for all three, so a partial first load never replaces the copy saved on this device.
      if (Object.keys(notices).length === 3) community.update(notices);
    }, () => community.fail(name, 'Community updates are unavailable. Publish the latest firestore.rules.'));
  }
  // Which live channels are streaming, published every ten minutes by the scheduled check.
  onSnapshot(doc(db, 'community', 'liveStatus'), snap => {
    const value = snap.data();
    if (!value) return;
    try { community.setLive(JSON.parse(value.json || '{}'), value.updatedAt?.toDate?.().toISOString() || ''); } catch {}
  }, () => {});
  const listenToChat = () => onSnapshot(query(collection(db, 'adminChat'), orderBy('createdAt'), limitToLast(100)), snap => {
    community.setChat(snap.docs.map(message => {
      const value = message.data({serverTimestamps: 'estimate'});
      return {...value, createdAt: value.createdAt?.toDate().toISOString(), mine: value.uid === auth.currentUser?.uid};
    }));
  }, () => community.fail('chat', 'Admin chat is unavailable. Publish the latest firestore.rules.'));

  // The shared catalogue everyone sees: the bundled titles, plus uploads the hourly channel sync imported,
  // plus the panel admins' changes, combined by dist/catalog.js. The last copy is kept for offline starts.
  const blank = {overrides: {}, feed: [], status: {}, channels: [], updatedAt: ''};
  const layers = {...blank, ...cached(layersKey, {})};
  const loaded = new Set();
  const rebuild = () => {
    state.library = Catalog.build(seed, layers.overrides, layers.feed);
    state.catalog = {...layers};
  };
  rebuild();
  const listen = (name, take) => onSnapshot(doc(db, 'catalog', name), {includeMetadataChanges: true}, snap => {
    if (snap.metadata.fromCache && !snap.exists()) return;
    take(snap.exists() ? snap.data() : null);
    loaded.add(name);
    if (loaded.has('overrides') && loaded.has('feed')) { state.ready = true; state.cloudError = ''; }
    rebuild();
    cache(layersKey, layers);
    publish();
  }, () => {
    state.ready = true;
    state.cloudError = 'The shared catalogue is unavailable. Showing the copy saved on this device.';
    publish();
  });
  listen('overrides', data => { layers.overrides = data || {}; });
  listen('feed', data => {
    try {
      const feed = JSON.parse(data?.json || '{}');
      layers.feed = Array.isArray(feed.videos) ? feed.videos : [];
      layers.status = feed.status && typeof feed.status === 'object' ? feed.status : {};
      layers.updatedAt = data?.updatedAt?.toDate?.().toISOString?.() || data?.updatedAt || '';
    } catch {}
  });
  listen('channels', data => { layers.channels = Array.isArray(data?.items) ? data.items : []; });

  onAuthStateChanged(auth, user => {
    stopRole();
    stopPersonal();
    stopChat();
    stopChat = () => {};
    const uid = user?.uid;
    if (state.user && state.user.uid !== uid) {
      try { localStorage.removeItem(personalKey(state.user.uid)); } catch {}
    }
    state.user = user;
    state.isAdmin = false;
    state.isPanelAdmin = isPanelAdmin(user);
    state.personal = uid ? cached(personalKey(uid), empty) : empty;
    state.personalError = '';
    publish();
    if (!uid) return;
    if (state.isPanelAdmin) stopChat = listenToChat();
    stopRole = onSnapshot(doc(db, 'admins', uid), snap => {
      if (auth.currentUser?.uid !== uid) return;
      state.isAdmin = snap.exists();
      publish();
    }, () => {
      if (auth.currentUser?.uid !== uid) return;
      state.isAdmin = false;
      publish();
    });
    stopPersonal = onSnapshot(personal(uid), {includeMetadataChanges: true}, snap => {
      if (auth.currentUser?.uid !== uid || (snap.metadata.fromCache && !snap.exists())) return;
      state.personal = snap.exists() ? snap.data() : empty;
      cache(personalKey(uid), state.personal);
      state.personalError = '';
      publish();
    }, () => {
      if (auth.currentUser?.uid !== uid) return;
      state.personalError = 'Personal library sync is unavailable. Check connectivity and Firestore rules.';
      publish();
    });
  });

  return {
    login: (email, password) => signInWithEmailAndPassword(auth, email, password),
    async google(android, device, forcePhone = false) {
      if (!android) return signInWithPopup(auth, new GoogleAuthProvider());
      const relay = window.STRAND_DEVICE_AUTH_URL;
      if (!forcePhone && (window.StrandGoogle || !relay)) {
        try { return await signInWithCredential(auth, await androidCredential()); }
        catch (err) {
          // Previously released APKs report this exact message on TVs below Android 14.
          if (!relay || err.message !== 'Google sign-in on TV requires Android 14 or later.') throw err;
        }
      }
      const token = await signInOnPhone(relay, device);
      return signInWithCredential(auth, GoogleAuthProvider.credential(token));
    },
    logout: () => signOut(auth),
    // Changes to the shared catalogue, as a transaction so two admins never overwrite each other.
    saveCatalog: (name, mutate) => save(doc(db, 'catalog', name),
      name === 'channels' ? {items: []} : {videos: {}, hidden: [], categories: {}}, mutate),
    saveCommunity: (name, mutate) => save(doc(db, 'community', name), {items: []}, next => mutate(next.items)),
    sendChat(text) {
      const user = auth.currentUser;
      return addDoc(collection(db, 'adminChat'), {
        uid: user.uid, email: user.email, name: (user.displayName || user.email).slice(0, 100),
        text: text.slice(0, 500), createdAt: serverTimestamp(),
      });
    },
    savePersonal(uid, mutate) {
      if (auth.currentUser?.uid !== uid) throw Error('Sign in to edit your personal library.');
      return save(personal(uid), empty, mutate);
    },
  };
}
