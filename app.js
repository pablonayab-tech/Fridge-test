'use strict';

(() => {
  const cfg = window.NEVERA_CONFIG;
  const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });

  const $ = (id) => document.getElementById(id);
  const LS_HOUSEHOLD = 'nevera.household';
  const LS_PENDING_JOIN = 'nevera.pendingJoin';

  const state = {
    user: null,
    households: [],
    household: null,
    isOwner: false,
    products: [],
    view: 'home',
    channel: null,
    editing: null,
    buying: null
  };

  // ------------------------------------------------------------------
  // Utilidades
  // ------------------------------------------------------------------

  let toastTimer;
  function toast(msg, isError = false) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.toggle('error', isError);
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, isError ? 5000 : 2500);
  }

  function fail(err, fallback = 'Algo ha fallado. Inténtalo de nuevo.') {
    console.error(err);
    const msg = (err && err.message) || '';
    if (/fetch|network/i.test(msg)) return toast('Sin conexión. Revisa internet e inténtalo de nuevo.', true);
    toast(msg && msg.length < 120 ? msg : fallback, true);
  }

  function show(screen) {
    for (const id of ['screen-loading', 'screen-login', 'screen-household', 'screen-app']) {
      $(id).hidden = id !== screen;
    }
  }

  // Fechas en formato local YYYY-MM-DD (no UTC, para que "hoy" sea el hoy de España).
  function isoDate(d) {
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
  function addDays(days) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return isoDate(d);
  }
  function daysUntil(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    const target = new Date(y, m - 1, d);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((target - today) / 86400000);
  }
  const fmtDate = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' });

  function expiryBadge(iso) {
    if (!iso) return null;
    const n = daysUntil(iso);
    const [y, m, d] = iso.split('-').map(Number);
    let text, cls = '';
    if (n < 0) { text = n === -1 ? 'Caducó ayer' : `Caducado hace ${-n} días`; cls = 'bad'; }
    else if (n === 0) { text = 'Caduca hoy'; cls = 'bad'; }
    else if (n === 1) { text = 'Caduca mañana'; cls = 'warn'; }
    else if (n <= cfg.AVISO_DIAS) { text = `Caduca en ${n} días`; cls = 'warn'; }
    else { text = `Caduca ${fmtDate.format(new Date(y, m - 1, d))}`; }
    const span = document.createElement('span');
    span.className = 'badge ' + cls;
    span.textContent = text;
    return span;
  }

  function busy(form, on) {
    for (const b of form.querySelectorAll('button')) b.disabled = on;
  }

  // ------------------------------------------------------------------
  // Sesión
  // ------------------------------------------------------------------

  // Guardar ?join=CODIGO para usarlo después de iniciar sesión.
  const params = new URLSearchParams(location.search);
  if (params.get('join')) {
    localStorage.setItem(LS_PENDING_JOIN, params.get('join'));
    params.delete('join');
    const q = params.toString();
    history.replaceState(null, '', location.pathname + (q ? '?' + q : '') + location.hash);
  }

  let lastUserId;
  sb.auth.onAuthStateChange((event, session) => {
    const uid = session && session.user ? session.user.id : null;
    if (uid === lastUserId && event !== 'INITIAL_SESSION') return;
    lastUserId = uid;
    state.user = session ? session.user : null;
    // Salir del callback antes de llamar a Supabase (recomendación de supabase-js).
    setTimeout(route, 0);
  });

  async function route() {
    if (!state.user) {
      stopRealtime();
      show('screen-login');
      return;
    }
    show('screen-loading');
    try {
      const pending = localStorage.getItem(LS_PENDING_JOIN);
      if (pending) {
        localStorage.removeItem(LS_PENDING_JOIN);
        try {
          const { data, error } = await sb.rpc('join_household', { p_code: pending });
          if (error) throw error;
          localStorage.setItem(LS_HOUSEHOLD, data.id);
          toast(`Te has unido a ${data.name}`);
        } catch (e) { fail(e, 'No se pudo usar el enlace de invitación.'); }
      }
      await loadHouseholds();
      if (!state.household) { show('screen-household'); return; }
      await openHousehold();
    } catch (e) {
      fail(e);
      show('screen-household');
    }
  }

  // Login: paso 1, pedir código
  $('form-email').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const form = ev.currentTarget;
    const email = $('login-email').value.trim();
    busy(form, true);
    try {
      const { error } = await sb.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: true }
      });
      if (error) throw error;
      $('login-email-shown').textContent = email;
      $('form-email').hidden = true;
      $('form-code').hidden = false;
      $('login-code').focus();
    } catch (e) {
      if (e && e.status === 429) toast('Has pedido demasiados códigos. Espera un minuto.', true);
      else fail(e, 'No se pudo enviar el email.');
    } finally { busy(form, false); }
  });

  // Login: paso 2, escribir código (funciona también dentro de la app instalada en iPhone)
  $('form-code').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const form = ev.currentTarget;
    busy(form, true);
    try {
      const { error } = await sb.auth.verifyOtp({
        email: $('login-email').value.trim(),
        token: $('login-code').value.trim(),
        type: 'email'
      });
      if (error) throw error;
    } catch (e) {
      fail(e, 'Código incorrecto o caducado.');
    } finally { busy(form, false); }
  });

  $('btn-change-email').addEventListener('click', () => {
    $('form-code').hidden = true;
    $('form-email').hidden = false;
    $('login-code').value = '';
  });

  for (const b of document.querySelectorAll('.js-logout')) {
    b.addEventListener('click', async () => {
      closeDialogs();
      stopRealtime();
      await sb.auth.signOut();
    });
  }

  // ------------------------------------------------------------------
  // Hogares
  // ------------------------------------------------------------------

  async function loadHouseholds() {
    const { data, error } = await sb
      .from('household_members')
      .select('role, joined_at, households (id, name, invite_code)')
      .eq('user_id', state.user.id)
      .order('joined_at');
    if (error) throw error;
    state.households = data
      .filter((r) => r.households)
      .map((r) => ({ ...r.households, role: r.role }));
    const saved = localStorage.getItem(LS_HOUSEHOLD);
    state.household = state.households.find((h) => h.id === saved) || state.households[0] || null;
  }

  $('form-create-household').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const form = ev.currentTarget;
    busy(form, true);
    try {
      const { data, error } = await sb.rpc('create_household', { p_name: $('household-name').value.trim() });
      if (error) throw error;
      localStorage.setItem(LS_HOUSEHOLD, data.id);
      form.reset();
      await route();
    } catch (e) { fail(e); } finally { busy(form, false); }
  });

  $('form-join-household').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const form = ev.currentTarget;
    busy(form, true);
    try {
      const { data, error } = await sb.rpc('join_household', { p_code: $('join-code').value });
      if (error) throw error;
      localStorage.setItem(LS_HOUSEHOLD, data.id);
      form.reset();
      toast(`Te has unido a ${data.name}`);
      await route();
    } catch (e) { fail(e); } finally { busy(form, false); }
  });

  async function openHousehold() {
    const h = state.household;
    localStorage.setItem(LS_HOUSEHOLD, h.id);
    state.isOwner = h.role === 'owner';
    $('household-title').textContent = h.name;
    document.title = `Nevera · ${h.name}`;
    show('screen-app');
    setView(state.view);
    await loadProducts();
    startRealtime();
  }

  // ------------------------------------------------------------------
  // Productos
  // ------------------------------------------------------------------

  async function loadProducts() {
    if (!state.household) return;
    const { data, error } = await sb
      .from('products')
      .select('id, name, quantity, expires_on, status, updated_at')
      .eq('household_id', state.household.id);
    if (error) { fail(error, 'No se pudieron cargar los productos.'); return; }
    state.products = data;
    render();
  }

  function sorted(view) {
    const items = state.products.filter((p) => p.status === view);
    if (view === 'home') {
      // Primero lo que caduca antes; sin fecha al final, por nombre.
      return items.sort((a, b) =>
        (a.expires_on || '9999-12-31').localeCompare(b.expires_on || '9999-12-31') ||
        a.name.localeCompare(b.name, 'es'));
    }
    return items.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }

  function render() {
    const home = state.products.filter((p) => p.status === 'home').length;
    const shop = state.products.length - home;
    $('count-home').textContent = home ? `(${home})` : '';
    $('count-shopping').textContent = shop ? `(${shop})` : '';

    const list = $('list');
    list.replaceChildren();
    for (const p of sorted(state.view)) list.append(renderItem(p));

    const empty = $('empty');
    empty.hidden = list.children.length > 0;
    empty.textContent = state.view === 'home'
      ? 'La nevera está vacía. Añade lo que tienes en casa.'
      : 'No hay nada en la lista de la compra.';
  }

  function renderItem(p) {
    const li = document.createElement('li');
    li.className = 'item';

    const main = document.createElement('button');
    main.type = 'button';
    main.className = 'main';
    main.setAttribute('aria-label', `Editar ${p.name}`);
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = p.quantity > 1 ? `${p.name} × ${p.quantity}` : p.name;
    main.append(name);
    if (p.status === 'home') {
      const meta = document.createElement('span');
      meta.className = 'meta';
      meta.append(expiryBadge(p.expires_on) || document.createTextNode('Sin fecha'));
      main.append(meta);
    }
    main.addEventListener('click', () => openEdit(p));
    li.append(main);

    const action = document.createElement('button');
    action.type = 'button';
    action.className = 'btn';
    if (p.status === 'home') {
      action.textContent = 'Se acabó';
      action.setAttribute('aria-label', `${p.name} se acabó: pasar a la compra`);
      action.addEventListener('click', () => moveToShopping(p));
    } else {
      action.textContent = 'Comprado';
      action.classList.add('primary');
      action.setAttribute('aria-label', `Marcar ${p.name} como comprado`);
      action.addEventListener('click', () => openBought(p));
    }
    li.append(action);
    return li;
  }

  async function updateProduct(id, patch) {
    const prev = state.products.find((p) => p.id === id);
    const backup = prev ? { ...prev } : null;
    if (prev) { Object.assign(prev, patch); render(); }
    const { error } = await sb.from('products').update(patch).eq('id', id);
    if (error) {
      if (prev) { Object.assign(prev, backup); render(); }
      fail(error, 'No se pudo guardar el cambio.');
      return false;
    }
    return true;
  }

  async function moveToShopping(p) {
    if (await updateProduct(p.id, { status: 'shopping', expires_on: null })) {
      toast(`${p.name} → lista de la compra`);
    }
  }

  $('form-add').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const form = ev.currentTarget;
    const name = $('add-name').value.trim();
    if (!name) return;
    const qty = Math.min(999, Math.max(1, parseInt($('add-qty').value, 10) || 1));
    const row = {
      household_id: state.household.id,
      name,
      quantity: qty,
      status: state.view,
      expires_on: state.view === 'home' && $('add-date').value ? $('add-date').value : null
    };
    busy(form, true);
    try {
      const { data, error } = await sb.from('products').insert(row)
        .select('id, name, quantity, expires_on, status, updated_at').single();
      if (error) throw error;
      if (!state.products.some((p) => p.id === data.id)) state.products.push(data);
      render();
      form.reset();
      $('add-qty').value = 1;
      $('add-name').focus();
    } catch (e) { fail(e, 'No se pudo añadir.'); } finally { busy(form, false); }
  });

  // Pestañas
  function setView(view) {
    state.view = view;
    for (const t of document.querySelectorAll('.tabs [role="tab"]')) {
      t.setAttribute('aria-selected', String(t.dataset.view === view));
    }
    $('add-date').hidden = view !== 'home';
    $('form-add').classList.toggle('no-date', view !== 'home');
    $('add-name').placeholder = view === 'home' ? 'Añadir a la nevera…' : 'Añadir a la compra…';
    render();
  }
  for (const t of document.querySelectorAll('.tabs [role="tab"]')) {
    t.addEventListener('click', () => setView(t.dataset.view));
  }

  // ------------------------------------------------------------------
  // Diálogos
  // ------------------------------------------------------------------

  function closeDialogs() {
    for (const d of document.querySelectorAll('dialog[open]')) d.close();
  }
  for (const b of document.querySelectorAll('.js-close')) {
    b.addEventListener('click', () => b.closest('dialog').close());
  }

  function openEdit(p) {
    state.editing = p;
    $('edit-name').value = p.name;
    $('edit-qty').value = p.quantity;
    $('edit-date').value = p.expires_on || '';
    $('dlg-edit').showModal();
  }

  $('form-edit').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const p = state.editing;
    if (!p) return;
    const patch = {
      name: $('edit-name').value.trim(),
      quantity: Math.min(999, Math.max(1, parseInt($('edit-qty').value, 10) || 1)),
      expires_on: $('edit-date').value || null
    };
    if (!patch.name) return;
    $('dlg-edit').close();
    await updateProduct(p.id, patch);
  });

  $('btn-delete').addEventListener('click', async () => {
    const p = state.editing;
    if (!p) return;
    $('dlg-edit').close();
    const idx = state.products.findIndex((x) => x.id === p.id);
    if (idx >= 0) { state.products.splice(idx, 1); render(); }
    const { error } = await sb.from('products').delete().eq('id', p.id);
    if (error) { state.products.push(p); render(); fail(error, 'No se pudo borrar.'); return; }
    toast(`${p.name} borrado`);
  });

  function openBought(p) {
    state.buying = p;
    $('bought-title').textContent = `Comprado: ${p.name}`;
    $('bought-date').value = '';
    $('dlg-bought').showModal();
  }

  async function markBought(expires) {
    const p = state.buying;
    if (!p) return;
    $('dlg-bought').close();
    if (await updateProduct(p.id, { status: 'home', expires_on: expires })) {
      toast(`${p.name} → nevera`);
    }
  }
  for (const chip of document.querySelectorAll('#dlg-bought [data-days]')) {
    chip.addEventListener('click', () => markBought(addDays(Number(chip.dataset.days))));
  }
  $('btn-bought-nodate').addEventListener('click', () => markBought(null));
  $('form-bought').addEventListener('submit', (ev) => {
    ev.preventDefault();
    markBought($('bought-date').value || null);
  });

  // Ajustes
  $('btn-settings').addEventListener('click', () => {
    const h = state.household;
    $('invite-code').textContent = h.invite_code.replace(/(.{4})(?=.)/g, '$1-');
    $('btn-regen').hidden = !state.isOwner;
    $('user-email').textContent = `Sesión: ${state.user.email}`;
    const sel = $('household-select');
    sel.replaceChildren(...state.households.map((x) => {
      const o = document.createElement('option');
      o.value = x.id; o.textContent = x.name; o.selected = x.id === h.id;
      return o;
    }));
    $('household-switch').hidden = state.households.length < 2;
    refreshPushStatus();
    $('dlg-settings').showModal();
  });

  $('household-select').addEventListener('change', async (ev) => {
    const h = state.households.find((x) => x.id === ev.target.value);
    if (!h) return;
    stopRealtime();
    state.household = h;
    $('dlg-settings').close();
    await openHousehold();
  });

  function inviteLink() {
    return `${location.origin}${location.pathname}?join=${encodeURIComponent(state.household.invite_code)}`;
  }

  $('btn-share').addEventListener('click', async () => {
    const url = inviteLink();
    const text = `Únete a "${state.household.name}" en Nevera para compartir la nevera y la lista de la compra. Código: ${state.household.invite_code}`;
    try {
      if (navigator.share) { await navigator.share({ title: 'Nevera', text, url }); return; }
      await navigator.clipboard.writeText(`${text}\n${url}`);
      toast('Enlace copiado');
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      toast('No se pudo compartir. Copia el código a mano.', true);
    }
  });

  $('btn-regen').addEventListener('click', async () => {
    const { data, error } = await sb.rpc('regenerate_invite_code', { p_household: state.household.id });
    if (error) return fail(error);
    state.household.invite_code = data;
    $('invite-code').textContent = data.replace(/(.{4})(?=.)/g, '$1-');
    toast('Código cambiado. El anterior ya no sirve.');
  });

  $('btn-new-household').addEventListener('click', () => {
    $('dlg-settings').close();
    stopRealtime();
    show('screen-household');
  });

  $('btn-leave').addEventListener('click', async () => {
    // Confirmación en la propia interfaz: el botón cambia de texto y pide un segundo toque.
    const btn = $('btn-leave');
    if (btn.dataset.confirm !== '1') {
      btn.dataset.confirm = '1';
      btn.textContent = 'Toca otra vez para salir';
      setTimeout(() => { btn.dataset.confirm = ''; btn.textContent = 'Salir de este hogar'; }, 4000);
      return;
    }
    btn.dataset.confirm = '';
    btn.textContent = 'Salir de este hogar';
    const { error } = await sb.from('household_members')
      .delete().eq('household_id', state.household.id).eq('user_id', state.user.id);
    if (error) return fail(error);
    $('dlg-settings').close();
    stopRealtime();
    localStorage.removeItem(LS_HOUSEHOLD);
    await route();
  });

  // ------------------------------------------------------------------
  // Tiempo real: cambios de otros miembros del hogar
  // ------------------------------------------------------------------

  let reloadTimer;
  function scheduleReload() {
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(loadProducts, 250);
  }

  function startRealtime() {
    stopRealtime();
    state.channel = sb.channel(`products:${state.household.id}`)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'products', filter: `household_id=eq.${state.household.id}` },
        scheduleReload)
      .subscribe();
  }
  function stopRealtime() {
    if (state.channel) { sb.removeChannel(state.channel); state.channel = null; }
  }

  // Al volver a la app, refrescar por si el tiempo real se cortó en segundo plano.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.household && !$('screen-app').hidden) {
      loadProducts();
    }
  });

  // ------------------------------------------------------------------
  // Avisos push
  // ------------------------------------------------------------------

  const isStandalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

  async function refreshPushStatus() {
    const status = $('push-status');
    const btn = $('btn-push');
    btn.hidden = false;
    if (!pushSupported()) {
      btn.hidden = true;
      status.textContent = isIOS() && !isStandalone()
        ? 'En iPhone: pulsa Compartir → "Añadir a pantalla de inicio", abre la app desde el icono y activa aquí los avisos.'
        : 'Este navegador no admite avisos.';
      return;
    }
    if (Notification.permission === 'denied') {
      btn.hidden = true;
      status.textContent = 'Los avisos están bloqueados. Actívalos en los ajustes del navegador para esta web.';
      return;
    }
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = reg && await reg.pushManager.getSubscription();
    status.textContent = sub && Notification.permission === 'granted'
      ? 'Activados. Cada mañana te avisamos de lo que está a punto de caducar.'
      : 'Recibe un aviso cada mañana con lo que está a punto de caducar.';
    btn.textContent = sub ? 'Volver a registrar este dispositivo' : 'Activar avisos en este dispositivo';
  }

  function urlB64ToUint8Array(s) {
    const pad = '='.repeat((4 - (s.length % 4)) % 4);
    const raw = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(raw, (c) => c.charCodeAt(0));
  }

  $('btn-push').addEventListener('click', async () => {
    const btn = $('btn-push');
    btn.disabled = true;
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { toast('Sin permiso no podemos avisarte.', true); return; }
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      // Si la suscripción se creó con otra clave VAPID (p. ej. la de la versión de prueba), rehacerla.
      if (sub && sub.options && sub.options.applicationServerKey) {
        const current = new Uint8Array(sub.options.applicationServerKey);
        const wanted = urlB64ToUint8Array(cfg.VAPID_PUBLIC);
        if (current.length !== wanted.length || current.some((v, i) => v !== wanted[i])) {
          await sub.unsubscribe();
          sub = null;
        }
      }
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlB64ToUint8Array(cfg.VAPID_PUBLIC)
        });
      }
      const j = sub.toJSON();
      const { error } = await sb.rpc('register_push_device', {
        p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth
      });
      if (error) throw error;
      toast('Avisos activados en este dispositivo');
    } catch (e) {
      fail(e, 'No se pudieron activar los avisos.');
    } finally {
      btn.disabled = false;
      refreshPushStatus();
    }
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch((e) => console.error('SW', e));
  }
})();
