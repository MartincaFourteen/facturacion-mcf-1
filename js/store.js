// Almacenamiento de datos: modo local (navegador) o carpeta de OneDrive (Microsoft Graph).
// Ambos exponen la misma interfaz: load() -> {data, etag}, save(data, etag) -> etag, mutate(fn).

const LS_DATA = 'mcf.datos';
const LS_CACHE = 'mcf.cacheRemota';
const LS_SETTINGS = 'mcf.ajustes';
const GRAPH = 'https://graph.microsoft.com/v1.0';
const SCOPES = ['Files.ReadWrite', 'User.Read'];

export class ConflictError extends Error {}
export class OfflineError extends Error {}

export function datosIniciales() {
  return {
    version: 1,
    config: { prefijo: 'MCF-', contadores: { '2026': 18 }, ivaPorDefecto: 21 },
    clientes: [{
      id: uid(), nombre: 'JDA Especialistas Tributarios, S.L.', nif: 'B02683100',
      dom1: 'Avda. Manuel Fraga Iribarne 63, 8 A,', dom2: 'Madrid (28055), Madrid, España',
      tel: '', email: '', creado: new Date().toISOString(),
    }],
    facturas: [],
    programadas: [],
    actualizado: new Date().toISOString(),
  };
}

export function uid() {
  return (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
}

// ---------- Ajustes del dispositivo (no se sincronizan) ----------
export function getSettings() {
  const def = {
    modo: null, // 'local' | 'onedrive'
    clientId: (window.MCF_CONFIG && window.MCF_CONFIG.clientId) || '',
    carpeta: 'Facturacion MCF',
    copiaOneDrive: true,
  };
  try { return { ...def, ...JSON.parse(localStorage.getItem(LS_SETTINGS) || '{}') }; } catch { return def; }
}
export function setSettings(patch) {
  const s = { ...getSettings(), ...patch };
  localStorage.setItem(LS_SETTINGS, JSON.stringify(s));
  return s;
}

// ---------- Modo local ----------
export class LocalStore {
  constructor() { this.kind = 'local'; }
  async init() { return true; }
  async load() {
    const raw = localStorage.getItem(LS_DATA);
    if (!raw) return { data: null, etag: null };
    const data = JSON.parse(raw);
    return { data, etag: data.actualizado };
  }
  async save(data, etag) {
    const cur = await this.load();
    if (cur.data && etag && cur.etag !== etag) throw new ConflictError('conflicto');
    data.actualizado = new Date().toISOString();
    localStorage.setItem(LS_DATA, JSON.stringify(data));
    return data.actualizado;
  }
  async uploadFile() { /* no aplica */ }
  get cuenta() { return null; }
}

// ---------- Modo OneDrive ----------
export class OneDriveStore {
  constructor(settings) {
    this.kind = 'onedrive';
    this.settings = settings;
    this.account = null;
  }
  redirectUri() { return location.origin + location.pathname.replace(/index\.html$/, ''); }
  async init() {
    if (!this.settings.clientId) throw new Error('Falta el Client ID de la aplicación de Azure (Ajustes).');
    this.msal = new msal.PublicClientApplication({
      auth: {
        clientId: this.settings.clientId,
        authority: 'https://login.microsoftonline.com/common',
        redirectUri: this.redirectUri(),
        navigateToLoginRequestUrl: false,
      },
      cache: { cacheLocation: 'localStorage' },
    });
    await this.msal.initialize();
    const res = await this.msal.handleRedirectPromise();
    if (res && res.account) this.msal.setActiveAccount(res.account);
    this.account = this.msal.getActiveAccount() || this.msal.getAllAccounts()[0] || null;
    if (this.account) this.msal.setActiveAccount(this.account);
    return !!this.account;
  }
  get cuenta() { return this.account ? (this.account.username || this.account.name) : null; }
  async login() { await this.msal.loginRedirect({ scopes: SCOPES, prompt: 'select_account' }); }
  async logout() {
    localStorage.removeItem(LS_CACHE);
    await this.msal.logoutRedirect({ account: this.account, postLogoutRedirectUri: this.redirectUri() });
  }
  async token() {
    if (!this.account) throw new Error('No has iniciado sesión en OneDrive.');
    try {
      const r = await this.msal.acquireTokenSilent({ scopes: SCOPES, account: this.account });
      return r.accessToken;
    } catch (e) {
      if (e instanceof msal.InteractionRequiredAuthError) {
        await this.msal.acquireTokenRedirect({ scopes: SCOPES, account: this.account });
        return new Promise(() => {}); // la página se redirige
      }
      throw e;
    }
  }
  path(rel) {
    const parts = (this.settings.carpeta.replace(/^\/+|\/+$/g, '') + '/' + rel).split('/').filter(Boolean);
    return parts.map(encodeURIComponent).join('/');
  }
  async graph(url, opts = {}) {
    if (!navigator.onLine) throw new OfflineError('Sin conexión');
    const t = await this.token();
    let r;
    try {
      r = await fetch(GRAPH + url, { ...opts, headers: { Authorization: 'Bearer ' + t, ...(opts.headers || {}) }, cache: 'no-store' });
    } catch (e) { throw new OfflineError('No se pudo conectar con OneDrive'); }
    return r;
  }
  async load() {
    const r = await this.graph(`/me/drive/root:/${this.path('datos.json')}`);
    if (r.status === 404) return { data: null, etag: null };
    if (!r.ok) throw new Error('OneDrive: error ' + r.status + ' al leer datos.json');
    const item = await r.json();
    const dl = await fetch(item['@microsoft.graph.downloadUrl'], { cache: 'no-store' });
    if (!dl.ok) throw new Error('OneDrive: no se pudo descargar datos.json');
    const data = await dl.json();
    localStorage.setItem(LS_CACHE, JSON.stringify(data));
    return { data, etag: item.eTag };
  }
  cached() {
    try { return JSON.parse(localStorage.getItem(LS_CACHE) || 'null'); } catch { return null; }
  }
  async save(data, etag) {
    data.actualizado = new Date().toISOString();
    const q = etag ? '' : '?@microsoft.graph.conflictBehavior=fail';
    const headers = { 'Content-Type': 'application/json' };
    if (etag) headers['If-Match'] = etag;
    const r = await this.graph(`/me/drive/root:/${this.path('datos.json')}:/content${q}`, {
      method: 'PUT', headers, body: JSON.stringify(data, null, 1),
    });
    if (r.status === 412 || r.status === 409) throw new ConflictError('conflicto');
    if (!r.ok) throw new Error('OneDrive: error ' + r.status + ' al guardar');
    const item = await r.json();
    localStorage.setItem(LS_CACHE, JSON.stringify(data));
    return item.eTag;
  }
  async uploadFile(rel, blob) {
    const r = await this.graph(`/me/drive/root:/${this.path(rel)}:/content`, { method: 'PUT', body: blob });
    if (!r.ok) throw new Error('OneDrive: error ' + r.status + ' al subir ' + rel);
  }
}

// Aplica un cambio sobre la versión más reciente de los datos, reintentando si otro
// dispositivo ha guardado entre medias (así la numeración nunca se duplica).
export async function mutate(store, fn) {
  for (let i = 0; i < 5; i++) {
    const { data, etag } = await store.load();
    const d = data || datosIniciales();
    const result = fn(d);
    try {
      await store.save(d, etag);
      return { data: d, result };
    } catch (e) {
      if (e instanceof ConflictError) continue;
      throw e;
    }
  }
  throw new Error('No se pudo guardar tras varios intentos (otro dispositivo está guardando a la vez).');
}
