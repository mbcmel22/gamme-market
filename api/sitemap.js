// Plan du site dynamique : accueil + une adresse par produit visible.
const { rest, productPath, SITE } = require('./_lib');

module.exports = async (req, res) => {
  let products = [];
  try { products = await rest('products?select=id,name,created_at&visible=eq.true&order=sort_order.asc&limit=2000'); } catch (e) { /* on publie au moins les pages fixes */ }
  const urls = [
    { loc: SITE + '/', pri: '1.0' },
    ...products.map(p => ({ loc: SITE + productPath(p), pri: '0.6' })),
    { loc: SITE + '/mentions-legales', pri: '0.2' },
    { loc: SITE + '/politique-confidentialite', pri: '0.2' }
  ];
  const x = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=3600');
  res.end(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `  <url><loc>${x(u.loc)}</loc><priority>${u.pri}</priority></url>`).join('\n')}\n</urlset>\n`);
};
