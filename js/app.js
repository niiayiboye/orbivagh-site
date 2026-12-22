/* ================================================================
   ORBIVA – MAIN APPLICATION
================================================================ */

/* ── Toast system ── */
// Normalizes any reasonable Ghana phone number format (with/without
// spaces, with/without the +233 country code, with/without a leading 0)
// into one consistent "0XX XXX XXXX" display format. Used so the number
// always looks the same regardless of exactly how it was typed into
// admin settings — avoiding a visible reformat-flash on page load.
function formatGhPhone(raw) {
  let digits = String(raw).replace(/\D/g, '');
  if (digits.startsWith('233')) digits = '0' + digits.slice(3);
  else if (!digits.startsWith('0')) digits = '0' + digits;
  if (digits.length === 10) {
    return digits.slice(0,3) + ' ' + digits.slice(3,6) + ' ' + digits.slice(6);
  }
  return raw; // unexpected format — leave as-is rather than mangling it
}

/* ── Product photo pop-up (used on combo bundles) ──
   Shows a bigger picture of one product right on the current page
   instead of navigating away — so a customer browsing a combo bundle
   never loses their place or gets confused about what they're buying. */
function openImageLightbox(src, caption) {
  const box = document.getElementById('imgLightbox');
  if (!box || !src) return;
  document.getElementById('imgLightboxImg').src = src;
  document.getElementById('imgLightboxImg').alt = caption || '';
  document.getElementById('imgLightboxCaption').textContent = caption || '';
  box.classList.add('open');
  document.body.style.overflow = 'hidden';
}
function closeImageLightbox() {
  const box = document.getElementById('imgLightbox');
  if (!box) return;
  box.classList.remove('open');
  document.body.style.overflow = '';
}
function showProductImageLightbox(id) {
  const p = (typeof PRODUCTS !== 'undefined' ? PRODUCTS : []).find(x => x.id === id);
  if (!p) return;
  openImageLightbox((p.images && p.images[0]) || '', p.name);
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeImageLightbox(); });

function showToast(type, title, msg, icon) {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const iconMap = { success: 'fas fa-check-circle', error: 'fas fa-exclamation-circle', warning: 'fas fa-exclamation-triangle', info: 'fas fa-info-circle' };
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.innerHTML = `
    <i class="${icon || iconMap[type]} toast-icon"></i>
    <div class="toast-info">
      <div class="toast-title">${title}</div>
      ${msg ? `<div class="toast-msg">${msg}</div>` : ''}
    </div>
    <button onclick="this.parentElement.remove()" style="color:var(--text-muted);font-size:13px;margin-left:8px">×</button>
  `;
  container.appendChild(toast);
  requestAnimationFrame(() => { requestAnimationFrame(() => toast.classList.add('show')); });
  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 400);
  }, 3500);
}

/* ── Apply admin product/brand edits from localStorage ── */
let _overridesApplied = false;
let _pristineCatalog = null;
/* Keys whose contents change what the catalog / menus / settings look like.
   Compared before and after the Supabase sync so pages only redraw when the
   fresh data really differs from what was cached on the visitor's device. */
const OBV_DATA_KEYS = ['obv_prod_edits','obv_prod_adds','obv_prod_dels','obv_brand_adds','obv_brand_dels',
  'obv_cat_adds','obv_cat_dels','obv_cat_edits','obv_settings','obv_combo_deals','obv_combo_page',
  'obv_flashSale','obv_blackFriday','obv_img_required','obv_freeDelivery','obv_branding','obv_promo_list','obv_bf_prices'];
function obvDataSnapshot() {
  try { return OBV_DATA_KEYS.map(k => localStorage.getItem(k) || '').join('\u0001'); } catch(e) { return ''; }
}
/* True when this device already has a saved copy of the store data from an
   earlier visit, so the page can draw correctly right away instead of
   waiting for the network and then changing. */
function obvHasCachedData() {
  try { return localStorage.getItem('obv_data_version') !== null && localStorage.getItem('obv_settings') !== null; } catch(e) { return false; }
}
function applyOverrides(force) {
  if (_overridesApplied && !force) return;
  // Keep an untouched copy of the base catalog so overrides can be applied
  // again from scratch if the sync brings newer data than the cached copy.
  try {
    if (!_pristineCatalog) {
      _pristineCatalog = { p: JSON.stringify(PRODUCTS), b: JSON.stringify(BRANDS), c: JSON.stringify(CATEGORIES) };
    } else if (force) {
      PRODUCTS.length = 0; PRODUCTS.push(...JSON.parse(_pristineCatalog.p));
      BRANDS.length = 0; BRANDS.push(...JSON.parse(_pristineCatalog.b));
      CATEGORIES.length = 0; CATEGORIES.push(...JSON.parse(_pristineCatalog.c));
    }
  } catch(e) {}
  _overridesApplied = true;
  // If data.js was redeployed with a new version, clear stale product
  // deletions/edits/adds — a full catalog rebuild means anything added
  // through the admin panel against the old catalog shouldn't silently
  // persist into the new one.
  try {
    const dv = typeof DATA_VERSION !== 'undefined' ? DATA_VERSION : '';
    if (dv && localStorage.getItem('obv_data_version') !== dv) {
      localStorage.removeItem('obv_prod_dels');
      localStorage.removeItem('obv_prod_edits');
      localStorage.removeItem('obv_prod_adds');
      localStorage.setItem('obv_data_version', dv);
    }
  } catch(e) {}
  try {
    const edits = JSON.parse(localStorage.getItem('obv_prod_edits') || '{}');
    const adds  = JSON.parse(localStorage.getItem('obv_prod_adds')  || '[]');
    const dels  = new Set(JSON.parse(localStorage.getItem('obv_prod_dels') || '[]'));
    for (let i = PRODUCTS.length - 1; i >= 0; i--) {
      if (dels.has(PRODUCTS[i].id)) { PRODUCTS.splice(i, 1); continue; }
      if (edits[PRODUCTS[i].id]) Object.assign(PRODUCTS[i], edits[PRODUCTS[i].id]);
    }
    // Edits need to apply to admin-added products too — previously they were
    // pushed in raw, so an edit made after adding a product never showed up.
    adds.forEach(p => {
      if (dels.has(p.id)) return;
      PRODUCTS.push(edits[p.id] ? Object.assign({}, p, edits[p.id]) : p);
    });
    // Timed Black Friday prices (key obv_bf_prices). They apply only while the
    // current time is inside [from, until) and simply stop applying afterwards,
    // so normal prices come back by themselves — nothing to switch off.
    try {
      const bf = JSON.parse(localStorage.getItem('obv_bf_prices') || 'null');
      if (bf && bf.items) {
        const nowMs = Date.now();
        if (nowMs >= Date.parse(bf.from || 0) && nowMs < Date.parse(bf.until)) {
          PRODUCTS.forEach(p => {
            const o = bf.items[p.id];
            if (!o) return;
            p.price = o.price; p.oldPrice = o.old; p.discount = o.disc; p.blackFriday = true;
          });
        }
      }
    } catch(e) {}
    const brandAdds = JSON.parse(localStorage.getItem('obv_brand_adds') || '[]');
    const brandDels = new Set(JSON.parse(localStorage.getItem('obv_brand_dels') || '[]'));
    for (let i = BRANDS.length - 1; i >= 0; i--) {
      if (brandDels.has(BRANDS[i].id)) BRANDS.splice(i, 1);
    }
    brandAdds.forEach(b => { if (!BRANDS.some(x => x.id === b.id)) BRANDS.push(b); });
    // Admin-added/removed/edited categories — mirrors the brand logic above so
    // categories created or edited in admin show up site-wide (nav, filters,
    // shop grid), including subcategories via each category's parentId.
    const catAdds = JSON.parse(localStorage.getItem('obv_cat_adds') || '[]');
    const catDels = new Set(JSON.parse(localStorage.getItem('obv_cat_dels') || '[]'));
    const catEdits = JSON.parse(localStorage.getItem('obv_cat_edits') || '{}');
    for (let i = CATEGORIES.length - 1; i >= 0; i--) {
      if (catDels.has(CATEGORIES[i].id)) { CATEGORIES.splice(i, 1); continue; }
      if (catEdits[CATEGORIES[i].id]) Object.assign(CATEGORIES[i], catEdits[CATEGORIES[i].id]);
    }
    catAdds.forEach(c => {
      if (catDels.has(c.id)) return;
      const merged = catEdits[c.id] ? Object.assign({}, c, catEdits[c.id]) : c;
      if (!CATEGORIES.some(x => x.id === c.id)) CATEGORIES.push(merged);
    });
  } catch(e) {}
  // Hide products without images (default ON; admin can turn off in Settings)
  if (localStorage.getItem('obv_img_required') !== 'off') {
    for (let i = PRODUCTS.length - 1; i >= 0; i--) {
      const imgs = PRODUCTS[i].images;
      // An array containing only blank/empty strings should count as "no
      // images" too — previously only an empty array was caught.
      if (!(imgs && imgs.some(u => u && u.trim()))) PRODUCTS.splice(i, 1);
    }
  }
  // Hide products explicitly marked "hidden" in admin — kept in the
  // catalog/database for reference, just not shown to customers anywhere
  // on the live site. Always enforced, no setting to turn this one off.
  for (let i = PRODUCTS.length - 1; i >= 0; i--) {
    if (PRODUCTS[i].hidden) PRODUCTS.splice(i, 1);
  }
  // SEARCH_INDEX is built from PRODUCTS/CATEGORIES/BRANDS once, when
  // data.js first loads — before any admin edits/adds/hides/deletes are
  // applied above. Left alone, it drifts out of sync in every direction: a
  // hidden or deleted product stays permanently findable (a dead end once
  // clicked), a newly admin-added product is never findable at all, and a
  // renamed product/category/brand stays searchable only under its old
  // name. Rebuilding it here from the final, fully-processed live data
  // keeps search exactly in sync with whatever's actually live.
  if (typeof SEARCH_INDEX !== 'undefined') {
    const productEntries = PRODUCTS.map(p => {
      const catName = (CATEGORIES.find(c => c.id === p.category) || {}).name || '';
      const searchText = [p.name, p.brand, catName, p.model, (p.tags || []).join(' '), (p.description || '').slice(0, 150)]
        .filter(Boolean).join(' ').toLowerCase();
      return { type: 'product', id: p.id, text: p.name, sub: p.brand, icon: p.icon, searchText };
    });
    const categoryEntries = CATEGORIES.map(c => ({ type: 'category', id: c.id, text: c.name, sub: c.count + ' products', icon: '📂', searchText: c.name.toLowerCase() }));
    const brandEntries = BRANDS.map(b => ({ type: 'brand', id: b.id, text: b.name, sub: b.products + ' products', icon: '🏷️', searchText: b.name.toLowerCase() }));
    SEARCH_INDEX.length = 0;
    SEARCH_INDEX.push(...productEntries, ...categoryEntries, ...brandEntries);
  }
  if (typeof obvRefreshCartPrices === 'function') obvRefreshCartPrices();
  applyStoreSettings();
}

/* Store phone/email/address/hours/WhatsApp from admin Settings. Safe to run
   more than once — also called early from cached settings so a second phone
   number doesn't pop in after the Supabase sync. */
function applyStoreSettings() {
  try {
    const s = JSON.parse(localStorage.getItem('obv_settings') || '{}');
    {
      // Two separate numbers (admin → Settings): one for CALLS, one for
      // WHATSAPP. Each falls back to its built-in default (see supabase.js).
      const cs = obvContactSettings();
      const callShown = formatGhPhone(cs.call), waShown = formatGhPhone(cs.wa);
      const telHref = 'tel:' + cs.call;
      const waBase = 'https://wa.me/' + obvIntlPhone(cs.wa);

      // Elements explicitly marked as the store's call number (e.g. footer).
      document.querySelectorAll('[data-store-phone]').forEach(el => {
        el.textContent = callShown;
        if (el.tagName === 'A') el.href = telHref;
      });
      // Elements explicitly marked as the store's WhatsApp number.
      document.querySelectorAll('[data-store-whatsapp]').forEach(el => {
        el.textContent = waShown;
        if (el.tagName === 'A') el.href = waBase;
      });
      // Plain click-to-call links elsewhere (e.g. the top bar). The floating
      // call button and "Call us" buttons keep their own labels.
      document.querySelectorAll('a[href^="tel:"]:not([data-store-phone]):not(.call-float):not(.keep-tel)').forEach(el => {
        el.href = telHref;
        Array.from(el.childNodes).filter(n => n.nodeType === 3 && n.textContent.trim()).forEach(n => { n.textContent = ' ' + callShown; });
      });
      // Every WhatsApp link — keeps any pre-filled message (?text=…).
      document.querySelectorAll('a.whatsapp-float, a[href*="wa.me"]').forEach(el => {
        let q = '';
        try { q = new URL(el.href, location.href).search; } catch(e) {}
        el.href = waBase + q;
      });
    }
    if (s.storeEmail) {
      const em = s.storeEmail;
      const mailHref = 'mailto:' + em;
      document.querySelectorAll('[data-store-email]').forEach(el => {
        el.textContent = em;
        if (el.tagName === 'A') el.href = mailHref; // link is clickable itself
      });
      document.querySelectorAll('a[href^="mailto:"]:not([data-store-email])').forEach(el => {
        el.href = mailHref;
        Array.from(el.childNodes).filter(n => n.nodeType === 3 && n.textContent.trim()).forEach(n => { n.textContent = ' ' + em; });
      });
    }
    if (s.storeAddress) {
      document.querySelectorAll('[data-store-address]').forEach(el => { el.textContent = s.storeAddress; });
    }
    if (s.hoursWeekday || s.hoursSunday) {
      const hoursHtml = [s.hoursWeekday, s.hoursSunday].filter(Boolean).join('<br>');
      document.querySelectorAll('[data-store-hours]').forEach(el => { el.innerHTML = hoursHtml; });
    }
    if (s.storeName) {
      document.querySelectorAll('[data-store-name]').forEach(el => el.textContent = s.storeName);
    }
  } catch(e) {}
}

/* ── Format description: each line becomes a bullet point ── */
function fmtDesc(desc, limit = 0) {
  if (!desc) return '';
  const lines = desc.split('\n').map(l => l.trim()).filter(Boolean);
  const shown = limit ? lines.slice(0, limit) : lines;
  if (shown.length === 0) return '';
  if (shown.length === 1) return `<p style="font-size:13px;color:var(--text-muted);line-height:1.6">${shown[0]}</p>`;
  return `<ul style="padding-left:16px;margin:0;font-size:13px;color:var(--text-muted);line-height:1.8">${shown.map(l => `<li>${l}</li>`).join('')}</ul>`;
}

/* ── Product card renderer ── */
const CAT_NAMES = { tv: 'Televisions', ac: 'Air Conditioners', fridge: 'Refrigerators', laundry: 'Washing Machines', kitchen: 'Kitchen Appliances', small: 'Small Appliances', phones: 'Phones', tablets: 'Tablets', commercial: 'Commercial Displays' };

function renderProductCard(product) {
  const discountStr = product.oldPrice ? `<span class="product-discount">-${product.discount}%</span>` : '';
  const oldPriceStr = product.oldPrice ? `<span class="product-old-price">${fmt(product.oldPrice)}</span>` : '';
  const badgeMap = { new: 'badge-new', sale: 'badge-sale', hot: 'badge-hot', best: 'badge-best', soldout: 'badge-soldout' };
  const badgeLabel = { new: 'New', sale: 'Sale', hot: 'Hot', best: 'Best Seller', soldout: 'Sold Out' };
  const badge = (product.badge && localStorage.getItem('obv_badges') === 'on') ? `<span class="badge-tag ${badgeMap[product.badge]}">${badgeLabel[product.badge]}</span>` : '';
  // Only ever shown when a real stock number has actually been entered in
  // admin — never fabricated, same principle as reviews never showing a
  // fake rating. Blank/untracked shows nothing at all.
  const hasStock = product.stockQty !== undefined && product.stockQty !== null;
  const outOfStock = hasStock && product.stockQty === 0;
  const stockBadge = hasStock
    ? (outOfStock
        ? `<span class="badge-tag badge-soldout">Out of Stock</span>`
        : (product.stockQty <= 5 ? `<span class="badge-tag badge-lowstock">Only ${product.stockQty} left!</span>` : ''))
    : '';
  // Black Friday flag: only while the Black November toggle is on.
  const bfBadge = (product.blackFriday && localStorage.getItem('obv_blackFriday') === 'on')
    ? `<span class="badge-tag badge-bf"><i class="fas fa-bolt"></i> BLACK FRIDAY</span>` : '';
  const bfStrip = bfBadge ? `<div class="bf-strip"><i class="fas fa-bolt"></i> BLACK FRIDAY DEAL <i class="fas fa-bolt"></i></div>` : '';
  const wishlisted = isWishlisted(product.id) ? ' wishlisted' : '';
  const catLabel = CAT_NAMES[product.category] || product.brand;
  const specTags = product.specs ? Object.values(product.specs).slice(0, 4).map(v =>
    `<span class="spec-tag">${v}</span>`).join('') : '';
  const brandLogo = (typeof BRANDS !== 'undefined' ? BRANDS.find(b => b.id === product.brandId) : null)?.logo;
  const brandBadge = brandLogo ? `<div class="product-brand-badge"><img src="${brandLogo}" alt="${product.brand}" onerror="this.parentElement.remove()"></div>` : '';
  // Real reviews only — never shown if reviews are off or this product
  // has no approved reviews yet, rather than a fake placeholder rating.
  const reviewStats = getProductReviewStats(product.id);
  const ratingHtml = reviewStats
    ? `<div class="product-rating"><span class="stars">${'★'.repeat(Math.round(reviewStats.avg))}${'☆'.repeat(5-Math.round(reviewStats.avg))}</span><span class="count">(${reviewStats.count})</span></div>`
    : '';

  return `
    <div class="product-card reveal${bfBadge ? ' bf-card' : ''}" data-tags="${product.tags.join(',')}" data-id="${product.id}" onclick="openProduct('${product.id}')">
      <div class="product-img-wrap${(product.images && product.images.length) ? ' img-loading' : ''}">
        ${(product.images && product.images.length) ? `<img src="${product.images[0]}" alt="${product.name}" class="product-img-photo" loading="lazy" onload="this.parentNode.classList.remove('img-loading')" onerror="this.onerror=null;this.parentNode.classList.remove('img-loading');this.parentNode.innerHTML='<div class=\\'product-img-icon\\'>${product.icon}</div>'">` : `<div class="product-img-icon">${product.icon}</div>`}
        <div class="product-badges">${bfBadge}${badge}${stockBadge}</div>
        ${bfStrip}
        ${brandBadge}
        <div class="product-actions">
          <button class="prod-action-btn${wishlisted}" data-wishlist="${product.id}" title="Add to Wishlist" onclick="event.stopPropagation();toggleWishlist('${product.id}')">
            <i class="fas fa-heart"></i>
          </button>
          <button class="prod-action-btn" title="Quick View" onclick="event.stopPropagation();openProduct('${product.id}')">
            <i class="fas fa-eye"></i>
          </button>
        </div>
      </div>
      <div class="product-info">
        <div class="product-cat-label">${catLabel}</div>
        <div class="product-name">${product.name}</div>
        ${ratingHtml}
        ${product.model ? `<div class="product-model">${product.model}</div>` : ''}
        ${product.description ? `<div class="product-desc">${fmtDesc(product.description, 3)}</div>` : ''}
        ${specTags ? `<div class="product-spec-tags">${specTags}</div>` : ''}
        <div class="product-price-row">
          <span class="product-price">${fmt(product.price)}</span>
          <div style="display:flex;align-items:center;gap:6px">${oldPriceStr}${discountStr}</div>
        </div>
        <button class="add-to-cart-btn" ${outOfStock ? 'disabled' : ''} onclick="event.stopPropagation();handleAddToCart(this,'${product.id}')">
          ${outOfStock ? 'Out of Stock' : '<i class="fas fa-shopping-cart"></i> Add to Cart'}
        </button>
      </div>
    </div>
  `;
}

/* ── Add to cart with button animation ── */
function handleAddToCart(btn, productId) {
  addToCart(productId);
  btn.classList.add('added');
  const orig = btn.innerHTML;
  btn.innerHTML = '<i class="fas fa-check"></i> Added!';
  setTimeout(() => {
    btn.innerHTML = orig;
    btn.classList.remove('added');
  }, 1800);
  // Ripple
  const ripple = document.createElement('span');
  ripple.className = 'ripple-effect';
  btn.appendChild(ripple);
  setTimeout(() => ripple.remove(), 700);
}

/* ── Product Quick View / Detail ── */
function openProduct(productId) {
  showPageLoadingOverlay();
  window.location.href = 'product.html?id=' + productId;
}

// Lightweight full-screen loading indicator shown the instant a product is
// clicked from search (or anywhere else), so there's immediate visual
// feedback while the browser navigates — even though it's usually fast,
// clicking something and seeing nothing happen for a moment feels broken.
function showPageLoadingOverlay() {
  if (document.getElementById('pageLoadingOverlay')) return;
  const el = document.createElement('div');
  el.id = 'pageLoadingOverlay';
  el.style.cssText = 'position:fixed;inset:0;background:rgba(255,255,255,0.85);z-index:9999;display:flex;align-items:center;justify-content:center;';
  el.innerHTML = '<div style="width:38px;height:38px;border:3px solid #e2e8f0;border-top-color:var(--primary,#1d4ed8);border-radius:50%;animation:pageLoadSpin .7s linear infinite"></div>';
  if (!document.getElementById('pageLoadSpinStyle')) {
    const style = document.createElement('style');
    style.id = 'pageLoadSpinStyle';
    style.textContent = '@keyframes pageLoadSpin{to{transform:rotate(360deg)}}';
    document.head.appendChild(style);
  }
  document.body.appendChild(el);
}

// Mobile browsers often restore a page from memory (bfcache) on back/forward
// navigation instead of reloading it — snapshotting the DOM exactly as it
// was, including a loading spinner shown right before the user navigated
// away. Without this, that spinner stays stuck on screen forever after
// pressing back. `pageshow` fires on both fresh loads and bfcache restores;
// `event.persisted` tells them apart.
window.addEventListener('pageshow', function(event) {
  const overlay = document.getElementById('pageLoadingOverlay');
  if (overlay) overlay.remove();
});

function showProductModal(p) {
  // Remove existing
  document.getElementById('productModal')?.remove();

  const specsHtml = p.specs ? Object.entries(p.specs).map(([k, v]) =>
    `<tr><td>${k}</td><td>${v}</td></tr>`
  ).join('') : '';

  const modal = document.createElement('div');
  modal.id = 'productModal';
  modal.className = 'modal open';
  modal.style.zIndex = '1200';
  modal.innerHTML = `
    <div class="modal-box" style="overflow-y:auto">
      <button class="close-btn modal-close" style="position:absolute;top:16px;right:16px;z-index:10" onclick="this.closest('.modal').remove()"><i class="fas fa-times"></i></button>
      <div class="product-detail-layout">
        <div class="product-gallery">
          ${(() => {
            const imgs = (p.images && p.images.length) ? p.images : [];
            if (imgs.length) {
              const thumbs = imgs.map((src, i) =>
                `<div class="thumb ${i===0?'active':''}" data-idx="${i}" onclick="switchModalImg(this,'${src.replace(/'/g,"\\'").replace(/"/g,'&quot;')}','${p.name.replace(/'/g,"\\'").replace(/"/g,'&quot;')}')">
                  <img src="${src}" alt="${p.name}" style="width:100%;height:100%;object-fit:contain">
                </div>`
              ).join('');
              const arrows = imgs.length > 1 ? `
                <button class="gallery-arrow gallery-prev" onclick="stepModalImg(-1)" title="Previous"><i class="fas fa-chevron-left"></i></button>
                <button class="gallery-arrow gallery-next" onclick="stepModalImg(1)" title="Next"><i class="fas fa-chevron-right"></i></button>` : '';
              return `
                <div class="main-img main-img-zoomable" id="mainImgZoom" data-current="0" data-total="${imgs.length}">
                  <img id="modalMainImg" src="${imgs[0]}" alt="${p.name}" class="modal-img-photo"
                    onerror="this.onerror=null;this.closest('.main-img-zoomable').id='';this.closest('.main-img').classList.remove('main-img-zoomable');this.style.fontSize='80px';this.outerHTML='<span style=\\'font-size:80px\\'>${p.icon}</span>'">
                  ${arrows}
                </div>
                <div class="product-thumbs" id="modalThumbs">${thumbs}</div>`;
            } else {
              return `<div class="main-img" style="font-size:80px">${p.icon}</div>
                      <div class="product-thumbs">${[p.icon,p.icon,p.icon].map((ic,i)=>`<div class="thumb ${i===0?'active':''}">${ic}</div>`).join('')}</div>`;
            }
          })()}
        </div>
        <div class="product-detail-info">
          <div class="product-brand">${p.brand}</div>
          <div class="product-name" style="font-size:1.4rem;font-weight:800;color:var(--text-dark);margin-bottom:6px">${p.name}</div>
          ${p.model ? `<div style="font-size:12px;color:var(--text-muted);font-weight:500;margin-bottom:12px">SKU: <strong style="color:var(--text-body)">${p.model}</strong></div>` : ''}
          <div style="margin-bottom:20px">${fmtDesc(p.description)}</div>
          <div class="detail-price-row">
            <span class="detail-price">${fmt(p.price)}</span>
            ${p.oldPrice ? `<span class="detail-old-price">${fmt(p.oldPrice)}</span>` : ''}
            ${p.discount ? `<span class="detail-discount">-${p.discount}% OFF</span>` : ''}
          </div>
          <div class="qty-select-wrap">
            <span style="font-size:14px;font-weight:600;color:var(--text-dark)">Quantity:</span>
            <div class="qty-selector">
              <button onclick="const inp=this.nextSibling.nextSibling;inp.value=Math.max(1,parseInt(inp.value)-1)">−</button>
              <input type="number" value="1" min="1" max="10" id="modalQty" />
              <button onclick="const inp=this.previousSibling.previousSibling;inp.value=Math.min(10,parseInt(inp.value)+1)">+</button>
            </div>
          </div>
          <div class="detail-actions">
            <button class="btn-primary" onclick="addToCart('${p.id}',parseInt(document.getElementById('modalQty').value)||1);this.closest('.modal').remove()">
              <i class="fas fa-shopping-cart"></i> Add to Cart
            </button>
            <button class="btn-outline" onclick="toggleWishlist('${p.id}')">
              <i class="fas fa-heart"></i>
            </button>
          </div>
          ${specsHtml ? `
            <div style="border-top:1px solid var(--border);padding-top:20px">
              <h4 style="font-size:14px;font-weight:700;color:var(--text-dark);margin-bottom:12px">Specifications</h4>
              <table class="spec-table">${specsHtml}</table>
            </div>` : ''}
        </div>
      </div>
    </div>
  `;
  modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
  document.body.appendChild(modal);

  // Wire up tap-to-zoom after inserting into DOM
  const zoomEl = modal.querySelector('#mainImgZoom');
  if (zoomEl) {
    zoomEl.addEventListener('click', () => {
      const curIdx = parseInt(zoomEl.dataset.current) || 0;
      if (imgs.length) openLightbox(imgs, curIdx, p.name);
    });
  }
}

/* ── Modal gallery helpers ── */
function switchModalImg(thumb, src, name) {
  const mainImg = document.getElementById('modalMainImg');
  const zoomEl  = document.getElementById('mainImgZoom');
  if (mainImg) { mainImg.src = src; mainImg.alt = name.replace(/&quot;/g, '"'); }
  if (zoomEl)  { zoomEl.dataset.current = thumb.dataset.idx; }
  document.querySelectorAll('#modalThumbs .thumb').forEach(t => t.classList.remove('active'));
  thumb.classList.add('active');
}

function stepModalImg(dir) {
  const zoomEl = document.getElementById('mainImgZoom');
  const thumbs = [...document.querySelectorAll('#modalThumbs .thumb')];
  if (!zoomEl || !thumbs.length) return;
  let current = parseInt(zoomEl.dataset.current || 0);
  const total  = parseInt(zoomEl.dataset.total  || thumbs.length);
  current = (current + dir + total) % total;
  const target = thumbs[current];
  if (target) {
    const img = target.querySelector('img');
    switchModalImg(target, img ? img.src : '', img ? img.alt : '');
    target.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
  }
}

/* ── Image lightbox ── */
// Opens a full-screen image viewer. Accepts the full image list and a
// starting index so people can navigate between all of a product's photos
// — via swipe on mobile, arrow buttons/keys on desktop — without closing
// and reopening the lightbox each time.
function openLightbox(images, startIndex, name) {
  // Backward-compatible: allow the old single-image call signature too.
  if (typeof images === 'string') { name = startIndex; images = [images]; startIndex = 0; }
  images = (images || []).filter(Boolean);
  if (!images.length) return;
  let idx = Math.max(0, Math.min(startIndex || 0, images.length - 1));

  const lb = document.createElement('div');
  lb.className = 'lightbox';
  lb.innerHTML = `
    <div class="lightbox-backdrop"></div>
    <div class="lightbox-content">
      <div class="lightbox-img-wrap">
        <button class="lightbox-close" onclick="this.closest('.lightbox').remove()"><i class="fas fa-times"></i></button>
        ${images.length > 1 ? '<button class="lightbox-nav lightbox-prev"><i class="fas fa-chevron-left"></i></button>' : ''}
        <img src="${images[idx]}" alt="${name}" class="lightbox-img" onerror="this.src=''">
        ${images.length > 1 ? '<button class="lightbox-nav lightbox-next"><i class="fas fa-chevron-right"></i></button>' : ''}
      </div>
      <div class="lightbox-caption">${name}${images.length > 1 ? ` <span class="lightbox-counter">${idx + 1} / ${images.length}</span>` : ''}</div>
    </div>
  `;
  lb.querySelector('.lightbox-backdrop').addEventListener('click', () => lb.remove());
  document.body.appendChild(lb);
  requestAnimationFrame(() => lb.classList.add('open'));

  const imgEl = lb.querySelector('.lightbox-img');
  const captionEl = lb.querySelector('.lightbox-caption');

  function show(newIdx) {
    idx = (newIdx + images.length) % images.length; // wrap around both ends
    imgEl.src = images[idx];
    captionEl.innerHTML = `${name} <span class="lightbox-counter">${idx + 1} / ${images.length}</span>`;
  }

  if (images.length > 1) {
    lb.querySelector('.lightbox-prev').addEventListener('click', e => { e.stopPropagation(); show(idx - 1); });
    lb.querySelector('.lightbox-next').addEventListener('click', e => { e.stopPropagation(); show(idx + 1); });

    // Swipe left/right to navigate, same gesture people already expect
    // from every native photo viewer.
    let touchStartX = 0, touchStartY = 0;
    lb.addEventListener('touchstart', e => {
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
    }, { passive: true });
    lb.addEventListener('touchend', e => {
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      // Require a clearly horizontal swipe so vertical scroll/dismiss
      // gestures aren't accidentally read as prev/next.
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        show(dx < 0 ? idx + 1 : idx - 1);
      }
    }, { passive: true });

    // Arrow keys for desktop/keyboard users.
    const keyHandler = e => {
      if (e.key === 'ArrowLeft') show(idx - 1);
      else if (e.key === 'ArrowRight') show(idx + 1);
      else if (e.key === 'Escape') lb.remove();
    };
    document.addEventListener('keydown', keyHandler);
    // Clean up the listener once the lightbox is closed, however it closes.
    new MutationObserver((_, obs) => {
      if (!document.body.contains(lb)) { document.removeEventListener('keydown', keyHandler); obs.disconnect(); }
    }).observe(document.body, { childList: true });
  } else {
    document.addEventListener('keydown', function escOnly(e) {
      if (e.key === 'Escape') { lb.remove(); document.removeEventListener('keydown', escOnly); }
    });
  }
}

/* ════════════════════════════════════════
   RENDER SECTIONS
════════════════════════════════════════ */

/* Categories */

// Shared by shop.html and product.html — builds the category dropdown menu
// with subcategories nested (indented) under their parent category.
// Live count of visible products directly in a category — matches
// PRODUCTS exactly as already filtered (hidden, no-image, etc. excluded),
// so this is always accurate to what's actually on the site right now,
// unlike the static "count" field baked into each category at catalog
// build time, which never gets recalculated as products change.
function categoryProductCount(catId) {
  return PRODUCTS.filter(p => p.category === catId).length;
}
// Whether a top-level category should be shown at all — true if it has
// products directly, or any of its subcategories do (a category shouldn't
// vanish just because all its products moved into subcategories).
function categoryHasVisibleProducts(catId, cats) {
  if (categoryProductCount(catId) > 0) return true;
  return cats.filter(s => s.parentId === catId).some(s => categoryProductCount(s.id) > 0);
}

// Blends a #rrggbb color toward white by the given amount (0 = unchanged,
// 1 = pure white). Used so subcategories can automatically inherit a
// lighter tint of their parent category's color, instead of needing an
// independently picked color that can drift out of sync with it.
function lightenHex(hex, amount) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const mix = c => Math.round(c + (255 - c) * amount);
  return '#' + [mix(r), mix(g), mix(b)].map(c => c.toString(16).padStart(2, '0')).join('');
}
// Same idea, but for a full CSS background value — handles both a plain
// hex color and a gradient string (lightens every hex color found inside
// it, leaving the gradient's shape/angle intact).
function lightenBg(bg, amount) {
  if (!bg) return bg;
  return bg.replace(/#[0-9a-f]{6}/gi, hex => lightenHex(hex, amount));
}
// A subcategory's own stored color/bg is never used directly for display —
// this always derives it fresh from the parent's current color, so editing
// a parent category's color automatically keeps every subcategory under it
// in sync, rather than each one needing to be individually re-edited.
function subcategoryColors(sub, cats) {
  const parent = cats.find(c => c.id === sub.parentId);
  if (!parent) return { color: sub.color, bg: sub.bg };
  return { color: parent.color, bg: lightenBg(parent.bg, 0.55) };
}

// Real customer reviews only — never a fake/static rating. Returns null
// if reviews are disabled or this product has no approved reviews yet, so
// callers can simply skip showing anything rather than displaying a
// misleading placeholder.
function getProductReviewStats(productId) {
  if (localStorage.getItem('obv_reviews_enabled') !== 'on') return null;
  let reviews = [];
  try { reviews = JSON.parse(localStorage.getItem('obv_reviews') || '[]'); } catch(e) {}
  const approved = reviews.filter(r => r.productId === productId && r.status === 'approved');
  if (!approved.length) return null;
  const avg = approved.reduce((s, r) => s + r.rating, 0) / approved.length;
  return { avg: Math.round(avg * 10) / 10, count: approved.length };
}

// Shows up to 3 active combo deals on the homepage, each with real
// product images and the actual savings amount — hidden entirely if
// there are no active combos, same pattern as the flash sale section.
function renderComboPromoSection() {
  const section = document.getElementById('comboPromoSection');
  const grid = document.getElementById('comboPromoGrid');
  if (!section || !grid) return;

  let combos = [];
  try { combos = JSON.parse(localStorage.getItem('obv_combo_deals') || '[]'); } catch(e) {}
  combos = combos.filter(c => c.active !== false);

  const cards = combos.slice(0, 3).map(c => {
    const items = c.productIds.map(id => (typeof PRODUCTS !== 'undefined' ? PRODUCTS : []).find(p => p.id === id)).filter(Boolean);
    if (items.length < 2) return '';
    const individualTotal = items.reduce((s, p) => s + (p.oldPrice || p.price), 0);
    const savings = individualTotal - c.comboPrice;
    const imagesHtml = items.map((p, i) => {
      const inner = (p.images && p.images[0]) ? `<img src="${p.images[0]}" alt="${p.name}">` : `<div style="width:64px;height:64px;background:#eef2f7;border-radius:9px;display:flex;align-items:center;justify-content:center;color:#94a3b8"><i class="fas fa-box"></i></div>`;
      const link = `<button type="button" class="combo-promo-item-link" onclick="event.stopPropagation();showProductImageLightbox('${p.id}')" title="View ${p.name} photo">${inner}</button>`;
      return (i > 0 ? '<span class="combo-promo-plus">+</span>' : '') + link;
    }).join('');
    return `
      <div class="combo-promo-card">
        <div class="combo-promo-images">${imagesHtml}</div>
        <div class="combo-promo-body">
          <div class="combo-promo-title">${c.title}</div>
          <div class="combo-promo-price-row">
            <span class="combo-promo-price-now">GH₵ ${c.comboPrice.toLocaleString()}</span>
            <span class="combo-promo-price-was">GH₵ ${individualTotal.toLocaleString()}</span>
          </div>
          <span class="combo-promo-save">Save GH₵ ${savings.toLocaleString()}</span>
          <button class="combo-promo-btn" onclick="location.href='combo-deals.html?id=${c.id}'">View Bundle</button>
        </div>
      </div>`;
  }).filter(Boolean);

  if (!cards.length) { section.style.display = 'none'; return; }
  grid.innerHTML = cards.join('');
  section.style.display = '';
}

function buildCategoryDropdownHtml(cats) {
  const topLevel = cats.filter(c => !c.parentId && categoryHasVisibleProducts(c.id, cats));
  const itemHtml = (c, isSub) => {
    const colors = isSub ? subcategoryColors(c, cats) : c;
    return `
    <li class="${isSub ? 'dd-sub' : ''}">
      <a href="shop.html?cat=${c.id}">
        <span class="dd-icon" style="background:${colors.bg};color:${colors.color}"><i class="${c.icon}"></i></span>
        ${c.name}
      </a>
    </li>`;
  };
  let html = '';
  topLevel.forEach(c => {
    html += itemHtml(c, false);
    cats.filter(s => s.parentId === c.id && categoryProductCount(s.id) > 0).forEach(s => { html += itemHtml(s, true); });
  });
  return html;
}

// Full-width "mega menu" version of the category browser — each top-level
// category becomes its own column, with subcategories (once any exist)
// listed underneath. Columns with no subcategories yet just show the
// category link on its own, so this fills in automatically the moment
// subcategories get added in admin — nothing here needs updating by hand.
function buildCategoryMegaMenuHtml(cats) {
  const topLevel = cats.filter(c => !c.parentId && categoryHasVisibleProducts(c.id, cats));
  return topLevel.map(c => {
    const subs = cats.filter(s => s.parentId === c.id && categoryProductCount(s.id) > 0);
    const subsHtml = subs.map(s => `<li><a href="shop.html?cat=${s.id}">${s.name}</a></li>`).join('');
    return `
      <div class="mega-col">
        <a href="shop.html?cat=${c.id}" class="mega-col-head">${c.name}</a>
        ${subs.length ? `<ul>${subsHtml}</ul>` : ''}
      </div>`;
  }).join('');
}

// Mobile category drawer — quick category browsing from the bottom nav
function openCategoryDrawer() {
  const list = document.getElementById('catDrawerList');
  if (list) {
    const cats = typeof CATEGORIES !== 'undefined' ? CATEGORIES : [];
    const topLevel = cats.filter(c => !c.parentId && categoryHasVisibleProducts(c.id, cats));
    let html = '';
    topLevel.forEach(c => {
      const subs = cats.filter(s => s.parentId === c.id && categoryProductCount(s.id) > 0);
      const catLink = `<a href="shop.html?cat=${c.id}" class="cat-drawer-item">
        <span class="cat-drawer-icon" style="background:${c.bg};color:${c.color}"><i class="${c.icon}"></i></span>
        ${c.name}
      </a>`;
      if (!subs.length) {
        // No subcategories — nothing to expand, just a plain link like before.
        html += catLink;
        return;
      }
      const subsHtml = subs.map(s => {
        const colors = subcategoryColors(s, cats);
        return `<a href="shop.html?cat=${s.id}" class="cat-drawer-item sub">
          <span class="cat-drawer-icon" style="background:${colors.bg};color:${colors.color}"><i class="${s.icon}"></i></span>
          ${s.name}
        </a>`;
      }).join('');
      // Collapsed by default — tapping the category name still goes
      // straight to that category's products; the chevron is a separate
      // tap target just for revealing/hiding the subcategory list.
      html += `<div class="cat-drawer-group">
        <div class="cat-drawer-row">
          ${catLink}
          <button class="cat-drawer-toggle" onclick="toggleCatDrawerGroup(this)"><i class="fas fa-chevron-down"></i></button>
        </div>
        <div class="cat-drawer-subs">${subsHtml}</div>
      </div>`;
    });
    list.innerHTML = html || '<p style="padding:16px;color:var(--text-muted);font-size:13px">No categories yet.</p>';
  }
  document.getElementById('catDrawerBackdrop')?.classList.add('open');
  document.getElementById('catDrawer')?.classList.add('open');
}
function toggleCatDrawerGroup(btn) {
  btn.classList.toggle('open');
  btn.closest('.cat-drawer-row').nextElementSibling.classList.toggle('open');
}
function closeCategoryDrawer() {
  document.getElementById('catDrawerBackdrop')?.classList.remove('open');
  document.getElementById('catDrawer')?.classList.remove('open');
}

// Renders admin-managed FAQs on the contact page. If none have been added
// yet, the page's own default FAQ items (already in the HTML) stay as-is —
// nothing gets wiped out just because the admin hasn't touched this yet.
function renderFaqs() {
  const list = document.getElementById('faqList');
  if (!list) return;
  const faqs = JSON.parse(localStorage.getItem('obv_faqs') || '[]');
  if (!faqs.length) return;
  list.innerHTML = faqs.map(f => `
    <details class="faq-accordion" style="border:1px solid var(--border-light);border-radius:var(--radius-md);overflow:hidden">
      <summary style="padding:13px 16px;font-size:13.5px;font-weight:600;color:var(--text-dark);cursor:pointer;list-style:none;display:flex;justify-content:space-between;align-items:center">
        ${f.question} <i class="fas fa-chevron-down" style="color:var(--text-muted);font-size:12px"></i>
      </summary>
      <p style="padding:0 16px 14px;font-size:13px;color:var(--text-muted);line-height:1.6">${f.answer}</p>
    </details>`).join('');
}

function renderCategories() {
  const grid = document.getElementById('categoriesGrid');
  if (!grid) return;
  // Homepage promo tiles stay top-level only — subcategories are still fully
  // browsable via the nav dropdown and shop page filters, just not as their
  // own big tile here, to keep this grid from getting cluttered.
  grid.innerHTML = CATEGORIES.filter(c => !c.parentId && categoryHasVisibleProducts(c.id, CATEGORIES)).map(c => {
    return `<div class="category-card" onclick="window.location='shop.html?cat=${c.id}'">
      <div class="cat-icon" style="background:${c.bg};color:${c.color}"><i class="${c.icon}"></i></div>
      <div class="cat-name">${c.name}</div>
    </div>`;
  }).join('');
}

/* Flash Sale */
function renderFlashProducts() {
  const grid = document.getElementById('flashProducts');
  if (!grid) return;
  // Use admin-selected products if available, else fall back to data.js defaults
  let flashList = FLASH_PRODUCTS;
  try {
    const custom = JSON.parse(localStorage.getItem('obv_flash_prods') || 'null');
    if (custom && custom.length) flashList = custom;
  } catch(e) {}
  grid.innerHTML = flashList.map(fp => {
    const p = PRODUCTS.find(x => x.id === fp.id);
    if (!p) return '';
    const imgHtml = p.images && p.images.length
      ? `<img src="${p.images[0]}" alt="${p.name}" class="flash-product-img" loading="lazy" onerror="this.onerror=null;this.parentNode.innerHTML='<div class=\\'flash-product-icon\\'>${p.icon}</div>'">`
      : `<div class="flash-product-icon">${p.icon}</div>`;
    const soldPct = Math.floor(Math.random() * 40 + 20);
    return `
    <div class="flash-product-card" onclick="openProduct('${p.id}')">
      ${imgHtml}
      <div class="flash-product-name">${p.name}</div>
      <div class="flash-product-price">${fmt(p.price)}</div>
      <div class="flash-product-old">${fmt(p.oldPrice || p.price)}</div>
      <div class="flash-save">Save ${fp.discount}%</div>
      <div class="flash-progress">
        <div class="flash-progress-bar"><div class="flash-progress-fill" style="width:${soldPct}%"></div></div>
        <div class="flash-sold">${soldPct}% sold</div>
      </div>
    </div>`;
  }).join('');
}

/* Featured Products */
let visibleCount = 8;
let activeFilter = 'all';
let shuffledAll = null;

function renderFeaturedProducts(filter = 'all', append = false) {
  const grid = document.getElementById('featuredGrid');
  if (!grid) return;
  activeFilter = filter;

  let filtered;
  if (filter === 'all') {
    if (!shuffledAll) {
      shuffledAll = [...PRODUCTS];
      for (let i = shuffledAll.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffledAll[i], shuffledAll[j]] = [shuffledAll[j], shuffledAll[i]];
      }
    }
    filtered = shuffledAll;
  } else {
    shuffledAll = null;
    filtered = PRODUCTS.filter(p => p.tags.includes(filter));
  }

  const showing = filtered.slice(0, append ? visibleCount : 8);
  if (!append) visibleCount = 8;

  grid.innerHTML = showing.map(p => renderProductCard(p)).join('');
  updateWishlistButtons();
  triggerReveal();

  const lmBtn = document.getElementById('loadMoreBtn');
  if (lmBtn) {
    lmBtn.style.display = filtered.length > showing.length ? 'inline-flex' : 'none';
  }
}

function loadMore() {
  visibleCount += 4;
  const grid = document.getElementById('featuredGrid');
  if (!grid) return;

  const filtered = (activeFilter === 'all')
    ? (shuffledAll || PRODUCTS)
    : PRODUCTS.filter(p => p.tags.includes(activeFilter));

  const showing = filtered.slice(0, visibleCount);
  grid.innerHTML = showing.map(p => renderProductCard(p)).join('');
  updateWishlistButtons();
  triggerReveal();

  const lmBtn = document.getElementById('loadMoreBtn');
  if (lmBtn) {
    lmBtn.style.display = filtered.length > showing.length ? 'inline-flex' : 'none';
  }
}

/* Brands */
function renderBrands() {
  const grid = document.getElementById('brandsGrid');
  if (!grid) return;

  // Live count, not the static "products" field baked in at catalog build
  // time — a brand with nothing currently visible is left out entirely
  // rather than linking to an empty filtered shop page.
  const brandCounts = {};
  PRODUCTS.forEach(p => { brandCounts[p.brandId] = (brandCounts[p.brandId] || 0) + 1; });

  const html = BRANDS.filter(b => brandCounts[b.id] > 0).map(b => {
    const logoHtml = b.logo
      ? `<img src="${b.logo}" alt="${b.name}" class="brand-logo-img" onerror="this.onerror=null;this.style.display='none';this.nextSibling.style.display='block'">`
      : '';
    const textHtml = `<div style="font-size:20px;font-weight:800;color:var(--text-dark);text-align:center;width:100%;${b.logo ? 'display:none' : ''}">${b.name}</div>`;
    return `<div class="brand-card" onclick="window.location='shop.html?brand=${b.id}'">${logoHtml}${textHtml}</div>`;
  }).join('');
  // Same reasoning as renderCategories() above — mobile needs the content
  // duplicated once for the CSS animation loop to be seamless, desktop
  // (a static wrapping grid) only gets a single copy.
  grid.innerHTML = (window.innerWidth < 1024) ? html + html : html;
}

// Drives the brands strip's auto-scroll directly via JS transform instead
// of a CSS animation, specifically so a manual drag can hand off smoothly
// into continued auto-scroll in whichever direction someone just swiped —
// something a fixed-direction CSS @keyframes loop can never do. Careful to
// avoid the two real bugs the old JS marquee had: this never reparents DOM
// nodes (position just wraps via modulo math instead, so uneven card
// widths can't throw the math off), and it only ever commits to a
// horizontal drag after confirming the gesture is actually more
// horizontal than vertical, so a normal vertical page-scroll that happens
// to start over this strip is never hijacked.
function initBrandsDragMarquee() {
  if (window.innerWidth >= 1024) return; // desktop is a static grid, nothing to animate
  const track = document.getElementById('brandsGrid');
  const wrap = track ? track.closest('.brands-marquee-wrap') : null;
  if (!track || !wrap) return;
  if (track.dataset.dragInit) return; // guard against double-initialization
  track.dataset.dragInit = '1';

  let setWidth = 0; // width of one copy of the (doubled) content
  function measure() { setWidth = track.scrollWidth / 2; }
  measure();
  window.addEventListener('resize', measure);

  let pos = 0;          // current translateX, kept within (-setWidth, 0]
  let dir = -1;          // -1 = auto-scrolling leftward (the default), +1 = rightward
  const AUTO_SPEED = 0.5; // px/frame baseline auto-scroll speed
  let dragging = false;
  let horizontalConfirmed = null;
  let startX = 0, startY = 0, lastX = 0;
  let lastMoveTime = 0, lastMoveX = 0, velocity = 0;

  function wrapPos() {
    if (setWidth <= 0) return;
    while (pos <= -setWidth) pos += setWidth;
    while (pos > 0) pos -= setWidth;
  }
  function paint() { track.style.transform = `translateX(${pos}px)`; }

  function tick() {
    if (window.innerWidth >= 1024) {
      // Resized into the desktop static-grid layout while this was running
      // — stop transforming it so it doesn't fight with the wrapped grid.
      if (track.style.transform) track.style.transform = '';
      requestAnimationFrame(tick);
      return;
    }
    if (!dragging) {
      pos += dir * AUTO_SPEED;
      wrapPos();
      paint();
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  wrap.addEventListener('touchstart', e => {
    dragging = true;
    horizontalConfirmed = null;
    startX = lastX = lastMoveX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    lastMoveTime = Date.now();
    velocity = 0;
  }, { passive: true });

  wrap.addEventListener('touchmove', e => {
    if (!dragging) return;
    const curX = e.touches[0].clientX, curY = e.touches[0].clientY;
    if (horizontalConfirmed === null) {
      const dx = Math.abs(curX - startX), dy = Math.abs(curY - startY);
      if (dx < 6 && dy < 6) return; // not enough movement yet to tell intent
      horizontalConfirmed = dx > dy;
      if (!horizontalConfirmed) { dragging = false; return; } // vertical scroll — hand it back to the page
    }
    const delta = curX - lastX;
    pos += delta;
    wrapPos();
    paint();
    lastX = curX;

    const now = Date.now();
    const dt = now - lastMoveTime;
    if (dt > 0) velocity = (curX - lastMoveX) / dt; // px/ms, signed by direction
    lastMoveTime = now; lastMoveX = curX;
  }, { passive: true });

  wrap.addEventListener('touchend', () => {
    if (horizontalConfirmed) {
      // Pick up auto-scroll continuing in whichever direction the finger
      // was actually moving at release, rather than snapping back to the
      // default direction.
      dir = velocity >= 0 ? 1 : -1;
    }
    dragging = false;
  }, { passive: true });
}

/* Blog */
function renderBlog() {
  const grid = document.getElementById('blogGrid');
  if (!grid) return;
  grid.innerHTML = BLOG_POSTS.map(post => `
    <div class="blog-card reveal">
      <div class="blog-img" style="background:${post.bgColor}"><span>${post.icon}</span></div>
      <div class="blog-body">
        <div class="blog-meta">
          <span class="blog-cat">${post.category}</span>
          <span class="blog-date"><i class="fas fa-calendar-alt" style="margin-right:4px;opacity:.6"></i>${post.date}</span>
          <span class="blog-date"><i class="fas fa-clock" style="margin-right:4px;opacity:.6"></i>${post.readTime}</span>
        </div>
        <div class="blog-title">${post.title}</div>
        <div class="blog-excerpt">${post.excerpt}</div>
        <a href="blog.html?post=${post.id}" class="blog-read-more" onclick="event.stopPropagation()">
          Read More <i class="fas fa-arrow-right"></i>
        </a>
      </div>
    </div>
  `).join('');
  triggerReveal();
}

/* Recently Viewed */
function renderRecentlyViewed() {
  const rv = JSON.parse(localStorage.getItem('obv_rv') || '[]');
  if (rv.length < 2) return;
  const sec = document.getElementById('recentlyViewed');
  const grid = document.getElementById('recentlyViewedGrid');
  if (!sec || !grid) return;
  const prods = rv.map(id => PRODUCTS.find(p => p.id === id)).filter(Boolean).slice(0, 4);
  if (prods.length < 2) return;
  sec.style.display = 'block';
  grid.innerHTML = prods.map(p => renderProductCard(p)).join('');
  updateWishlistButtons();
  triggerReveal();
}

/* ════════════════════════════════════════
   SCROLL REVEAL
════════════════════════════════════════ */
function triggerReveal() {
  const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('revealed');
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.08, rootMargin: '0px 0px -40px 0px' });

  document.querySelectorAll('.reveal:not(.revealed), .reveal-left:not(.revealed), .reveal-right:not(.revealed)').forEach(el => observer.observe(el));

  document.querySelectorAll('.section-header:not(.animated)').forEach(el => {
    const hObs = new IntersectionObserver(entries => {
      entries.forEach(e => { if (e.isIntersecting) { e.target.classList.add('animated'); hObs.unobserve(e.target); }});
    }, { threshold: 0.1 });
    hObs.observe(el);
  });
}

/* ════════════════════════════════════════
   COUNTDOWN TIMER
════════════════════════════════════════ */
function startCountdown() {
  const endTime = Date.now() + (8 * 3600 + 45 * 60 + 30) * 1000;

  function update() {
    const rem = Math.max(0, Math.floor((endTime - Date.now()) / 1000));
    const h = Math.floor(rem / 3600);
    const m = Math.floor((rem % 3600) / 60);
    const s = rem % 60;
    const pad = n => String(n).padStart(2, '0');

    const hEl = document.getElementById('countHours');
    const mEl = document.getElementById('countMins');
    const sEl = document.getElementById('countSecs');

    if (hEl) hEl.textContent = pad(h);
    if (mEl) mEl.textContent = pad(m);
    if (sEl) sEl.textContent = pad(s);

    if (rem > 0) requestAnimationFrame(() => setTimeout(update, 1000));
  }
  update();
}

/* ════════════════════════════════════════
   MOBILE SEARCH OVERLAY
════════════════════════════════════════ */
/* ════════════════════════════════════════
   SEARCH PANEL  (right-side drawer, all devices)
════════════════════════════════════════ */
/* ════════════════════════════════════════
   SMART SEARCH ENGINE  (v2)
   - every word typed must match (AND), in any order
   - words match at the START of a word, so "ac" no longer matches "black"
   - sizes/units are normalised: 65", 65'', 65 inch, 65inch all equal;
     1.5 hp = 1.5hp; 9 kg = 9kg; 30 ltrs = 30l
   - equivalents work both ways: tv/television, fridge/refrigerator,
     washer/washing machine, ac/air conditioner, sound bar/soundbar
   - matches in the product name rank above matches in the description
   - small typos are forgiven (only on words of 5+ letters)
════════════════════════════════════════ */
const SEARCH_STOPWORDS = new Set(['inch','in','the','a','an','for','and','with','of','to','new']);

function _levenshtein(a, b) {
  if (a === b) return 0;
  const al = a.length, bl = b.length;
  if (al === 0) return bl;
  if (bl === 0) return al;
  if (Math.abs(al - bl) > 2) return 99;
  let prev = Array.from({ length: bl + 1 }, (_, i) => i);
  for (let i = 1; i <= al; i++) {
    const cur = [i];
    for (let j = 1; j <= bl; j++) {
      cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] : 1 + Math.min(prev[j - 1], prev[j], cur[j - 1]);
    }
    prev = cur;
  }
  return prev[bl];
}

// Turn any text (a query or a product's text) into one canonical form so the
// same thing written two ways compares equal.
function _norm(str) {
  return ' ' + String(str || '').toLowerCase()
    .replace(/[′’‘″“”ʺ]/g, "'")
    .replace(/(\d)\s*(?:''|"|'|inch(?:es)?\b|in\b)/g, '$1inch ')
    .replace(/(\d)\s*(?:hp|horse\s*power)\b/g, '$1hp ')
    .replace(/(\d)\s*(?:kgs?|kilo(?:gram)?s?)\b/g, '$1kg ')
    .replace(/(\d)\s*(?:watts?|w)\b/g, '$1w ')
    .replace(/(\d)\s*(?:ltrs?|litres?|liters?|l)\b/g, '$1l ')
    .replace(/air\s*-?\s*condition\w*/g, ' ac air conditioner ')
    .replace(/\b(?:tvs?|televisions?|telly)\b/g, ' tv television ')
    .replace(/\b(?:fridges?|refrigerators?)\b/g, ' fridge refrigerator ')
    .replace(/\b(?:washers?|washing\s*machines?)\b/g, ' washer washing machine ')
    .replace(/\bsound\s*bars?\b/g, ' soundbar sound bar ')
    .replace(/\b(?:micro|microwaves?)\b/g, ' microwave ')
    .replace(/\b(?:freezers?)\b/g, ' freezer ')
    .replace(/\s+/g, ' ') + ' ';
}

function _tokenize(str) {
  return _norm(str).split(/[^a-z0-9.]+/).map(t => t.replace(/^\.+|\.+$/g, '')).filter(t => t && !SEARCH_STOPWORDS.has(t));
}

const _reCache = {};
function _tokRegex(t) {
  if (_reCache[t]) return _reCache[t];
  const e = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // numbers must match as a whole number (65 matches 65inch, not 165 or 1.65);
  // words match from the start of a word.
  _reCache[t] = /^[0-9]/.test(t) ? new RegExp('(^|[^0-9.])' + e + '(?![0-9])') : new RegExp('(^|[^a-z0-9])' + e);
  return _reCache[t];
}

function smartSearch(index, query, skuMap) {
  skuMap = skuMap || {};
  const qTokens = [...new Set(_tokenize(query))];
  if (!qTokens.length) return [];
    const qNorm = qTokens.join(' ');

  function scoreItem(item, need) {
    if (!item._n) {
      item._n = {
        name:  _norm(item.text),
        brand: _norm(item.sub),
        all:   _norm(item.searchText || (item.text + ' ' + (item.sub || '')))
      };
      item._n.words = item._n.all.split(/[^a-z0-9.]+/).filter(w => w.length >= 4);
    }
    const n = item._n;
    const sku = (skuMap[item.id] || '').toLowerCase();
    let score = 0, matched = 0;

    for (const qt of qTokens) {
      const re = _tokRegex(qt);
      if (re.test(n.name))       { matched++; score += 4; }
      else if (re.test(n.brand)) { matched++; score += 3; }
      else if (sku && qt.length >= 3 && sku.includes(qt)) { matched++; score += 4; }
      else if (re.test(n.all))   { matched++; score += 1.5; }
      else if (qt.length >= 5 && !/[0-9]/.test(qt)) {
        const maxDist = qt.length >= 8 ? 2 : 1;
        if (n.words.some(w => _levenshtein(w, qt) <= maxDist)) { matched++; score += 1; }
      }
    }
    if (matched < need) return 0;

    if (n.name.includes(' ' + qNorm.split(' ')[0]) && matched === qTokens.length) score += 1;
    if (matched === qTokens.length) score += 3;
    if (String(item.text || '').toLowerCase().trim() === String(query).toLowerCase().trim()) score += 8;
    if (item.type !== 'product') score += 0.5;   // brand / category pages sit just above equal-scoring products
    return score;
  }

  function run(need) {
    return index
      .map((item, i) => ({ item, i, score: scoreItem(item, need) }))
      .filter(r => r.score > 0)
      .sort((a, b) => (b.score - a.score) || (a.i - b.i))
      .map(r => r.item);
  }
  // Every word must match. If that finds nothing (e.g. "deep freezer" when no
  // product says "deep"), relax by one word so the customer still sees something.
  let out = run(qTokens.length);
  if (!out.length && qTokens.length >= 2) out = run(qTokens.length - 1);
  return out;
}

function initSearchPanel() {
  const panel    = document.getElementById('searchPanel');
  const backdrop = document.getElementById('searchPanelBackdrop');
  const closeBtn = document.getElementById('searchPanelClose');
  const input    = document.getElementById('searchPanelInput');
  const sugs     = document.getElementById('searchPanelSugs');
  const toggle   = document.getElementById('searchToggle');
  if (!panel || !input) return;

  function openPanel() {
    const skuMap = {};
    (typeof PRODUCTS !== 'undefined' ? PRODUCTS : []).forEach(p => { if (p.model) skuMap[p.id] = p.model.toLowerCase(); });
    panel._skuMap = skuMap;
    panel.classList.add('open');
    if (backdrop) backdrop.classList.add('open');
    document.body.style.overflow = 'hidden';
    setTimeout(() => { try { input.focus(); } catch(e){} }, 80);
  }
  function closePanel() {
    panel.classList.remove('open');
    if (backdrop) backdrop.classList.remove('open');
    document.body.style.overflow = '';
    input.value = '';
    sugs.innerHTML = '';
  }
  function doSearch() {
    const q = input.value.trim();
    if (!q) return;
    window.location.href = `shop.html?q=${encodeURIComponent(q)}`;
  }

  if (toggle) {
    toggle.addEventListener('click', openPanel);
    toggle.addEventListener('touchend', e => { e.preventDefault(); openPanel(); }, { passive: false });
  }
  if (closeBtn) closeBtn.addEventListener('click', closePanel);
  if (backdrop) backdrop.addEventListener('click', closePanel);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closePanel(); });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') doSearch(); });

  input.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    if (q.length < 2) { sugs.innerHTML = ''; return; }
    const skuMap = panel._skuMap || {};
    const idx = (typeof SEARCH_INDEX !== 'undefined' ? SEARCH_INDEX : []);
    const matches = smartSearch(idx, q, skuMap).slice(0, 8);
    if (!matches.length) { sugs.innerHTML = '<div style="padding:20px 14px;color:var(--text-muted);font-size:14px">No results for "'+q.replace(/[<>&"]/g,'')+'". Try a brand (Samsung, TCL, Nasco, Midea) or a product like TV, fridge, AC, freezer.</div>'; return; }

    sugs.innerHTML = matches.map(item => {
      if (item.type === 'product') {
        const p = (typeof PRODUCTS !== 'undefined' ? PRODUCTS : []).find(x => x.id === item.id);
        const imgHtml = p && p.images && p.images[0]
          ? `<img src="${p.images[0]}" class="sug-thumb" onerror="this.style.display='none';this.nextSibling.style.display='flex'">`
          : '';
        const fallback = `<span class="sug-thumb-fallback" style="${p && p.images && p.images[0] ? 'display:none' : ''}">${item.icon}</span>`;
        const priceHtml = p ? `<span class="sug-price">${fmt(p.price)}</span>` : '';
        const skuText = skuMap[item.id] ? `<span class="sug-sku">${skuMap[item.id].toUpperCase()}</span>` : '';
        return `
          <div class="search-panel-sug-item" onclick="handleSearchSelect('product','${item.id}','${item.text.replace(/'/g,"\\'").replace(/"/g,'&quot;')}');window.closeSearchPanel&&window.closeSearchPanel()">
            <div class="sug-img-wrap">${imgHtml}${fallback}</div>
            <div class="sug-info">
              <div class="sug-name">${highlightMatch(item.text, q)}</div>
              <div class="sug-meta">${item.sub}${skuText ? ' · ' : ''}${skuText}</div>
              ${priceHtml}
            </div>
          </div>`;
      } else {
        const label = item.type === 'category' ? 'Browse Category' : 'Browse Brand';
        const bg = item.type === 'category' ? '#eff6ff' : '#f0fdf4';
        return `
          <div class="search-panel-sug-item sug-item-nav" onclick="handleSearchSelect('${item.type}','${item.id}','${item.text.replace(/'/g,"\\'").replace(/"/g,'&quot;')}');window.closeSearchPanel&&window.closeSearchPanel()">
            <div class="sug-thumb-fallback" style="background:${bg}">${item.icon}</div>
            <div class="sug-info">
              <div class="sug-name">${highlightMatch(item.text, q)}</div>
              <div class="sug-meta">${label} · ${item.sub}</div>
            </div>
            <i class="fas fa-chevron-right" style="font-size:11px;color:var(--text-muted);margin-left:auto"></i>
          </div>`;
      }
    }).join('');
  });

  window.openMobileSearch  = openPanel;
  window.closeSearchPanel  = closePanel;
}

function initSearch() { /* replaced by initSearchPanel — kept as stub */ }

function handleSearchSelect(type, id, text) {
  const el = document.getElementById('searchSuggestions');
  if (el) el.classList.remove('active');
  if (type === 'product') openProduct(id);
  else if (type === 'category') { showPageLoadingOverlay(); window.location.href = `shop.html?cat=${id}`; }
  else if (type === 'brand') { showPageLoadingOverlay(); window.location.href = `shop.html?brand=${id}`; }
}

function highlightMatch(str, q) {
  const re = new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
  return str.replace(re, '<mark style="background:rgba(29,78,216,0.12);color:var(--primary);border-radius:2px">$1</mark>');
}

function capitalise(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

/* ════════════════════════════════════════
   SIDEBAR TOGGLES
════════════════════════════════════════ */
function initSidebars() {
  const overlay = document.getElementById('overlay');
  const cartSidebar = document.getElementById('cartSidebar');
  const wishlistSidebar = document.getElementById('wishlistSidebar');
  const accountModal = document.getElementById('accountModal');

  function openCart() {
    cartSidebar?.classList.add('open');
    overlay?.classList.add('active');
    document.body.style.overflow = 'hidden';
  }
  function closeCart() {
    cartSidebar?.classList.remove('open');
    overlay?.classList.remove('active');
    document.body.style.overflow = '';
  }
  function openWishlist() {
    wishlistSidebar?.classList.add('open');
    overlay?.classList.add('active');
    document.body.style.overflow = 'hidden';
  }
  function closeWishlist() {
    wishlistSidebar?.classList.remove('open');
    overlay?.classList.remove('active');
    document.body.style.overflow = '';
  }
  function openAccount() {
    // Always reopen on the signup form, not stuck on a previous "welcome"
    // state from earlier in the same visit.
    document.getElementById('signupWelcomeView')?.style.setProperty('display', 'none');
    document.getElementById('signupFormView')?.style.setProperty('display', 'block');
    accountModal?.classList.add('open');
    document.body.style.overflow = 'hidden';
  }
  function closeAccount() {
    accountModal?.classList.remove('open');
    document.body.style.overflow = '';
  }

  document.getElementById('cartToggle')?.addEventListener('click', openCart);
  document.getElementById('closeCart')?.addEventListener('click', closeCart);
  document.getElementById('wishlistToggle')?.addEventListener('click', openWishlist);
  document.getElementById('closeWishlist')?.addEventListener('click', closeWishlist);
  document.getElementById('accountToggle')?.addEventListener('click', openAccount);
  document.getElementById('closeAccount')?.addEventListener('click', closeAccount);

  overlay?.addEventListener('click', () => { closeCart(); closeWishlist(); });
  accountModal?.addEventListener('click', e => { if (e.target === accountModal) closeAccount(); });

  // Escape key
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { closeCart(); closeWishlist(); closeAccount(); }
  });
}

/* Trust strip is now a pure CSS animation (see .trust-marquee-track in
   style.css) — no longer JS-driven. Replacing the old reparenting-based
   marquee removes an entire category of mobile bugs: it can't fight with
   the browser's own touch/scroll handling since there's no custom touch
   code left to conflict with, and it can't drift out of sync with the
   content since there's no per-frame width measurement to get wrong. */

/* ════════════════════════════════════════
   HEADER SCROLL EFFECTS
════════════════════════════════════════ */
function initDesktopDropdowns() {
  if (window.innerWidth < 1024) return;
  document.querySelectorAll('.has-dropdown').forEach(li => {
    const dd = li.querySelector(':scope > .dropdown');
    if (!dd) return;
    let hideTimer;
    const open  = () => { clearTimeout(hideTimer); dd.style.opacity = '1'; dd.style.visibility = 'visible'; dd.style.transform = 'translateY(0)'; };
    const close = () => { hideTimer = setTimeout(() => { dd.style.opacity = ''; dd.style.visibility = ''; dd.style.transform = ''; }, 220); };
    li.addEventListener('mouseenter', open);
    li.addEventListener('mouseleave', close);
    dd.addEventListener('mouseenter', () => clearTimeout(hideTimer));
    dd.addEventListener('mouseleave', close);
  });
}

function initHeaderScroll() {
  const header = document.getElementById('mainHeader');
  const backToTop = document.getElementById('backToTop');
  const scrollBar = document.createElement('div');
  scrollBar.className = 'scroll-progress';
  document.body.appendChild(scrollBar);

  window.addEventListener('scroll', () => {
    const scrollPct = (window.scrollY / (document.body.scrollHeight - window.innerHeight)) * 100;
    scrollBar.style.width = scrollPct + '%';

    if (window.scrollY > 80) {
      header?.classList.add('scrolled');
      backToTop?.classList.add('visible');
    } else {
      header?.classList.remove('scrolled');
      backToTop?.classList.remove('visible');
    }
  }, { passive: true });

  backToTop?.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
}

/* ════════════════════════════════════════
   MOBILE NAV
════════════════════════════════════════ */
function initMobileNav() {
  const hamburger = document.getElementById('hamburger');
  const nav = document.getElementById('mainNav');
  if (!hamburger || !nav) return;

  hamburger.addEventListener('click', () => {
    hamburger.classList.toggle('open');
    nav.classList.toggle('open');
  });

  // Mega / dropdown toggles on mobile
  document.querySelectorAll('.has-mega > .nav-link, .has-dropdown > .nav-link').forEach(link => {
    link.addEventListener('click', e => {
      if (window.innerWidth <= 768) {
        e.preventDefault();
        link.parentElement.classList.toggle('open');
      }
    });
  });
}

/* ════════════════════════════════════════
   PRODUCT TABS
════════════════════════════════════════ */
function initProductTabs() {
  document.querySelectorAll('.tab-pill').forEach(pill => {
    pill.addEventListener('click', () => {
      document.querySelectorAll('.tab-pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      const filter = pill.getAttribute('data-filter');
      visibleCount = 8;
      renderFeaturedProducts(filter);
    });
  });

  const lmBtn = document.getElementById('loadMoreBtn');
  lmBtn?.addEventListener('click', loadMore);
}

/* ════════════════════════════════════════
   ACCOUNT MODAL (Stay Updated signup)
════════════════════════════════════════ */
function initModalTabs() {
  document.getElementById('registerForm')?.addEventListener('submit', e => {
    e.preventDefault();
    const firstName = document.getElementById('reg_fname')?.value.trim() || '';
    const lastName  = document.getElementById('reg_lname')?.value.trim() || '';
    const email     = document.getElementById('reg_email')?.value.trim() || '';
    const phone     = document.getElementById('reg_phone')?.value.trim() || '';
    if (email) saveCustomerSignup({ firstName, lastName, email, phone });
    // Show the welcome moment in-place rather than just closing the modal —
    // a proper, personal acknowledgment instead of a passing toast.
    const welcomeName = document.getElementById('welcomeName');
    if (welcomeName) welcomeName.textContent = firstName || 'there';
    document.getElementById('signupFormView')?.style.setProperty('display', 'none');
    document.getElementById('signupWelcomeView')?.style.setProperty('display', 'block');
    e.target.reset();
  });
}

// Saves a "stay updated" signup as a simple contact record the admin can see
// and use for marketing outreach — this is NOT a real login/account system,
// just a lightweight list. Re-registering with the same email updates their
// details rather than creating a duplicate entry.
function saveCustomerSignup({ firstName, lastName, email, phone }) {
  try {
    const customers = JSON.parse(localStorage.getItem('obv_customers') || '[]');
    const existing = customers.find(c => c.email.toLowerCase() === email.toLowerCase());
    if (existing) {
      Object.assign(existing, { firstName, lastName, phone, updatedAt: new Date().toISOString() });
    } else {
      customers.push({ id: Date.now(), firstName, lastName, email, phone, createdAt: new Date().toISOString() });
    }
    localStorage.setItem('obv_customers', JSON.stringify(customers));
    if (typeof sbPush === 'function') sbPush('obv_customers');
  } catch(e) {}
}

/* ════════════════════════════════════════
   NEWSLETTER
════════════════════════════════════════ */
function initNewsletter() {
  document.getElementById('newsletterForm')?.addEventListener('submit', e => {
    e.preventDefault();
    showToast('success', 'Subscribed!', "You're now on the list. Watch out for exclusive deals!", 'fas fa-envelope-open-text');
    e.target.reset();
  });
}

/* ════════════════════════════════════════
   MEGA MENU BACKDROP
════════════════════════════════════════ */
function initMegaBackdrop() {
  const items = document.querySelectorAll('.has-mega, .has-dropdown');
  if (!items.length) return;
  items.forEach(item => {
    item.addEventListener('mouseenter', () => document.body.classList.add('mega-open'));
    item.addEventListener('mouseleave', () => document.body.classList.remove('mega-open'));
  });
}

/* ════════════════════════════════════════
   INIT ALL
════════════════════════════════════════ */
/* ── Visit Tracker ── */
async function trackVisit() {
  return; // retired: visits are recorded in site_visits (see supabase.js); the old 500-entry list stopped being used

  if (sessionStorage.getItem('obv_v')) return;
  sessionStorage.setItem('obv_v', '1');
  try {
    let geo = {};
    try {
      const gr = await fetch('https://ipapi.co/json/');
      if (gr.ok) {
        const gd = await gr.json();
        geo = { country: gd.country_name || '', countryCode: gd.country_code || '', region: gd.region || '', city: gd.city || '', ip: gd.ip || '' };
      }
    } catch(e) {}
    const visit = {
      t: new Date().toISOString(),
      p: location.pathname.split('/').pop() || 'index.html',
      country: geo.country || 'Unknown',
      countryCode: geo.countryCode || '',
      region: geo.region || '',
      city: geo.city || '',
      ip: geo.ip || ''
    };
    const h = { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` };
    const r = await fetch(`${SB_URL}/rest/v1/kv_store?key=eq.obv_visit_log`, { headers: h });
    const rows = await r.json();
    let log = [];
    try { log = JSON.parse(rows[0]?.value || '[]'); } catch(e) {}
    if (!Array.isArray(log)) log = [];
    log.unshift(visit);
    if (log.length > 500) log = log.slice(0, 500);
    await fetch(`${SB_URL}/rest/v1/kv_store`, {
      method: 'POST',
      headers: { ...h, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates' },
      body: JSON.stringify({ key: 'obv_visit_log', value: JSON.stringify(log) })
    });
  } catch(e) {}
}


/* ── Ad "promo link" support ───────────────────────────────────────────────
   orbivagh.com/?promo=anything  → shows a "Featured from our ads" section at
                                   the very top of the homepage with every
                                   product ticked "Advertise" in admin
                                   (saved as an ordered id list in the
                                   obv_promo_list key — admin controls order).
   orbivagh.com/?p=ID_OR_MODEL   → opens that product's page directly.
   The ?promo / ?p value is kept in the address bar (and carried onto the
   product page) so it's visible in analytics / Facebook's link data. */
function _promoNorm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }

function getPromoProducts() {
  let ids = [];
  try { ids = JSON.parse(localStorage.getItem('obv_promo_list') || '[]'); } catch(e) {}
  if (!Array.isArray(ids)) return [];
  const seen = new Set();
  const out = [];
  ids.forEach(id => {
    const key = String(id);
    if (seen.has(key)) return;
    seen.add(key);
    // PRODUCTS already has hidden / image-less products removed by
    // applyOverrides(), so a ticked-but-hidden product can never appear.
    const p = PRODUCTS.find(x => String(x.id) === key);
    if (p && !p.hidden) out.push(p);
  });
  return out;
}

function findProductByIdOrModel(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  let p = PRODUCTS.find(x => String(x.id) === raw);
  if (p) return p;
  const n = _promoNorm(raw);
  if (!n) return null;
  return PRODUCTS.find(x => _promoNorm(x.id) === n) || PRODUCTS.find(x => x.model && _promoNorm(x.model) === n) || null;
}

/* ?p=… — jump straight to the product. Unknown / hidden → normal homepage. */
function handleProductDeepLink() {
  try {
    const params = new URLSearchParams(window.location.search);
    if (!params.has('p')) return false;
    const val = params.get('p');
    const p = findProductByIdOrModel(val);
    if (!p || p.hidden) return false;
    const dest = new URLSearchParams();
    dest.set('id', p.id);
    params.forEach((v, k) => { if (k !== 'id') dest.append(k, v); }); // keeps p=, utm_*, fbclid…
    showPageLoadingOverlay();
    window.location.replace('product.html?' + dest.toString());
    return true;
  } catch(e) { return false; }
}

/* Old ad links (orbivagh.com/?promo=deals, ?promo=tvs) now go to the special
   deals page, keeping utm_* / fbclid etc. Only the homepage does this. */
function handlePromoRedirect() {
  try {
    if (!document.getElementById('promoSection')) return false;
    const params = new URLSearchParams(window.location.search);
    if (!params.has('promo') || params.has('p')) return false;
    const v = (params.get('promo') || '').trim();
    params.delete('promo');
    if (v && v.toLowerCase() !== 'deals' && !params.has('g')) params.set('g', v);
    const qs = params.toString();
    window.location.replace('deals.html' + (qs ? '?' + qs : ''));
    return true;
  } catch(e) { return false; }
}

/* ?promo=… — top-of-page section with the advertised products. */
function renderPromoSection() {
  const sec = document.getElementById('promoSection');
  const grid = document.getElementById('promoGrid');
  if (!sec || !grid) return;
  const params = new URLSearchParams(window.location.search);
  if (!params.has('promo')) { sec.style.display = 'none'; return; }
  const list = getPromoProducts();
  if (!list.length) { sec.style.display = 'none'; return; } // never show an empty box
  grid.innerHTML = list.map(p => renderProductCard(p)).join('');
  sec.style.display = '';
  try { updateWishlistButtons(); } catch(e) {}
  try { triggerReveal(); } catch(e) {}
}

/* Everything on the page that is built from admin-managed data. Safe to
   run more than once. */
function renderDynamicSections() {
  try { renderPromoSection(); } catch(e) {}
  try { renderFaqs(); } catch(e) {}
  try { renderCategories(); } catch(e) {}
  try { renderFlashProducts(); } catch(e) {}
  try { renderFeaturedProducts(); } catch(e) {}
  try { renderBrands(); } catch(e) {}
  try { renderRecentlyViewed(); } catch(e) {}
  try {
    // Live count from PRODUCTS (not the static "products" field baked into
    // each brand at catalog build time, which goes stale the same way
    // category counts did) — and brands with nothing currently visible are
    // left out entirely rather than linking to an empty shop page.
    const brandCounts = {};
    PRODUCTS.forEach(p => { brandCounts[p.brandId] = (brandCounts[p.brandId] || 0) + 1; });
    const visibleBrands = BRANDS.filter(b => brandCounts[b.id] > 0);
    const html = visibleBrands.map(b => `
      <li>
        <a href="shop.html?brand=${b.id}">
          <span class="dd-icon brand-dd-icon" style="background:${b.color || '#1d4ed8'}">
            ${b.logo ? `<img src="${b.logo}" alt="" onerror="this.style.display='none';this.nextElementSibling.style.display='block'"><span style="display:none">${b.name[0]}</span>` : b.name[0]}
          </span>
          <span style="flex:1">${b.name}</span>
          <span class="dd-count">${brandCounts[b.id]}</span>
        </a>
      </li>`).join('');
    const brandDd = document.getElementById('brandDropdown');
    if (brandDd) brandDd.innerHTML = html;
    /* Also populate the desktop nav brand dropdown */
    const deskBrandDd = document.getElementById('desktopBrandDropdown');
    if (deskBrandDd) deskBrandDd.innerHTML = html;
  } catch(e) {}
  try {
    // Homepage category dropdowns were previously hardcoded static HTML —
    // never reflected admin changes or subcategories at all. Now built the
    // same subcategory-aware way as the shop/product page nav dropdowns.
    const catHtml = buildCategoryDropdownHtml(CATEGORIES);
    const catDd = document.getElementById('catDropdown');
    if (catDd) catDd.innerHTML = catHtml;
    const deskCatDd = document.getElementById('desktopCatDropdown');
    if (deskCatDd) deskCatDd.innerHTML = buildCategoryMegaMenuHtml(CATEGORIES);
    const footerCatList = document.getElementById('footerCatList');
    if (footerCatList) footerCatList.innerHTML = CATEGORIES.filter(c => !c.parentId && categoryHasVisibleProducts(c.id, CATEGORIES)).map(c => `<li><a href="shop.html?cat=${c.id}">${c.name}</a></li>`).join('');
  } catch(e) {}
}

/* Free-delivery banner, flash sale, Black November banner and combo section
   visibility from the saved admin settings. Safe to run more than once. */
function applyDisplayToggles() {
  try {
    const fdOff = localStorage.getItem('obv_freeDelivery') === 'off';
    if (fdOff) {
      document.querySelectorAll('.free-delivery-banner').forEach(el => el.style.display = 'none');
    } else {
      document.documentElement.removeAttribute('data-no-delivery');
      document.querySelectorAll('.free-delivery-banner').forEach(el => el.style.display = '');
      // Update the GH₵ amount shown in every banner to match the saved threshold,
      // instead of leaving the hardcoded "500" placeholder from the source markup.
      const settings = JSON.parse(localStorage.getItem('obv_settings') || '{}');
      const threshold = settings.deliveryThreshold !== undefined ? settings.deliveryThreshold : 500;
      document.querySelectorAll('.free-delivery-banner span').forEach(el => {
        el.textContent = el.textContent.replace(/[\d,]+(\.\d+)?/, threshold);
      });
    }
    const flashEl = document.getElementById('flashSaleSection');
    if (flashEl) flashEl.style.display = localStorage.getItem('obv_flashSale') === 'on' ? '' : 'none';
    // Black November banner — separate on/off switch from Flash Sale so the
    // seasonal campaign can run independently (set from Settings → Display).
    const bfEl = document.getElementById('bfBanner');
    if (bfEl) {
      // Shown while the Black November switch is on. If timed Black Friday prices
      // exist and have ended, the banner hides itself too.
      let bfData = null; try { bfData = JSON.parse(localStorage.getItem('obv_bf_prices') || 'null'); } catch(e) {}
      const bfEnd = bfData && bfData.until ? Date.parse(bfData.until) : 0;
      const bfOver = bfEnd && Date.now() >= bfEnd;
      bfEl.style.display = (localStorage.getItem('obv_blackFriday') === 'on' && !bfOver) ? '' : 'none';
      if (bfData && bfData.items && !bfOver) {
        const maxDisc = Math.max(0, ...Object.values(bfData.items).map(o => Number(o.disc) || 0));
        const up = document.getElementById('bfUpTo');
        if (up && maxDisc) up.textContent = 'up to ' + maxDisc + '% off';
        const box = document.getElementById('bfCountdown');
        if (box && bfEnd && !window._bfTimer) {
          const tick = () => {
            const left = bfEnd - Date.now();
            if (left <= 0) { clearInterval(window._bfTimer); bfEl.style.display = 'none'; return; }
            const d = Math.floor(left / 864e5), h = Math.floor(left % 864e5 / 36e5), m = Math.floor(left % 36e5 / 6e4), s = Math.floor(left % 6e4 / 1e3);
            const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
            set('bfD', d); set('bfH', String(h).padStart(2, '0')); set('bfM', String(m).padStart(2, '0')); set('bfS', String(s).padStart(2, '0'));
          };
          box.style.display = '';
          tick(); window._bfTimer = setInterval(tick, 1000);
        }
      }
    }
    // Wide promo banner further down the home page: turns into a Black Friday
    // banner while the timed Black Friday prices are running, and falls back to
    // the normal wording by itself afterwards.
    try {
      const wp = document.getElementById('wideBfPromo');
      let d = null; try { d = JSON.parse(localStorage.getItem('obv_bf_prices') || 'null'); } catch(e) {}
      const endMs = d && d.until ? Date.parse(d.until) : 0;
      if (wp && d && d.items && endMs && Date.now() >= Date.parse(d.from || 0) && Date.now() < endMs) {
        const maxDisc = Math.max(0, ...Object.values(d.items).map(o => Number(o.disc) || 0));
        const lastDay = new Date(endMs - 60000).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
        const set = (id, html) => { const e = document.getElementById(id); if (e) e.innerHTML = html; };
        wp.classList.add('is-bf');
        set('wpTag', '<i class="fas fa-bolt"></i> Black Friday');
        set('wpTitle', 'Black Friday Deals' + (maxDisc ? ' \u2014 up to ' + maxDisc + '% off' : ''));
        set('wpText', 'Limited stock. Black Friday prices end at midnight on ' + lastDay + '. Pay on delivery.');
        const b1 = document.getElementById('wpBtn1'); if (b1) { b1.href = 'black-friday.html'; b1.textContent = 'Shop Black Friday Deals'; }
        const b2 = document.getElementById('wpBtn2'); if (b2) { b2.href = 'shop.html'; b2.textContent = 'View Catalogue'; }
      }
    } catch(e) {}
    renderComboPromoSection();
  } catch(e) {}
}

document.addEventListener('DOMContentLoaded', async () => {
  if (handlePromoRedirect()) return;
  /* Mobile search must be ready immediately — before the Supabase wait */
  try { initSearchPanel(); } catch(e) {}
  try { applyStoreSettings(); } catch(e) {}

  /* Free-delivery banner: apply the last-known saved threshold immediately
     from localStorage, rather than waiting on the Supabase sync below.
     This prevents the hardcoded "500" placeholder from flashing on screen
     before the real saved value (e.g. 7000) takes over. */
  try {
    const fdOffEarly = localStorage.getItem('obv_freeDelivery') === 'off';
    if (fdOffEarly) {
      document.querySelectorAll('.free-delivery-banner').forEach(el => el.style.display = 'none');
    } else {
      const settingsEarly = JSON.parse(localStorage.getItem('obv_settings') || '{}');
      const thresholdEarly = settingsEarly.deliveryThreshold !== undefined ? settingsEarly.deliveryThreshold : 500;
      document.querySelectorAll('.free-delivery-banner span').forEach(el => {
        el.textContent = el.textContent.replace(/[\d,]+(\.\d+)?/, thresholdEarly);
      });
    }
  } catch(e) {}

  /* Logo: apply the last-known saved branding (custom logo/size) immediately
     from localStorage, same reasoning as above — otherwise the default logo
     flashes on screen before the admin's custom logo swaps in once the
     Supabase fetch resolves. */
  try {
    const bEarly = JSON.parse(localStorage.getItem('obv_branding') || '{}');
    if (bEarly.logoUrl || bEarly.logoSize) {
      const urlEarly = bEarly.logoUrl || 'img/logo.jpeg';
      const sizeEarly = (bEarly.logoSize || 54) + 'px';
      document.querySelectorAll('.logo-img, .admin-logo-img').forEach(img => {
        img.src = urlEarly;
        img.style.height = sizeEarly;
        img.style.maxWidth = 'none';
      });
    }
  } catch(e) {}

  /* Draw from the copy saved on this device first (when there is one), so
     menus, categories, phone numbers and banners are already right on screen
     and don't pop in after the sync. After the sync, redraw only if the
     fresh data is actually different. */
  const _snapBefore = obvDataSnapshot();
  const _drewEarly = obvHasCachedData();
  if (_drewEarly) {
    try { applyOverrides(); } catch(e) {}
    try { renderDynamicSections(); } catch(e) {}
    try { applyDisplayToggles(); } catch(e) {}
  }

  await Promise.race([window.obvSyncPromise || Promise.resolve(), new Promise(r => setTimeout(r, 3000))]);
  const _changed = obvDataSnapshot() !== _snapBefore;
  if (!_drewEarly) { try { applyOverrides(); } catch(e) {} }
  else if (_changed) { try { applyOverrides(true); applyStoreSettings(); } catch(e) {} }
  if (handleProductDeepLink()) return;
  if (!_drewEarly || _changed) {
    try { renderDynamicSections(); } catch(e) {}
    try { applyDisplayToggles(); } catch(e) {}
  }
  try { initBrandsDragMarquee(); } catch(e) {}
  try { startCountdown(); } catch(e) {}
  try { initSearch(); } catch(e) {}
  try { initSearchPanel(); } catch(e) {}
  // trust strip is now a pure CSS animation, no init needed
  try { initSidebars(); } catch(e) {}
  try { initHeaderScroll(); } catch(e) {}
  try { initMobileNav(); } catch(e) {}
  try { initDesktopDropdowns(); } catch(e) {}
  try { initProductTabs(); } catch(e) {}
  try { initModalTabs(); } catch(e) {}
  try { initNewsletter(); } catch(e) {}
  try { initMegaBackdrop(); } catch(e) {}
  triggerReveal();

  // Failsafe: force-reveal any elements still hidden after 1.5s (catches IntersectionObserver misses on mobile)
  setTimeout(() => {
    document.querySelectorAll('.reveal:not(.revealed),.reveal-left:not(.revealed),.reveal-right:not(.revealed)')
      .forEach(el => el.classList.add('revealed'));
  }, 1500);

  setTimeout(() => {
    document.querySelectorAll('.section-header').forEach((el, i) => {
      setTimeout(() => el.classList.add('animated'), i * 120);
    });
  }, 300);

  try { trackVisit(); } catch(e) {}


  try { applyDisplayToggles(); } catch(e) {}

  // Footer collapsible columns on mobile
  try {
    document.querySelectorAll('.footer-col h4').forEach(h4 => {
      if (h4.closest('.footer-contact-col')) return;
      h4.addEventListener('click', () => {
        if (window.innerWidth >= 1024) return;
        h4.classList.toggle('open');
        const ul = h4.nextElementSibling;
        if (ul) ul.classList.toggle('open');
      });
    });
  } catch(e) {}

});

/* ── Christmas look ────────────────────────────────────────────────────────
   Shows only between XMAS_FROM and XMAS_UNTIL (UTC) and removes itself after,
   so nothing needs switching off. To end it early, set the key obv_xmas to
   'off' in the settings table. Looks only: it never touches prices. */
(function obvChristmas() {
  const XMAS_FROM = Date.parse('2026-12-01T00:00:00Z');
  const XMAS_UNTIL = Date.parse('2027-01-01T00:00:00Z');
  const XMAS_DAY = Date.parse('2026-12-25T00:00:00Z');
  function start() {
    try {
      const now = Date.now();
      if (now < XMAS_FROM || now >= XMAS_UNTIL) return;
      if (localStorage.getItem('obv_xmas') === 'off') return;
      if (!document.getElementById('mainHeader')) return;
      document.documentElement.classList.add('xmas');

      // gentle snowfall (skipped for people who prefer reduced motion)
      if (!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) {
        const snow = document.createElement('div');
        snow.className = 'xmas-snow'; snow.setAttribute('aria-hidden', 'true');
        const n = window.innerWidth < 700 ? 14 : 28;
        for (let i = 0; i < n; i++) {
          const f = document.createElement('i'); f.className = 'xmas-flake';
          const s = 4 + Math.random() * 6;
          f.style.cssText = 'left:' + (Math.random() * 100).toFixed(1) + '%;width:' + s.toFixed(1) + 'px;height:' + s.toFixed(1) +
            'px;animation-duration:' + (9 + Math.random() * 10).toFixed(1) + 's,' + (3 + Math.random() * 3).toFixed(1) +
            's;animation-delay:-' + (Math.random() * 15).toFixed(1) + 's,0s;opacity:' + (0.5 + Math.random() * 0.5).toFixed(2);
          snow.appendChild(f);
        }
        document.body.appendChild(snow);
      }

      // home page only: Christmas banner above the hero + the lower wide banner
      const hero = document.getElementById('heroBanner');
      if (hero && !document.getElementById('xmasBanner')) {
        const days = Math.max(0, Math.ceil((XMAS_DAY - now) / 864e5));
        const before = now < XMAS_DAY, onDay = !before && now < XMAS_DAY + 864e5;
        const title = before ? 'Make this Christmas unforgettable' : onDay ? 'Merry Christmas from Orbiva' : 'Start the new year in comfort';
        const sub = before
          ? 'Give your family the gift of comfort: a new TV, AC, fridge or washer, delivered to your door. <b>Pay on delivery.</b>'
          : onDay ? 'Wishing you and your family joy, peace and good health. Our festive deals are still on. <b>Pay on delivery.</b>'
          : 'Our festive deals run to the end of December. Upgrade your home for the year ahead. <b>Pay on delivery.</b>';
        const chips = [['tv', 'Smart TVs'], ['ac', 'Air Conditioners'], ['fridge', 'Fridges & Freezers'], ['laundry', 'Washing Machines'], ['kitchen', 'Kitchen']]
          .map(c => '<a class="xmas-chip" href="shop.html?cat=' + c[0] + '">' + c[1].replace('&', '&amp;') + '</a>').join('');
        const b = document.createElement('section');
        b.id = 'xmasBanner'; b.className = 'xmas-banner';
        b.innerHTML = '<div class="xmas-banner-inner">' +
          '<div class="xmas-orn" aria-hidden="true">\u2726 \uD83C\uDF84 \u2726 \uD83C\uDF81 \u2726 \uD83C\uDF84 \u2726</div>' +
          '<h2 class="xmas-banner-title">' + title + '</h2>' +
          (before && days > 0 ? '<div class="xmas-banner-days">' + days + (days === 1 ? ' day' : ' days') + ' to Christmas</div>' : '') +
          '<p class="xmas-banner-sub">' + sub + '</p>' +
          '<div class="xmas-chips"><span class="xmas-chips-label">Gift ideas:</span>' + chips + '</div>' +
          '<a href="deals.html?g=christmas&utm_source=site&utm_medium=banner&utm_campaign=christmas" class="xmas-banner-cta">Shop Christmas Gifts <i class="fas fa-arrow-right"></i></a></div>';
        hero.parentNode.insertBefore(b, hero);
      }
      const wp = document.getElementById('wideBfPromo');
      if (wp && !wp.classList.contains('is-bf')) {
        const set = (id, html) => { const e = document.getElementById(id); if (e) e.innerHTML = html; };
        wp.classList.add('is-xmas');
        set('wpTag', '🎁 Christmas');
        set('wpTitle', 'The gift they will use every day');
        set('wpText', 'Treat your family to a TV, AC, fridge or washer from Samsung, TCL, Nasco and Midea. Order online and pay on delivery.');
        const b1 = document.getElementById('wpBtn1'); if (b1) { b1.href = 'deals.html?g=christmas&utm_source=site&utm_medium=wide_banner&utm_campaign=christmas'; b1.textContent = 'Shop Christmas Gifts'; }
      }
    } catch (e) {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();

/* Footer copyright year: always the current year (2026 now, 2027 from 1 January). */
(function(){
  function setYear(){ var y = new Date().getFullYear(); document.querySelectorAll('#footerYear').forEach(function(e){ e.textContent = y; }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setYear); else setYear();
})();
