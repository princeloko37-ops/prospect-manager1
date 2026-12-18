'use strict';
const $ = s => document.querySelector(s);
const vue = $('#vue');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const aujourdhui = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const dateFR = d => d ? d.split('-').reverse().join('/') : '';

let db, D = { campagnes: [], contacts: [], journal: [] };
const filtres = { q: '', campagne: '', statut: '', categorie: '', tri: 'campagne' };

// ---------- Base de données locale (IndexedDB) ----------
function ouvrir() {
  return new Promise((ok, ko) => {
    const r = indexedDB.open('prospect-manager', 1);
    r.onupgradeneeded = () => ['campagnes','contacts','journal'].forEach(n => r.result.createObjectStore(n, { keyPath: 'id' }));
    r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
  });
}
function transaction(noms, action) {
  return new Promise((ok, ko) => {
    const t = db.transaction(noms, 'readwrite');
    t.oncomplete = () => ok(); t.onabort = t.onerror = () => ko(t.error);
    action(n => t.objectStore(n));
  });
}
async function charger() {
  await Promise.all(Object.keys(D).map(n => new Promise((ok, ko) => {
    const r = db.transaction(n).objectStore(n).getAll();
    r.onsuccess = () => { D[n] = r.result; ok(); }; r.onerror = () => ko(r.error);
  })));
  D.campagnes.sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
}
const activite = texte => ({ id: uid(), quand: new Date().toISOString(), texte });
async function enregistrer(magasin, objets, texte) {
  await transaction([magasin, 'journal'], s => { objets.forEach(o => s(magasin).put(o)); s('journal').put(activite(texte)); });
  await charger();
}

// ---------- Outils ----------
let minuterie;
function message(t) { const e = $('#toast'); e.textContent = t; e.classList.add('visible'); clearTimeout(minuterie); minuterie = setTimeout(() => e.classList.remove('visible'), 3500); }
function aller(h) { if (location.hash === h) afficher(); else location.hash = h; }
function telecharger(nom, contenu, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([contenu], { type })); a.download = nom;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
function sauvegarder(prefixe = 'sauvegarde') {
  telecharger(`${prefixe}-prospect-manager-${aujourdhui()}.json`, JSON.stringify({ application: 'prospect-manager', version: 1, ...D }, null, 1), 'application/json');
}
async function lireFichier(f) {
  const o = await f.arrayBuffer();
  try { return new TextDecoder('utf-8', { fatal: true }).decode(o); } catch { return new TextDecoder('windows-1252').decode(o); }
}
const campagne = id => D.campagnes.find(c => c.id === id);
const nomCampagne = id => (campagne(id) || {}).nom || 'Sans campagne';
const desCampagne = id => D.contacts.filter(c => c.campagneId === id);
function doublons(c) { const k = cleDoublon(c.telephone); return k ? D.contacts.filter(x => x.id !== c.id && cleDoublon(x.telephone) === k) : []; }
const ordonner = l => l.sort((a, b) => nomCampagne(a.campagneId).localeCompare(nomCampagne(b.campagneId), 'fr') || a.ordre - b.ordre);
const options = (liste, choisi) => liste.map(([v, t]) => `<option value="${esc(v)}"${v === choisi ? ' selected' : ''}>${esc(t)}</option>`).join('');
const optCampagnes = choisi => options(D.campagnes.map(c => [c.id, c.nom]), choisi);
const slug = s => simple(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'export';

function ligneContact(c) {
  return `<a class="carte" href="#/prospect/${esc(c.id)}"><strong>${esc(c.nom)}</strong><br>${esc(c.telephone)}<br>
  <small>${esc(nomCampagne(c.campagneId))}</small><br><span class="badge">${esc(c.statut)}</span>${c.categorie ? `<span class="badge">${esc(c.categorie)}</span>` : ''}
  ${numeroDouteux(c.telephone) ? '<span class="badge alerte">Numéro à vérifier</span>' : ''}${doublons(c).length ? '<span class="badge alerte">Doublon</span>' : ''}</a>`;
}

// ---------- Écrans ----------
const ecrans = {};

ecrans[''] = () => {
  if (!D.campagnes.length) return bienvenue();
  const n = s => D.contacts.filter(c => c.statut === s).length;
  const stat = (v, t) => `<div class="carte"><b>${v}</b>${t}</div>`;
  const pct = D.contacts.length ? Math.round(n('Converti') * 100 / D.contacts.length) : 0;
  vue.innerHTML = `<h1>Tableau de bord</h1><div class="stats">
   ${stat(D.contacts.length, 'Prospects')}${stat(D.campagnes.length, 'Campagnes')}${stat(n('Intéressé'), 'Intéressés')}
   ${stat(n('À relancer'), 'À relancer')}${stat(n('Converti'), 'Convertis')}${stat(pct + ' %', 'Taux de conversion')}</div>
   <div class="actions"><a class="btn" href="#/nouveau">+ Ajouter un prospect</a></div>
   <h2>Prospects par campagne</h2>${D.campagnes.map(c => `<a class="carte" href="#/campagne/${esc(c.id)}">${esc(c.nom)} <strong>· ${desCampagne(c.id).length}</strong></a>`).join('')}
   <h2>Par statut</h2><div class="carte">${STATUTS.map(s => `${s} : <strong>${n(s)}</strong>`).join('<br>')}</div>
   <h2>Dernières activités</h2><div class="carte">${[...D.journal].sort((a, b) => b.quand.localeCompare(a.quand)).slice(0, 6)
     .map(j => `<small>${new Date(j.quand).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</small> ${esc(j.texte)}`).join('<br>') || 'Aucune pour le moment.'}</div>`;
};

function bienvenue() {
  vue.innerHTML = `<h1>Bienvenue</h1><div class="carte">Pour installer vos campagnes, choisissez le fichier <strong>donnees-initiales.json</strong> (ou une sauvegarde) présent sur votre téléphone.
  <label>Fichier<input type="file" id="resto" accept=".json,application/json"></label></div>
  <div class="actions"><a class="btn clair" href="#/campagne-edit">Commencer avec une application vide</a></div>`;
  $('#resto').onchange = e => restaurer(e.target.files[0]);
}

ecrans.prospects = () => {
  const cats = [...new Set(D.contacts.map(c => c.categorie).filter(Boolean))].sort();
  vue.innerHTML = `<h1>Mes prospects</h1><div class="filtres">
   <input id="q" type="search" placeholder="Rechercher un nom ou un numéro" value="${esc(filtres.q)}">
   <select id="campagne" aria-label="Campagne"><option value="">Toutes les campagnes</option>${optCampagnes(filtres.campagne)}</select>
   <select id="statut" aria-label="Statut"><option value="">Tous les statuts</option>${options(STATUTS.map(s => [s, s]), filtres.statut)}</select>
   <select id="categorie" aria-label="Catégorie"><option value="">Toutes catégories</option>${options(cats.map(s => [s, s]), filtres.categorie)}</select>
   <select id="tri" aria-label="Classement">${options([['campagne','Ordre des listes'],['nom','Classer par nom'],['statut','Classer par statut']], filtres.tri)}</select></div>
   <div class="actions"><a class="btn" href="#/nouveau">+ Ajouter</a></div><div id="res"></div>`;
  const maj = () => {
    const q = simple(filtres.q), qn = /^[\d\s+().-]+$/.test(filtres.q) ? chiffres(filtres.q) : '';
    const l = ordonner(D.contacts.filter(c =>
      (!filtres.campagne || c.campagneId === filtres.campagne) && (!filtres.statut || c.statut === filtres.statut) &&
      (!filtres.categorie || c.categorie === filtres.categorie) &&
      (!q || simple(c.nom).includes(q) || (qn && chiffres(c.telephone).includes(qn)))));
    if (filtres.tri === 'nom') l.sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    if (filtres.tri === 'statut') l.sort((a, b) => STATUTS.indexOf(a.statut) - STATUTS.indexOf(b.statut));
    $('#res').innerHTML = `<small>${l.length} prospect(s)</small>` + l.map(ligneContact).join('');
  };
  for (const k in filtres) $('#' + k).oninput = e => { filtres[k] = e.target.value; maj(); };
  maj();
};

ecrans.prospect = id => {
  const c = D.contacts.find(x => x.id === id); if (!c) return aller('#/prospects');
  const i = international(c.telephone), d = doublons(c);
  const sans01 = localStorageLire('wa-sans-01') && i.startsWith('22901');
  const wa = sans01 ? '229' + i.slice(5) : i;
  const info = (t, v) => v ? `<small>${t}</small><br>${esc(v)}<br>` : '';
  vue.innerHTML = `<h1>${esc(c.nom)}</h1><div class="carte">${info('Téléphone', c.telephone)}${info('Campagne', nomCampagne(c.campagneId))}
   ${info('Catégorie', c.categorie)}${info('Fonction', c.fonction)}${info('Lieu', c.lieu)}${info('Enregistré le', dateFR(c.date))}${info('Observations', c.observations)}</div>
   ${numeroDouteux(c.telephone) ? '<div class="carte"><span class="badge alerte">Numéro à vérifier</span> Il semble incomplet ou mal écrit.</div>' : ''}
   ${d.length ? `<h2>Même numéro ailleurs</h2>${d.map(ligneContact).join('')}` : ''}
   <div class="actions"><a class="btn" href="tel:${esc(i ? '+' + i : chiffres(c.telephone))}">Appeler</a>
   ${i ? `<a class="btn" href="https://wa.me/${wa}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ''}</div>
   <label>Statut commercial<select id="st">${options(STATUTS.map(s => [s, s]), c.statut)}</select></label>
   <div class="actions"><a class="btn clair" href="#/modifier/${esc(id)}">Modifier</a><button class="btn danger" id="sup">Supprimer</button></div>`;
  $('#st').onchange = async e => { await enregistrer('contacts', [{ ...c, statut: e.target.value }], `${c.nom} : ${e.target.value}`); message('Statut enregistré'); };
  $('#sup').onclick = async () => {
    if (!confirm(`Supprimer définitivement ${c.nom} ?`)) return;
    await transaction(['contacts','journal'], s => { s('contacts').delete(id); s('journal').put(activite('Prospect supprimé : ' + c.nom)); });
    await charger(); aller('#/prospects');
  };
};

ecrans.nouveau = campId => formulaireContact(null, campId);
ecrans.modifier = id => formulaireContact(D.contacts.find(x => x.id === id));

function formulaireContact(c, campId) {
  if (!D.campagnes.length) { message('Créez d’abord une campagne'); return aller('#/campagne-edit'); }
  const v = c || { campagneId: campId || filtres.campagne || D.campagnes[0].id, statut: 'Nouveau', date: aujourdhui() };
  const champ = (n, t, type = 'text', extra = '') => `<label>${t}<input name="${n}" type="${type}" value="${esc(v[n])}" ${extra}></label>`;
  vue.innerHTML = `<h1>${c ? 'Modifier le prospect' : 'Nouveau prospect'}</h1><form id="f">
   ${champ('nom', 'Nom et prénom *', 'text', 'required')}${champ('telephone', 'Numéro de téléphone *', 'tel', 'required')}
   <label>Campagne<select name="campagneId">${optCampagnes(v.campagneId)}</select></label>
   ${champ('categorie', 'Catégorie (facultatif)')}${champ('fonction', 'Fonction ou profession (facultatif)')}${champ('lieu', 'Lieu de prospection (facultatif)')}
   ${champ('date', 'Date d’enregistrement', 'date')}
   <label>Statut<select name="statut">${options(STATUTS.map(s => [s, s]), v.statut)}</select></label>
   <label>Observations<textarea name="observations" rows="3">${esc(v.observations)}</textarea></label>
   <div class="actions"><button class="btn">Enregistrer</button></div></form>`;
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const n = Object.fromEntries(new FormData(e.target)); n.nom = n.nom.trim(); n.telephone = n.telephone.trim();
    if (!n.nom || !n.telephone) return message('Nom et numéro obligatoires');
    const o = { ...v, ...n, id: c ? c.id : uid() };
    if (!c || c.campagneId !== o.campagneId) o.ordre = Math.max(0, ...desCampagne(o.campagneId).map(x => x.ordre)) + 1;
    if ((!c || c.telephone !== o.telephone)) {
      if (numeroDouteux(o.telephone) && !confirm('Ce numéro semble incomplet ou incorrect. Enregistrer quand même ?')) return;
      const d = doublons(o);
      if (d.length && !confirm(`Ce numéro existe déjà : ${d.map(x => `${x.nom} (${nomCampagne(x.campagneId)})`).join(', ')}. Enregistrer quand même ?`)) return;
    }
    await enregistrer('contacts', [o], (c ? 'Prospect modifié : ' : 'Prospect ajouté : ') + o.nom);
    history.replaceState(null, '', '#/prospect/' + o.id); afficher(); message('Enregistré');
  };
}

ecrans.campagnes = () => {
  vue.innerHTML = `<h1>Mes campagnes</h1><div class="actions"><a class="btn" href="#/campagne-edit">+ Nouvelle campagne</a></div>
   ${D.campagnes.map(c => `<a class="carte" href="#/campagne/${esc(c.id)}"><strong>${esc(c.nom)}</strong><br><small>${esc([dateFR(c.date), c.lieu].filter(Boolean).join(' · '))}</small><br>${desCampagne(c.id).length} prospect(s)</a>`).join('')}`;
};

ecrans.campagne = id => {
  const c = campagne(id); if (!c) return aller('#/campagnes');
  const l = ordonner(desCampagne(id));
  const info = (t, v) => v ? `<small>${t}</small><br>${esc(v)}<br>` : '';
  vue.innerHTML = `<h1>${esc(c.nom)}</h1><div class="carte">${info('Date', dateFR(c.date))}${info('Lieu', c.lieu)}${info('Commercial', c.commercial)}${info('Description', c.description)}${info('Observations', c.observations)}<strong>${l.length} prospect(s)</strong></div>
   <div class="actions"><a class="btn" href="#/nouveau/${esc(id)}">+ Prospect</a><a class="btn clair" href="#/campagne-edit/${esc(id)}">Modifier</a></div>
   <div class="actions"><button class="btn clair" id="csv">Exporter CSV</button><button class="btn clair" id="vcf">Exporter VCF</button></div>
   ${l.map(ligneContact).join('')}<div class="actions"><button class="btn danger" id="sup">Supprimer la campagne</button></div>`;
  $('#csv').onclick = () => exporter('csv', id);
  $('#vcf').onclick = () => exporter('vcf', id);
  $('#sup').onclick = async () => {
    if (!confirm(`Supprimer « ${c.nom} » et ses ${l.length} prospect(s) ? Une sauvegarde sera d'abord téléchargée.`)) return;
    sauvegarder('avant-suppression');
    await transaction(['campagnes','contacts','journal'], s => { s('campagnes').delete(id); l.forEach(x => s('contacts').delete(x.id)); s('journal').put(activite('Campagne supprimée : ' + c.nom)); });
    await charger(); aller('#/campagnes');
  };
};

ecrans['campagne-edit'] = id => {
  const c = campagne(id), v = c || { date: aujourdhui() };
  const champ = (n, t, type = 'text', extra = '') => `<label>${t}<input name="${n}" type="${type}" value="${esc(v[n])}" ${extra}></label>`;
  vue.innerHTML = `<h1>${c ? 'Modifier la campagne' : 'Nouvelle campagne'}</h1><form id="f">
   ${champ('nom', 'Nom de la campagne *', 'text', 'required')}${champ('date', 'Date', 'date')}${champ('lieu', 'Lieu de prospection')}${champ('commercial', 'Nom du commercial')}
   <label>Description<textarea name="description">${esc(v.description)}</textarea></label>
   <label>Observations<textarea name="observations">${esc(v.observations)}</textarea></label>
   <div class="actions"><button class="btn">Enregistrer</button></div></form>`;
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const o = { ...v, ...Object.fromEntries(new FormData(e.target)), id: c ? c.id : uid() };
    o.nom = o.nom.trim(); if (!o.nom) return message('Le nom est obligatoire');
    await enregistrer('campagnes', [o], (c ? 'Campagne modifiée : ' : 'Campagne créée : ') + o.nom);
    history.replaceState(null, '', '#/campagne/' + o.id); afficher();
  };
};

ecrans.relances = () => {
  const l = ordonner(D.contacts.filter(c => c.statut === 'À relancer'));
  vue.innerHTML = `<h1>Relances</h1><div class="carte"><small>Prospects au statut « À relancer ». Les dates de relance et les retards arriveront en phase 2.</small></div>${l.map(ligneContact).join('') || '<p>Aucun prospect à relancer.</p>'}`;
};

ecrans.menu = () => {
  vue.innerHTML = `<h1>Menu</h1><a class="carte" href="#/importer">Importer une liste</a><a class="carte" href="#/exporter">Exporter les données</a><a class="carte" href="#/parametres">Paramètres et sauvegarde</a>`;
};

ecrans.importer = () => {
  if (!D.campagnes.length) { message('Créez d’abord une campagne'); return aller('#/campagne-edit'); }
  vue.innerHTML = `<h1>Importer une liste</h1><div class="carte"><label>Campagne de destination<select id="dest"><option value="">— Choisir —</option>${optCampagnes('')}</select></label>
   <label>Fichier CSV ou VCF<input type="file" id="fichier" accept=".csv,.vcf,text/csv,text/vcard,text/x-vcard"></label>
   <small>La lecture de photos et de fiches manuscrites (OCR) n'est pas encore disponible.</small></div><div id="apercu"></div>`;
  $('#fichier').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    const t = await lireFichier(f);
    const l = /BEGIN:VCARD/i.test(t) ? contactsDepuisVCF(t) : contactsDepuisCSV(t);
    apercu(l);
  };
  function apercu(l) {
    const vus = new Set(D.contacts.map(c => cleDoublon(c.telephone)));
    $('#apercu').innerHTML = `<h2>Vérifiez avant d'enregistrer (${l.length})</h2>` + l.map(c => {
      const k = cleDoublon(c.telephone), dbl = k && vus.has(k); vus.add(k);
      const douteux = !c.nom || numeroDouteux(c.telephone);
      // les lignes incertaines ne sont jamais cochées d'office
      return `<div class="carte ligne"><label><input type="checkbox" ${douteux || dbl ? '' : 'checked'}>Importer</label>
       <input class="n" value="${esc(c.nom)}" aria-label="Nom" placeholder="Nom"><input class="t" type="tel" value="${esc(c.telephone)}" aria-label="Téléphone" placeholder="Numéro">
       ${douteux ? '<span class="badge alerte">À vérifier</span>' : ''}${dbl ? '<span class="badge alerte">Doublon</span>' : ''}</div>`;
    }).join('') + (l.length ? '<div class="actions"><button class="btn" id="valider">Enregistrer la sélection</button></div>' : '<p>Aucun contact trouvé dans ce fichier.</p>');
    if (!l.length) return;
    $('#valider').onclick = async () => {
      const camp = $('#dest').value; if (!camp) return message('Choisissez la campagne de destination');
      let ordre = Math.max(0, ...desCampagne(camp).map(x => x.ordre));
      const choisis = [...document.querySelectorAll('.ligne')].map((el, i) => ({ el, src: l[i] })).filter(x => x.el.querySelector('[type=checkbox]').checked)
        .map(({ el, src }) => ({ categorie: '', fonction: '', lieu: '', observations: '', ...src, nom: el.querySelector('.n').value.trim(), telephone: el.querySelector('.t').value.trim(),
          statut: STATUTS.includes(src.statut) ? src.statut : 'Nouveau', id: uid(), campagneId: camp, ordre: ++ordre, date: aujourdhui() }));
      if (!choisis.length) return message('Aucune ligne cochée');
      if (choisis.some(c => !c.nom || !c.telephone)) return message('Complétez le nom et le numéro des lignes cochées');
      $('#valider').disabled = true;
      await enregistrer('contacts', choisis, `${choisis.length} contact(s) importé(s) dans ${nomCampagne(camp)}`);
      aller('#/campagne/' + camp); message(choisis.length + ' contact(s) importé(s)');
    };
  }
};

function exporter(format, id) {
  const l = ordonner(id ? desCampagne(id) : [...D.contacts]);
  const nom = `${id ? slug(nomCampagne(id)) : 'tous-les-prospects'}-${aujourdhui()}.${format}`;
  if (format === 'csv') telecharger(nom, versCSV(l, D.campagnes), 'text/csv;charset=utf-8');
  else telecharger(nom, versVCF(l), 'text/vcard;charset=utf-8');
  message(`${l.length} contact(s) exporté(s) dans Téléchargements`);
}

ecrans.exporter = () => {
  vue.innerHTML = `<h1>Exporter les données</h1><label>Que voulez-vous exporter ?<select id="quoi"><option value="">Toutes les campagnes</option>${optCampagnes('')}</select></label>
   <div class="actions"><button class="btn" id="csv">CSV (Excel)</button><button class="btn" id="vcf">VCF (répertoire)</button></div>`;
  $('#csv').onclick = () => exporter('csv', $('#quoi').value);
  $('#vcf').onclick = () => exporter('vcf', $('#quoi').value);
};

async function restaurer(f) {
  if (!f) return;
  let s;
  try {
    s = JSON.parse(await lireFichier(f));
    const texte = v => typeof v === 'string', idOk = v => texte(v) && /^[\w-]+$/.test(v);
    if (s.application !== 'prospect-manager' || !Array.isArray(s.campagnes) || !Array.isArray(s.contacts) ||
        !s.campagnes.every(c => c && idOk(c.id) && texte(c.nom)) ||
        !s.contacts.every(c => c && idOk(c.id) && texte(c.nom) && texte(c.telephone) && s.campagnes.some(k => k.id === c.campagneId))) throw 0;
    s.journal = (Array.isArray(s.journal) ? s.journal : []).filter(j => j && idOk(j.id) && texte(j.quand) && texte(j.texte));
  } catch { return message('Ce fichier n’est pas une sauvegarde Prospect Manager valide'); }
  if (D.contacts.length || D.campagnes.length) {
    if (!confirm(`Remplacer les données actuelles par ${s.contacts.length} prospect(s) ? Vos données actuelles seront d'abord sauvegardées.`)) return;
    sauvegarder('avant-restauration');
  }
  await transaction(['campagnes','contacts','journal'], m => {
    for (const n of ['campagnes','contacts','journal']) { m(n).clear(); s[n].forEach(o => m(n).put(o)); }
    m('journal').put(activite(`Données chargées : ${s.contacts.length} prospect(s)`));
  });
  await charger(); aller('#/'); message(`${s.contacts.length} prospect(s) chargé(s)`);
}

function localStorageLire(k) { try { return localStorage.getItem(k) === '1'; } catch { return false; } }

ecrans.parametres = () => {
  vue.innerHTML = `<h1>Paramètres</h1><h2>Sauvegarde</h2><div class="carte">Enregistrez régulièrement un fichier de sauvegarde et gardez une copie hors du téléphone, dans un endroit privé. Ce fichier contient vos contacts en clair.
   <div class="actions"><button class="btn" id="save">Sauvegarder maintenant</button></div>
   <label>Restaurer une sauvegarde<input type="file" id="resto" accept=".json,application/json"></label></div>
   <h2>WhatsApp</h2><div class="carte"><label><input type="checkbox" id="wa" ${localStorageLire('wa-sans-01') ? 'checked' : ''}>Numéros béninois : ouvrir WhatsApp sans le « 01 »</label><small>À cocher seulement si WhatsApp ne trouve pas un contact avec le « 01 ».</small></div>
   <h2>Confidentialité</h2><div class="carte">Vos contacts restent sur ce téléphone : l'application ne les envoie à aucun serveur. Protégez le téléphone par un code de verrouillage.</div>`;
  $('#save').onclick = () => { sauvegarder(); message('Sauvegarde placée dans Téléchargements'); };
  $('#resto').onchange = e => restaurer(e.target.files[0]);
  $('#wa').onchange = e => { try { localStorage.setItem('wa-sans-01', e.target.checked ? '1' : '0'); } catch {} };
};

function afficher() {
  const [nom = '', id] = location.hash.replace(/^#\/?/, '').split('/');
  (ecrans[nom] || ecrans[''])(id);
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('actif', a.getAttribute('href') === '#/' + nom));
  scrollTo(0, 0);
}

(async () => {
  try { db = await ouvrir(); await charger(); }
  catch { vue.textContent = 'Impossible d’ouvrir la base de données. Ouvrez l’application dans Chrome, hors navigation privée.'; return; }
  addEventListener('hashchange', afficher); afficher();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
})();
