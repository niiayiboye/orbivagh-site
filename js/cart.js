/* ================================================================
   ORBIVA – CART & WISHLIST
================================================================ */

/* ── State ── */
let cart = JSON.parse(localStorage.getItem('obv_cart') || '[]');
let wishlist = JSON.parse(localStorage.getItem('obv_wishlist') || '[]');

/* ── Persist ── */
function saveCart() { localStorage.setItem('obv_cart', JSON.stringify(cart)); }
function saveWishlist() { localStorage.setItem('obv_wishlist', JSON.stringify(wishlist)); }

/* ── Format price ── */
function fmt(n) { return 'GH₵ ' + n.toLocaleString('en-GH', { minimumFractionDigits: 0, maximumFractionDigits: 0 }); }

/* ══════════════════════════════════════════
   CART
══════════════════════════════════════════ */
function addToCart(productId, quantity = 1) {
  const product = PRODUCTS.find(p => p.id === productId);
  if (!product) return;

  const existing = cart.find(i => i.id === productId);
  if (existing) {
    existing.qty = Math.min(existing.qty + quantity, 10);
  } else {
    cart.push({ id: product.id, name: product.name, brand: product.brand, icon: product.icon, image: (product.images && product.images[0]) || null, price: product.price, qty: quantity });
  }
  saveCart();
  updateCartUI();
  // Pages that define obvAddedPanel (the deals landing page) show a
  // "Checkout now / Keep browsing" sheet instead of the toast.
  if (typeof window.obvAddedPanel === 'function') {
    window.obvAddedPanel(product);
    return;
  }
  showToast('success', 'Added to Cart', `${product.name} has been added to your cart.`, 'fas fa-shopping-cart');
  showCartConfirmFloat(product.name);
  try { obvLeadPrompt(); } catch (e) {}
}

function removeFromCart(productId) {
  cart = cart.filter(i => i.id !== productId);
  saveCart();
  updateCartUI();
}

function updateCartQty(productId, delta) {
  const item = cart.find(i => i.id === productId);
  if (!item) return;
  item.qty = Math.max(1, Math.min(item.qty + delta, 10));
  if (item.qty === 0) { removeFromCart(productId); return; }
  saveCart();
  updateCartUI();
}

function clearCart() {
  cart = [];
  saveCart();
  updateCartUI();
}

function getCartTotal() {
  return cart.reduce((sum, i) => sum + i.price * i.qty, 0);
}

function getCartCount() {
  return cart.reduce((sum, i) => sum + i.qty, 0);
}

function updateCartUI() {
  const count = getCartCount();
  const total = getCartTotal();

  // Badge counts — hide when zero
  document.querySelectorAll('#cartCount').forEach(el => {
    el.textContent = count;
    el.style.display = count > 0 ? 'flex' : 'none';
  });
  document.querySelectorAll('#cartItemCount').forEach(el => el.textContent = count);
  document.querySelectorAll('#cartTotalLabel').forEach(el => el.textContent = fmt(total));
  document.querySelectorAll('#cartSubtotal').forEach(el => el.textContent = fmt(total));
  document.querySelectorAll('#cartTotal').forEach(el => el.textContent = fmt(total));
  // Bottom nav badge
  document.querySelectorAll('#bnavCartCount').forEach(el => {
    el.textContent = count;
    el.style.display = count > 0 ? 'flex' : 'none';
  });

  const listEl = document.getElementById('cartItemsList');
  const emptyEl = document.getElementById('cartEmpty');
  const footerEl = document.getElementById('cartFooter');

  if (!listEl) return;

  if (cart.length === 0) {
    emptyEl.style.display = 'flex';
    listEl.innerHTML = '';
    if (footerEl) footerEl.style.display = 'none';
  } else {
    emptyEl.style.display = 'none';
    if (footerEl) footerEl.style.display = 'flex';
    listEl.innerHTML = cart.map(item => `
      <li class="cart-item" data-id="${item.id}">
        <div class="cart-item-img">${item.image ? `<img src="${item.image}" alt="${item.name}" style="width:100%;height:100%;object-fit:contain;padding:4px;border-radius:6px" onerror="this.onerror=null;this.parentNode.innerHTML='${item.icon}'">` : item.icon}</div>
        <div class="cart-item-info">
          <div class="cart-item-name">${item.name}</div>
          <div class="cart-item-brand">${item.brand}</div>
          <div class="cart-item-price">${fmt(item.price)}</div>
          <div class="cart-item-qty">
            <button class="qty-btn" onclick="updateCartQty('${item.id}', -1)">−</button>
            <span class="qty-num">${item.qty}</span>
            <button class="qty-btn" onclick="updateCartQty('${item.id}', 1)">+</button>
            <span style="margin-left:auto;font-size:13px;font-weight:700;color:var(--primary)">${fmt(item.price * item.qty)}</span>
          </div>
        </div>
        <button class="cart-item-remove" onclick="removeFromCart('${item.id}')" title="Remove"><i class="fas fa-times"></i></button>
      </li>
    `).join('');
  }
}

/* ── Floating confirm ── */
function showCartConfirmFloat(name) {
  let el = document.querySelector('.cart-confirm-float');
  if (!el) {
    el = document.createElement('div');
    el.className = 'cart-confirm-float';
    document.body.appendChild(el);
  }
  el.innerHTML = `<i class="fas fa-check-circle"></i> <span>Added: ${name.substring(0, 28)}${name.length > 28 ? '…' : ''}</span>`;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), 2200);
}

/* ══════════════════════════════════════════
   WISHLIST
══════════════════════════════════════════ */
function toggleWishlist(productId) {
  const product = PRODUCTS.find(p => p.id === productId);
  if (!product) return;

  const idx = wishlist.findIndex(i => i.id === productId);
  if (idx >= 0) {
    wishlist.splice(idx, 1);
    showToast('warning', 'Removed from Wishlist', `${product.name} removed.`, 'fas fa-heart-broken');
  } else {
    wishlist.push({ id: product.id, name: product.name, brand: product.brand, icon: product.icon, image: (product.images && product.images[0]) || null, price: product.price, oldPrice: product.oldPrice });
    showToast('success', 'Added to Wishlist', `${product.name} saved to your wishlist.`, 'fas fa-heart');
  }
  saveWishlist();
  updateWishlistUI();
  // Refresh wishlist button states on cards
  updateWishlistButtons();
}

function isWishlisted(productId) {
  return wishlist.some(i => i.id === productId);
}

function updateWishlistUI() {
  const count = wishlist.length;
  document.querySelectorAll('#wishlistCount').forEach(el => {
    el.textContent = count;
    el.style.display = count > 0 ? 'flex' : 'none';
  });
  document.querySelectorAll('#wishlistItemCount').forEach(el => el.textContent = count);
  // Bottom nav badge
  document.querySelectorAll('#bnavWishCount').forEach(el => {
    el.textContent = count;
    el.style.display = count > 0 ? 'flex' : 'none';
  });

  const listEl = document.getElementById('wishlistItemsList');
  const emptyEl = document.getElementById('wishlistEmpty');
  if (!listEl) return;

  if (wishlist.length === 0) {
    emptyEl.style.display = 'flex';
    listEl.innerHTML = '';
  } else {
    emptyEl.style.display = 'none';
    listEl.innerHTML = wishlist.map(item => `
      <li class="cart-item" data-id="${item.id}">
        <div class="cart-item-img">${item.image ? `<img src="${item.image}" alt="${item.name}" style="width:100%;height:100%;object-fit:contain;padding:4px;border-radius:6px" onerror="this.onerror=null;this.parentNode.innerHTML='${item.icon}'">` : item.icon}</div>
        <div class="cart-item-info">
          <div class="cart-item-name">${item.name}</div>
          <div class="cart-item-brand">${item.brand}</div>
          <div class="cart-item-price">${fmt(item.price)}
            ${item.oldPrice ? `<span class="product-old-price" style="font-size:12px;margin-left:8px">${fmt(item.oldPrice)}</span>` : ''}
          </div>
          <div class="cart-item-qty" style="margin-top:8px">
            <button class="qty-btn" onclick="addToCart('${item.id}')" style="background:var(--primary);color:#fff;width:auto;padding:0 10px;border-radius:var(--radius-full)">
              <i class="fas fa-cart-plus"></i> Add to Cart
            </button>
            <button class="qty-btn" onclick="toggleWishlist('${item.id}')" style="color:var(--accent)" title="Remove from wishlist">
              <i class="fas fa-trash"></i>
            </button>
          </div>
        </div>
        <button class="cart-item-remove" onclick="toggleWishlist('${item.id}')" title="Remove"><i class="fas fa-times"></i></button>
      </li>
    `).join('');
  }
}

function updateWishlistButtons() {
  document.querySelectorAll('.prod-action-btn[data-wishlist]').forEach(btn => {
    const id = btn.getAttribute('data-wishlist');
    if (isWishlisted(id)) {
      btn.classList.add('wishlisted');
      btn.title = 'Remove from Wishlist';
    } else {
      btn.classList.remove('wishlisted');
      btn.title = 'Add to Wishlist';
    }
  });
}

/* ── Init cart & wishlist on page load ── */
document.addEventListener('DOMContentLoaded', () => {
  updateCartUI();
  updateWishlistUI();
});

/* Keep prices in the cart in step with the live catalog, so a Black Friday
   price stops applying the moment the promo ends (carts are saved on the
   visitor's phone with the price they had when the item was added). */
function obvRefreshCartPrices() {
  try {
    let changed = false;
    cart.forEach(i => {
      const p = (typeof PRODUCTS !== 'undefined' ? PRODUCTS : []).find(x => x.id === i.id);
      if (p && Number(p.price) > 0 && Number(p.price) !== Number(i.price)) { i.price = p.price; changed = true; }
    });
    if (changed) { saveCart(); if (typeof updateCartUI === 'function') updateCartUI(); }
  } catch (e) {}
}

/* ── Cart lead box ─────────────────────────────────────────────────────────
   After someone adds an item, once per visit, ask (politely) for a WhatsApp
   number so we can follow up on that cart. Saved to the cart_leads table; the
   owner sees it in Admin → Analytics and gets a phone alert. Never shown on
   checkout pages, to the owner's own device, or again after it was answered. */
function obvLeadPrompt() {
  if (/checkout|confirmation|admin|requests/.test(location.pathname)) return;
  if (typeof obvAnalyticsOff === 'function' && obvAnalyticsOff()) return;
  try {
    if (sessionStorage.getItem('obv_lead_shown')) return;
    if (localStorage.getItem('obv_lead_done')) return;
    sessionStorage.setItem('obv_lead_shown', '1');
  } catch (e) { return; }
  setTimeout(() => {
    if (document.getElementById('obvLead') || !cart || !cart.length) return;
    if (!document.getElementById('obvLeadCss')) {
      const st = document.createElement('style'); st.id = 'obvLeadCss';
      st.textContent = '#obvLead{position:fixed;left:50%;bottom:84px;transform:translateX(-50%);width:min(380px,calc(100vw - 24px));background:#fff;border-radius:16px;box-shadow:0 12px 40px rgba(15,23,42,.28);padding:16px;z-index:9998;font-family:inherit;border:1px solid #e2e8f0}' +
        '#obvLead h4{margin:0 0 4px;font-size:15px;color:#0f172a}#obvLead p{margin:0 0 10px;font-size:13px;color:#475569;line-height:1.4}' +
        '#obvLead input{width:100%;box-sizing:border-box;padding:11px 12px;border:1px solid #cbd5e1;border-radius:10px;font-size:15px;margin-bottom:8px}' +
        '#obvLead .ol-go{width:100%;background:#16a34a;color:#fff;border:0;border-radius:10px;padding:12px;font-weight:700;font-size:15px;cursor:pointer}' +
        '#obvLead .ol-no{display:block;margin:8px auto 0;background:none;border:0;color:#64748b;font-size:12.5px;cursor:pointer}' +
        '#obvLead .ol-x{position:absolute;top:8px;right:12px;background:none;border:0;font-size:20px;color:#94a3b8;cursor:pointer}';
      document.head.appendChild(st);
    }
    const box = document.createElement('div'); box.id = 'obvLead'; box.setAttribute('role', 'dialog');
    box.innerHTML = '<button class="ol-x" aria-label="Close">\u00D7</button><h4>Get this on WhatsApp \uD83D\uDCAC</h4>' +
      '<p>Leave your WhatsApp number and we\u2019ll send the best price, delivery time and any discount for what\u2019s in your cart. Only about this cart \u2014 no spam.</p>' +
      '<input id="olName" placeholder="Your name (optional)" autocomplete="name"><input id="olPhone" type="tel" inputmode="tel" placeholder="WhatsApp number e.g. 055 123 4567" autocomplete="tel">' +
      '<button class="ol-go">Send me the details</button><button class="ol-no">No thanks</button>';
    document.body.appendChild(box);
    const close = (done) => { box.remove(); if (done) { try { localStorage.setItem('obv_lead_done', String(Date.now())); } catch (e) {} } };
    box.querySelector('.ol-x').onclick = () => close(false);
    box.querySelector('.ol-no').onclick = () => close(true);
    box.querySelector('.ol-go').onclick = async () => {
      const phone = (document.getElementById('olPhone').value || '').replace(/[^\d+]/g, '');
      const digits = phone.replace(/\D/g, '');
      if (!(digits.length === 10 && digits[0] === '0') && !(digits.length === 12 && digits.startsWith('233'))) {
        document.getElementById('olPhone').style.borderColor = '#dc2626';
        document.getElementById('olPhone').placeholder = 'Enter a valid Ghana number';
        return;
      }
      const btn = box.querySelector('.ol-go'); btn.disabled = true; btn.textContent = 'Sending\u2026';
      try {
        const items = cart.map(i => ({ id: i.id, name: i.name, qty: i.qty || 1, price: i.price }));
        const total = cart.reduce((n, i) => n + (Number(i.price) || 0) * (i.qty || 1), 0);
        const r = await fetch(SB_URL + '/rest/v1/cart_leads', { method: 'POST',
          headers: { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
          body: JSON.stringify({ phone: digits, name: (document.getElementById('olName').value || '').trim().slice(0, 80) || null, items, total }) });
        if (!r.ok) throw new Error('x');
        box.innerHTML = '<h4>Thank you \u2705</h4><p>We\u2019ll message you on WhatsApp shortly. You can also order anytime \u2014 pay on delivery.</p>';
        try { localStorage.setItem('obv_lead_done', String(Date.now())); } catch (e) {}
        try { if (typeof obvLogEvent === 'function') obvLogEvent('lead'); if (typeof obvGa === 'function') obvGa('generate_lead', { currency: 'GHS', value: total }); } catch (e) {}
        setTimeout(() => box.remove(), 3500);
      } catch (e) { btn.disabled = false; btn.textContent = 'Try again'; }
    };
  }, 2500);
}
