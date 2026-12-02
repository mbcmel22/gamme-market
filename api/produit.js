// Fiche produit partageable : /p/<nom-du-produit>-<id>
// Rendue côté serveur pour que Google, WhatsApp et TikTok voient le titre, le prix et la photo.
const { rest, slugify, productPath, esc, eur, isBeauty, SITE } = require('./_lib');

const FIELDS = 'id,name,category,price,unit,qty,image_url,emoji,color';

function page({ title, desc, canonical, image, jsonld, body, status }) {
  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
${status === 404 ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${esc(canonical)}">`}
<meta name="theme-color" content="#173A2E">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta property="og:type" content="product">
<meta property="og:site_name" content="Gamme Market">
<meta property="og:locale" content="fr_FR">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:image" content="${esc(image)}">
<meta name="twitter:card" content="summary_large_image">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600;9..144,900&family=Hanken+Grotesk:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/styles.css">
${jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, '\\u003c')}</script>` : ''}
</head>
<body class="pp-body">
<header class="pp-top">
  <div class="wrap">
    <a href="/#produits" class="pp-back" aria-label="Retour aux rayons"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg><span>Rayons</span></a>
    <a href="/" class="pp-logo"><img src="/logo-paysage.webp" alt="Gamme Market · épicerie africaine à Cholet" height="40"></a>
    <a href="/#liste" class="pp-cart">Ma liste <span id="ppCount"></span></a>
  </div>
</header>
<main class="wrap pp-main">
${body}
</main>
<div class="pp-foot"><div class="wrap">
  <b>Gamme Market</b> · 53 Rue Nationale, 49300 Cholet · <a href="tel:+33784576065">07 84 57 60 65</a> · <a href="/#infos">Horaires</a> · <a href="/mentions-legales">Mentions légales</a>
</div></div>
<div class="gm-toast" id="gmToast" role="status" aria-live="polite"></div>
<script>
(function(){
  var cart=[]; try{ cart=JSON.parse(localStorage.getItem('gm_cart')||'[]')||[]; }catch(e){}
  function count(){ var el=document.getElementById('ppCount'); if(el) el.textContent = cart.length ? '('+cart.length+')' : ''; }
  function toast(t){ var el=document.getElementById('gmToast'); if(!el) return; el.textContent=t; el.classList.add('show'); clearTimeout(el._t); el._t=setTimeout(function(){el.classList.remove('show');},2600); }
  count();
  var box=document.getElementById('ppBuy'); if(!box) return;
  var p=JSON.parse(box.getAttribute('data-p')); var q=document.getElementById('ppQty');
  function setQ(v){ q.textContent = Math.max(1, v); }
  document.getElementById('ppMinus').onclick=function(){ setQ(+q.textContent-1); };
  document.getElementById('ppPlus').onclick=function(){ setQ(+q.textContent+1); };
  document.getElementById('ppAdd').onclick=function(){
    var n=+q.textContent, ex=null; for(var i=0;i<cart.length;i++){ if(cart[i].id===p.id) ex=cart[i]; }
    if(ex) ex.qty=n; else cart.push({id:p.id,name:p.name,unit:p.unit,price:p.price,emoji:p.emoji,color:p.color,image_url:p.image_url,qty:n});
    try{ localStorage.setItem('gm_cart', JSON.stringify(cart)); }catch(e){}
    count(); document.getElementById('ppDone').hidden=false;
  };
  document.getElementById('ppShare').onclick=function(){
    var url=location.href.split('#')[0], text=p.name+' chez Gamme Market, Cholet';
    if(navigator.share){ navigator.share({title:p.name,text:text,url:url}).catch(function(){}); return; }
    if(navigator.clipboard){ navigator.clipboard.writeText(url).then(function(){ toast('Lien copié : collez-le dans WhatsApp ou TikTok'); }, function(){ location.href='https://wa.me/?text='+encodeURIComponent(text+' '+url); }); }
    else location.href='https://wa.me/?text='+encodeURIComponent(text+' '+url);
  };
})();
</script>
</body>
</html>`;
}

function notFound(res) {
  res.statusCode = 404;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=60');
  res.end(page({
    title: 'Produit introuvable · Gamme Market', desc: "Ce produit n'est plus en ligne.", canonical: SITE + '/',
    image: SITE + '/og-image.png', status: 404,
    body: `<div class="pp-404"><h1>Ce produit n'est plus en ligne</h1><p>Il a peut-être changé de nom ou n'est plus vendu. Parcourez nos rayons, ou dites-nous ce qui vous manque.</p>
      <p><a class="btn" href="/#produits">Voir les rayons</a> <a class="btn ghost" href="/#suggerer">Suggérer un produit</a></p></div>`
  }));
}

module.exports = async (req, res) => {
  const slug = String((req.query && req.query.slug) || '');
  const m = slug.match(/-(\d{1,12})$/) || slug.match(/^(\d{1,12})$/);
  if (!m) return notFound(res);
  const id = m[1];
  let p, related = [];
  try {
    const rows = await rest(`products?select=${FIELDS}&id=eq.${id}&visible=eq.true&limit=1`);
    p = rows[0];
    if (p) {
      related = await rest(`products?select=${FIELDS}&category=eq.${encodeURIComponent(p.category)}&visible=eq.true&id=neq.${id}&qty=gt.0&order=sort_order.asc&limit=6`);
    }
  } catch (e) {
    res.statusCode = 503; res.setHeader('Retry-After', '30'); res.setHeader('Cache-Control', 'no-store');
    return res.end('Service momentanément indisponible. Réessayez dans un instant.');
  }
  if (!p) return notFound(res);

  const canonicalPath = productPath(p);
  if (slug !== canonicalPath.slice(3)) {           // ancien nom : redirection permanente vers la bonne adresse
    res.statusCode = 301; res.setHeader('Location', canonicalPath); res.setHeader('Cache-Control', 'public, s-maxage=300');
    return res.end();
  }
  const url = SITE + canonicalPath;
  const hasPrice = Number(p.price) > 0;
  const kg = /\bkg\b/i.test(p.unit || '');
  const stock = p.qty <= 0 ? { t: 'Épuisé', c: 'b-out', s: 'OutOfStock' } : p.qty <= 5 ? { t: 'Stock limité', c: 'b-low', s: 'LimitedAvailability' } : { t: 'En stock', c: 'b-in', s: 'InStock' };
  const rayon = isBeauty(p.category) ? { name: 'Beauté', href: '/#beaute' } : { name: 'Alimentaire', href: '/#produits' };
  const title = `${p.name}${hasPrice ? ' · ' + eur(p.price) : ''} · Gamme Market Cholet`;
  const desc = `${p.name}${p.unit ? ' (' + p.unit + ')' : ''} disponible chez Gamme Market, épicerie africaine et exotique au 53 rue Nationale à Cholet. Réservez en ligne, retirez en magasin.`;
  const image = p.image_url || SITE + '/og-image.png';
  const jsonld = {
    '@context': 'https://schema.org', '@type': 'Product', name: p.name, category: p.category, image: [image], url,
    ...(hasPrice ? { offers: { '@type': 'Offer', price: Number(p.price).toFixed(2), priceCurrency: 'EUR', availability: 'https://schema.org/' + stock.s, url,
      seller: { '@type': 'GroceryStore', name: 'Gamme Market', address: { '@type': 'PostalAddress', streetAddress: '53 Rue Nationale', postalCode: '49300', addressLocality: 'Cholet', addressCountry: 'FR' } } } } : {})
  };
  const media = p.image_url
    ? `<img src="${esc(p.image_url)}" alt="${esc(p.name)} · Gamme Market Cholet">`
    : `<span class="pp-emoji" style="background:${esc(p.color || '#EFE2CC')}">${esc(p.emoji || '🛒')}</span>`;
  const buyData = esc(JSON.stringify({ id: p.id, name: p.name, unit: p.unit, price: p.price, emoji: p.emoji, color: p.color, image_url: p.image_url }));
  const rel = related.length ? `<section class="pp-rel" aria-label="Dans le même rayon"><h2>Dans le même rayon</h2><div class="pp-rel-grid">${related.map(r => `
      <a class="pp-rel-item" href="${esc(productPath(r))}"><span class="pp-rel-img">${r.image_url ? `<img src="${esc(r.image_url)}" alt="" loading="lazy">` : `<span style="background:${esc(r.color || '#EFE2CC')}">${esc(r.emoji || '🛒')}</span>`}</span>
      <b>${esc(r.name)}</b><span>${Number(r.price) > 0 ? eur(r.price) : 'Prix en magasin'}</span></a>`).join('')}</div></section>` : '';
  const body = `
<article class="pp">
  <div class="pp-media">${media}</div>
  <div class="pp-info">
    <nav class="pp-crumbs" aria-label="Fil d'Ariane"><a href="${rayon.href}">${rayon.name}</a> › <span>${esc(p.category)}</span></nav>
    <h1>${esc(p.name)}</h1>
    <div class="pp-price">${hasPrice ? `<strong>${eur(p.price)}</strong>${kg ? '<small>le kg</small>' : ''}` : '<strong class="pp-ask">Prix en magasin</strong>'}<span class="badge ${stock.c}">${stock.t}</span></div>
    ${p.unit && !kg ? `<p class="pp-unit">${esc(p.unit)}</p>` : ''}
    <p class="pp-desc">Disponible chez Gamme Market, votre épicerie africaine et exotique au cœur de Cholet. Réservez-le en ligne : il est mis de côté et vous payez au retrait.</p>
    <div class="pp-buy" id="ppBuy" data-p="${buyData}">
      <div class="pp-qty" role="group" aria-label="Quantité"><button type="button" id="ppMinus" aria-label="Un de moins">−</button><span id="ppQty" aria-live="polite">1</span><button type="button" id="ppPlus" aria-label="Un de plus">+</button></div>
      <button type="button" class="btn" id="ppAdd">Ajouter à ma liste</button>
    </div>
    <p class="pp-done" id="ppDone" hidden>Ajouté à votre liste. <a href="/#liste">Voir ma liste et réserver</a></p>
    <button type="button" class="pp-share" id="ppShare"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4"/><path d="m15.4 6.5-6.8 4"/></svg>Partager ce produit (WhatsApp, TikTok, lien)</button>
  </div>
</article>
${rel}`;
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=3600');
  res.end(page({ title, desc, canonical: url, image, jsonld, body }));
};
