// Règles de calcul (numéros, CSV, VCF) — sans affichage ni base de données.
'use strict';
const STATUTS = ['Nouveau','Contacté','Intéressé','À relancer','En négociation','Converti','Non intéressé'];

const chiffres = t => String(t || '').replace(/\D/g, '');

// Numéro au format international, sans « + ». Renvoie '' si le numéro n'est pas sûr.
function international(tel) {
  const brut = String(tel || '').trim(), d = chiffres(brut);
  if (brut.startsWith('+')) return d.length >= 10 && d.length <= 15 && !(d.startsWith('229') && d.length !== 13) ? d : '';
  if (brut.startsWith('00')) return international('+' + d.slice(2));
  if (d.length === 10 && d.startsWith('01')) return '229' + d;
  if (d.length === 13 && d.startsWith('22901')) return d;
  return '';
}
const numeroDouteux = tel => !international(tel) || /[^\d+\s().-]/.test(tel);
const cleDoublon = tel => international(tel) || chiffres(tel);

// ---------- CSV ----------
function lireCSV(texte) {
  texte = texte.replace(/^\uFEFF/, '');
  const premiere = texte.split(/\r?\n/)[0] || '';
  const sep = [';', ',', '\t'].sort((a, b) => premiere.split(b).length - premiere.split(a).length)[0];
  const lignes = []; let ligne = [], champ = '', q = false;
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i];
    if (q) { if (c === '"') { if (texte[i + 1] === '"') { champ += '"'; i++; } else q = false; } else champ += c; }
    else if (c === '"' && champ === '') q = true;
    else if (c === sep) { ligne.push(champ); champ = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && texte[i + 1] === '\n') i++; ligne.push(champ); lignes.push(ligne); ligne = []; champ = ''; }
    else champ += c;
  }
  if (champ !== '' || ligne.length) { ligne.push(champ); lignes.push(ligne); }
  return lignes.filter(l => l.some(x => x.trim() !== ''));
}
const simple = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

function contactsDepuisCSV(texte) {
  const l = lireCSV(texte); if (!l.length) return [];
  const t = l[0].map(simple);
  const col = (...res) => { for (const r of res) { const i = t.findIndex(x => r.test(x)); if (i >= 0) return i; } return -1; };
  const iTel = col(/^(telephone|tel|numero|contact|phone|mobile)$/, /^phone 1 - value$/, /telephone|phone|numero|mobile/);
  const iNom = col(/^(nom et prenoms?|nom complet|name|full name)$/, /^(nom|last name|family name)$/);
  const iPre = col(/^(prenoms?|first name|given name)$/);
  const aEntete = iTel >= 0 || iNom >= 0 || iPre >= 0;
  const opt = { categorie: col(/^categorie$/), fonction: col(/^(fonction|profession)$/), lieu: col(/^lieu/), observations: col(/^(observations?|notes?)$/), statut: col(/^statut$/) };
  return (aEntete ? l.slice(1) : l).map(r => {
    const v = i => i >= 0 && r[i] ? r[i].trim() : '';
    const c = aEntete
      ? { nom: [v(iNom), v(iPre)].filter(Boolean).join(' '), telephone: v(iTel).split(':::')[0].trim() }
      : { nom: v(0), telephone: v(1) };
    if (aEntete) for (const k in opt) c[k] = v(opt[k]);
    return c;
  }).filter(c => c.nom || c.telephone);
}

function celluleCSV(v) {
  let s = String(v ?? '');
  // empêche un tableur d'exécuter un texte comme une formule
  if (/^[=@\t\r]/.test(s) || (/^[+-]/.test(s) && !/^[+-][\d\s().-]*$/.test(s))) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
// Espaces entre les paires : Excel garde ainsi le zéro initial.
const telTableur = t => /^0\d{9}$/.test(t) ? t.match(/\d\d/g).join(' ') : t;

function versCSV(contacts, campagnes) {
  const lignes = [['Nom et prénom','Téléphone','Campagne','Catégorie','Statut','Fonction','Lieu','Date','Observations']];
  for (const c of contacts) lignes.push([c.nom, telTableur(c.telephone), (campagnes.find(x => x.id === c.campagneId) || {}).nom, c.categorie, c.statut, c.fonction, c.lieu, c.date, c.observations]);
  return '\uFEFF' + lignes.map(l => l.map(celluleCSV).join(';')).join('\r\n') + '\r\n';
}

// ---------- VCF ----------
const echapVCF = s => String(s).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
const lireVal = s => s.replace(/\\([\\,;nN])/g, (_, c) => c.toLowerCase() === 'n' ? ' ' : c);

function versVCF(contacts) {
  return contacts.map(c => ['BEGIN:VCARD', 'VERSION:3.0', 'N:;' + echapVCF(c.nom) + ';;;', 'FN:' + echapVCF(c.nom),
    'TEL;TYPE=CELL:' + String(c.telephone).replace(/[\r\n]/g, ''), 'END:VCARD'].join('\r\n')).join('\r\n') + '\r\n';
}
function decodeQP(s) {
  const o = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '=' && /^[0-9A-F]{2}$/i.test(s.substr(i + 1, 2))) { o.push(parseInt(s.substr(i + 1, 2), 16)); i += 2; }
    else o.push(...new TextEncoder().encode(s[i]));
  }
  return new TextDecoder().decode(new Uint8Array(o));
}
function contactsDepuisVCF(texte) {
  const t = texte.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '')
    .replace(/^.*QUOTED-PRINTABLE.*(?:=\n.*)+/gim, m => m.replace(/=\n/g, ''));
  const res = []; let c = null;
  for (const l of t.split('\n')) {
    if (/^BEGIN:VCARD/i.test(l)) c = { fn: '', n: '', tels: [] };
    else if (/^END:VCARD/i.test(l)) {
      if (c) for (const tel of (c.tels.length ? c.tels : [''])) if (c.fn || c.n || tel) res.push({ nom: c.fn || c.n, telephone: tel });
      c = null;
    } else if (c) {
      const i = l.indexOf(':'); if (i < 0) continue;
      const cle = l.slice(0, i).toUpperCase(), nom = cle.split(';')[0].replace(/^.*\./, '');
      let v = l.slice(i + 1); if (cle.includes('QUOTED-PRINTABLE')) v = decodeQP(v);
      if (nom === 'FN') c.fn = lireVal(v).trim();
      if (nom === 'N') c.n = v.split(/(?<!\\);/).slice(0, 4).filter(Boolean).map(lireVal).join(' ').trim();
      if (nom === 'TEL') c.tels.push(v.replace(/^tel:/i, '').trim());
    }
  }
  return res;
}
