/* Combustível: ler foto do cupom. Ordem: 1) Gemini direto com a chave salva no aparelho (funciona em
   qualquer endereço, inclusive frotamaster.com.br); 2) leitura inteligente do Lovable (usuário logado);
   3) leitura local no próprio computador. Pré-preenche o formulário para conferência e descarta a foto.
   Nada é salvo antes de clicar em Salvar. */
(function () {
  'use strict';
  var BASE = 'vendor/';
  var CHAVE_LS = 'fmGeminiKey';
  function el(id) { return document.getElementById(id); }
  function N(p) { return String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  function carregarScript(src, pronto) {
    if (pronto()) return Promise.resolve();
    return new Promise(function (ok, err) {
      var anterior = document.querySelector('script[data-cupom-lib="' + src + '"]');
      if (anterior) { anterior.addEventListener('load', ok, { once:true }); anterior.addEventListener('error', err, { once:true }); return; }
      var s = document.createElement('script'); s.src = src; s.dataset.cupomLib = src; s.onload = ok; s.onerror = err; document.head.appendChild(s);
    });
  }
  function num(s) {
    s = String(s || '').replace(/\s/g, '').replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(/S/g, '5').replace(/B/g, '8');
    s = s.replace(/[^\d.,-]/g, '');
    if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
    else if ((s.match(/\./g) || []).length > 1) { var k = s.lastIndexOf('.'); s = s.slice(0, k).replace(/\./g, '') + s.slice(k); }
    return parseFloat(s) || 0;
  }
  function carregarLib() {
    if (window.Tesseract) return Promise.resolve();
    return carregarScript(BASE + 'tesseract.min.js', function () { return !!window.Tesseract; });
  }

  /* ---------- Melhoria da imagem ---------- */
  function nomeExt(arquivo) { var m = String(arquivo && arquivo.name || '').toLowerCase().match(/\.([a-z0-9]+)$/); return m ? m[1] : ''; }
  function ehHeic(arquivo) { return /heic|heif/i.test(arquivo.type || '') || /^(heic|heif)$/.test(nomeExt(arquivo)); }
  function ehPdf(arquivo) { return arquivo.type === 'application/pdf' || nomeExt(arquivo) === 'pdf'; }
  function blobCanvas(canvas, tipo, qualidade) {
    return new Promise(function (ok, err) { canvas.toBlob(function (blob) { if (blob) ok(blob); else err(new Error('Não foi possível preparar a imagem.')); }, tipo || 'image/jpeg', qualidade || .92); });
  }
  function converterHeic(arquivo, aviso) {
    aviso('Convertendo a foto HEIC/HEIF...');
    return carregarScript(BASE + 'heic2any.min.js', function () { return typeof window.heic2any === 'function'; }).then(function () {
      return window.heic2any({ blob:arquivo, toType:'image/jpeg', quality:.94 });
    }).then(function (resultado) { return Array.isArray(resultado) ? resultado[0] : resultado; }).catch(function () {
      throw new Error('HEIC_CONVERSAO');
    });
  }
  function converterPdf(arquivo, aviso) {
    aviso('Convertendo a primeira página do PDF...');
    return carregarScript(BASE + 'pdf.min.js', function () { return !!window.pdfjsLib; }).then(function () {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = BASE + 'pdf.worker.min.js';
      return arquivo.arrayBuffer();
    }).then(function (buffer) { return window.pdfjsLib.getDocument({ data:buffer }).promise; }).then(function (pdf) {
      if (!pdf.numPages) throw new Error('PDF_VAZIO');
      return pdf.getPage(1);
    }).then(function (pagina) {
      var inicial = pagina.getViewport({ scale:1 }), escala = Math.min(3, 2600 / Math.max(inicial.width, inicial.height));
      var vista = pagina.getViewport({ scale:Math.max(1.5, escala) }), canvas = document.createElement('canvas');
      canvas.width = Math.ceil(vista.width); canvas.height = Math.ceil(vista.height);
      return pagina.render({ canvasContext:canvas.getContext('2d'), viewport:vista }).promise.then(function () { return blobCanvas(canvas); });
    }).catch(function (e) {
      if (e && e.message === 'PDF_VAZIO') throw e;
      throw new Error('PDF_CONVERSAO');
    });
  }
  function prepararArquivo(arquivo, aviso) {
    if (arquivo.size > 20 * 1024 * 1024) return Promise.reject(new Error('ARQUIVO_GRANDE'));
    if (ehHeic(arquivo)) return converterHeic(arquivo, aviso);
    if (ehPdf(arquivo)) return converterPdf(arquivo, aviso);
    var ext = nomeExt(arquivo), permitido = /^image\//.test(arquivo.type || '') || /^(jpg|jpeg|png|webp|bmp|gif)$/.test(ext);
    if (!permitido) return Promise.reject(new Error('FORMATO_INVALIDO'));
    return Promise.resolve(arquivo);
  }
  function carregarImagem(arquivo, aviso) {
    return prepararArquivo(arquivo, aviso).then(function (preparado) { return new Promise(function (ok, err) {
      var url = URL.createObjectURL(preparado), img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); ok(img); };
      img.onerror = function () { URL.revokeObjectURL(url); err(new Error('IMAGEM_INVALIDA')); };
      img.src = url;
    }); });
  }
  function canvasDe(img, graus) {
    var alvo = 2600, w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    var esc = Math.min(3, Math.max(1, alvo / Math.max(w, h)));
    if (Math.max(w, h) > alvo) esc = alvo / Math.max(w, h);
    var W = Math.round(w * esc), H = Math.round(h * esc), gira = graus === 90 || graus === 270;
    var c = document.createElement('canvas'); c.width = gira ? H : W; c.height = gira ? W : H;
    var x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
    x.translate(c.width / 2, c.height / 2); x.rotate((graus || 0) * Math.PI / 180); x.drawImage(img, -W / 2, -H / 2, W, H);
    return c;
  }
  function recortar(c, inicio, fim) {
    var y = Math.max(0, Math.round(c.height * inicio)), h = Math.max(1, Math.round(c.height * (fim - inicio)));
    var margem = Math.round(c.width * 0.025), r = document.createElement('canvas');
    r.width = c.width - margem * 2; r.height = h;
    r.getContext('2d').drawImage(c, margem, y, r.width, h, 0, 0, r.width, h);
    return r;
  }
  function tratar(c, modo) {
    var x = c.getContext('2d'), W = c.width, H = c.height, d = x.getImageData(0, 0, W, H), p = d.data, g = new Float32Array(W * H), i;
    for (i = 0; i < W * H; i++) g[i] = 0.299 * p[i * 4] + 0.587 * p[i * 4 + 1] + 0.114 * p[i * 4 + 2];
    // contraste: estica entre percentis 2% e 98%
    var hist = new Array(256).fill(0); for (i = 0; i < g.length; i++) hist[g[i] | 0]++;
    var lo = 0, hi = 255, acc = 0; for (i = 0; i < 256; i++) { acc += hist[i]; if (acc > g.length * 0.02) { lo = i; break; } }
    acc = 0; for (i = 255; i >= 0; i--) { acc += hist[i]; if (acc > g.length * 0.02) { hi = i; break; } }
    var r = Math.max(1, hi - lo); for (i = 0; i < g.length; i++) g[i] = Math.max(0, Math.min(255, (g[i] - lo) * 255 / r));
    if (modo === 'binario') {
      // limiar adaptativo (média local por imagem integral)
      var S = new Float64Array((W + 1) * (H + 1)), yy, xx;
      for (yy = 1; yy <= H; yy++) { var lin = 0; for (xx = 1; xx <= W; xx++) { lin += g[(yy - 1) * W + xx - 1]; S[yy * (W + 1) + xx] = S[(yy - 1) * (W + 1) + xx] + lin; } }
      var raio = Math.max(8, Math.round(Math.min(W, H) / 40));
      for (yy = 0; yy < H; yy++) for (xx = 0; xx < W; xx++) {
        var x1 = Math.max(0, xx - raio), y1 = Math.max(0, yy - raio), x2 = Math.min(W, xx + raio + 1), y2 = Math.min(H, yy + raio + 1);
        var soma = S[y2 * (W + 1) + x2] - S[y1 * (W + 1) + x2] - S[y2 * (W + 1) + x1] + S[y1 * (W + 1) + x1];
        var media = soma / ((x2 - x1) * (y2 - y1)); g[yy * W + xx] = g[yy * W + xx] < media - 10 ? 0 : 255;
      }
    } else if (modo === 'nitido') {
      var o = new Float32Array(g); for (var y = 1; y < H - 1; y++) for (var z = 1; z < W - 1; z++) { var k = y * W + z; o[k] = Math.max(0, Math.min(255, 5 * g[k] - g[k - 1] - g[k + 1] - g[k - W] - g[k + W])); } g = o;
    }
    for (i = 0; i < g.length; i++) { p[i * 4] = p[i * 4 + 1] = p[i * 4 + 2] = g[i]; p[i * 4 + 3] = 255; }
    x.putImageData(d, 0, 0); return c;
  }

  /* ---------- Extração dos dados ---------- */
  var TIPOS = [
    [/S[\s-]?[1I][0O]\b|DIESEL\s*S\s*[1I][0O]/, 'Diesel S10'], [/S[\s-]?500|S-?5OO/, 'Diesel S500'],
    [/DIESEL|OLEO\s*DIESEL/, 'Diesel S500'], [/GASOLINA|GAS\.?\s*(COMUM|ADIT)/, 'Gasolina'], [/ETANOL|ALCOOL/, 'Etanol']
  ];
  function valores(T, rotulos, padrao) {
    var re = new RegExp('(?:' + rotulos + ')[^\\d\\n]{0,15}(' + padrao + ')', 'g'), m, out = [];
    while ((m = re.exec(T))) out.push(num(m[1]));
    return out;
  }
  function extrair(txt) {
    var T = txt.toUpperCase().replace(/[“”"]/g, ' '), d = {};
    var m = T.match(/\b([0-3]?\d)[\/.-]([01]?\d)[\/.-](20\d{2}|\d{2})\b/);
    if (m) {
      var a = m[3].length === 2 ? '20' + m[3] : m[3];
      var mes = ('0' + m[2]).slice(-2), dia = ('0' + m[1]).slice(-2);
      if (+mes >= 1 && +mes <= 12 && +dia >= 1 && +dia <= 31) d.data = a + '-' + mes + '-' + dia;
    }
    for (var t = 0; t < TIPOS.length; t++) if (TIPOS[t][0].test(T)) { d.tipo = TIPOS[t][1]; break; }
    var NUM = '\\d{1,4}[.,]\\d{1,3}';
    var litros = valores(T, 'LITROS|LITRO|QTDE?\\.?|QUANT[A-Z.]*|VOLUME|VOL\\.?', NUM);
    var m2, re = /(\d{1,4}[.,]\d{2,3})\s*(?:L\b|LT\b|LTS\b|LITROS)/g; while ((m2 = re.exec(T))) litros.push(num(m2[1]));
    var unit = valores(T, 'R\\$\\s*\\/\\s*L|PRE[CÇ]O\\s*(?:UNIT[A-Z.]*|\\/\\s*L|LITRO|POR\\s*LITRO)?|VL\\.?\\s*UNIT[A-Z.]*|V\\.\\s*UNIT|UNIT[A-Z.]*|UN\\.', '\\d{1,2}[.,]\\d{2,4}');
    var totais = valores(T, 'VALOR\\s*TOTAL|TOTAL\\s*A\\s*PAGAR|VALOR\\s*A\\s*PAGAR|TOTAL\\s*R\\$|TOTAL|VALOR\\s*PAGO|DINHEIRO|CART[AÃ]O', '\\d{1,3}(?:\\.\\d{3})*[.,]\\d{2}');
    litros = litros.filter(function (v) { return v > 0.5 && v < 2000; });
    unit = unit.filter(function (v) { return v > 0.5 && v < 20; });
    totais = totais.filter(function (v) { return v > 1 && v < 100000; });
    // Cupom NFC-e: os dados do abastecimento normalmente ficam em uma linha da tabela
    // Descrição | Qtde | UN | Vl Unit | Total. Diesel tem prioridade sobre ARLA.
    var linhasProduto = T.split(/\n/).filter(function (linha) { return /DIESEL|GASOLINA|ETANOL|ALCOOL/.test(linha); });
    var produto = null;
    linhasProduto.forEach(function (linha) {
      var limpo = linha.replace(/^\s*\d{6,14}\s+/, '').replace(/S[\s-]?[1I]O\b/g, 'S10').replace(/S[\s-]?[1I]0\b/g, 'S10').replace(/S[\s-]?5[O0]0\b/g, 'S500');
      var depois = limpo.replace(/^.*?(?:DIESEL(?:\s+S(?:10|500))?|GASOLINA(?:\s+COMUM)?|ETANOL|ALCOOL)\s*/i, '');
      depois = depois.replace(/\bB[I1]\b/g, ' ').replace(/(\d)[.,]\s+(\d)/g, '$1,$2').replace(/(\d)\s*[.,]\s*(\d{2})\b/g, '$1,$2').replace(/[|¦]/g, ' ').replace(/(\d,\d{2,3})\.(?=\s)/g, '$1 ');
      var ml = depois.match(/(?:B[I1]\s*)?(\d{1,4}(?:[.,]\d{1,3})?)\s*(?:L|LT|LTS|1)?\s+(\d{1,2}[.,]\d{2,4})\s+(\d{1,3}(?:\.\d{3})*[.,]\d{2})/);
      if (!ml) {
        var ns = depois.match(/\d{1,4}(?:[.,]\d{1,3})?/g) || [];
        for (var ni = 0; ni + 2 < ns.length; ni++) {
          var q = num(ns[ni]), u = num(ns[ni + 1]), tt = num(ns[ni + 2]);
          if (q >= 100 && q < 2000 && u > 1 && u < 20 && tt > 10 && Math.abs(q * u - tt) > Math.max(0.2, tt * 0.012)) {
            var candidatosQ = [q / 10, q / 100, q / 1000];
            for (var qi = 0; qi < candidatosQ.length; qi++) if (Math.abs(candidatosQ[qi] * u - tt) <= Math.max(0.2, tt * 0.012)) { q = candidatosQ[qi]; break; }
          }
          if (q > 1 && q < 2000 && u > 1 && u < 20 && tt > 10 && Math.abs(q * u - tt) <= Math.max(0.2, tt * 0.012)) { ml = [null, String(q), String(u), String(tt)]; break; }
        }
      }
      if (!ml) return;
      var candidato = { l: q || num(ml[1]), u: num(ml[2]), t: num(ml[3]), linha: linha };
      candidato.dif = Math.abs(candidato.l * candidato.u - candidato.t);
      if (candidato.l > 1 && candidato.l < 2000 && candidato.u > 1 && candidato.u < 20 && candidato.dif <= Math.max(0.2, candidato.t * 0.012) && (!produto || candidato.dif < produto.dif)) produto = candidato;
    });
    if (produto) {
      d.litros = produto.l; d.valorLitro = produto.u; d.total = produto.t; d.conferido = true;
      d.totalItemLido = produto.t;
      if (/S\s*10|S10|S1O/.test(produto.linha)) d.tipo = 'Diesel S10';
      else if (/S\s*500|S500|S5OO/.test(produto.linha)) d.tipo = 'Diesel S500';
      else if (/DIESEL/.test(produto.linha)) d.tipo = 'Diesel S500';
    }
    // ARLA 32 no mesmo cupom: lido à parte, vira outro lançamento
    var linhasT = T.split(/\n/);
    linhasT.forEach(function (linha, li) {
      if (d.arla || !/ARLA|AGENTE\s*RED/.test(linha)) return;
      // números do item podem cair na linha de baixo do nome (cupom em duas linhas)
      if (linhasT[li + 1] && !/DIESEL|GASOLINA|ETANOL|ALCOOL/.test(linhasT[li + 1])) linha = linha + ' ' + linhasT[li + 1];
      var ns = (linha.replace(/ARLA\s*-?\s*32/g, 'ARLA').replace(/^\s*\d{6,14}\s+/, '').replace(/(\d)\s*[.,]\s*(\d{2,3})\b/g, '$1,$2').match(/\d{1,4}(?:[.,]\d{1,3})?/g) || []);
      for (var ai = 0; ai + 2 < ns.length; ai++) {
        var aq = num(ns[ai]), au = num(ns[ai + 1]), at = num(ns[ai + 2]);
        if (aq > 0.5 && aq < 2000 && au > 0.5 && au < 20 && at > 1 && Math.abs(aq * au - at) <= Math.max(0.2, at * 0.012)) { d.arla = { litros: aq, valorLitro: au, total: at }; break; }
      }
    });
    if (!d.tipo && /ARLA/.test(T)) d.tipo = 'Arla32';
    // conferência: litros × preço = total
    var melhor = null;
    litros.forEach(function (l) { unit.forEach(function (u) { totais.forEach(function (tt) { var dif = Math.abs(l * u - tt); if (dif <= Math.max(0.1, tt * 0.005) && (!melhor || dif < melhor.dif)) melhor = { l: l, u: u, t: tt, dif: dif }; }); }); });
    if (!produto && melhor) { d.litros = melhor.l; d.valorLitro = melhor.u; d.total = melhor.t; d.conferido = true; }
    else if (!produto) {
      d.litros = litros[0]; d.valorLitro = unit[0]; d.total = totais.length ? Math.max.apply(null, totais) : 0;
      if (d.litros && d.total && !d.valorLitro) d.valorLitro = Math.round(d.total / d.litros * 1000) / 1000;
      if (!d.litros && d.total && d.valorLitro) d.litros = Math.round(d.total / d.valorLitro * 100) / 100;
      if (d.litros && d.valorLitro && d.total && Math.abs(d.litros * d.valorLitro - d.total) > Math.max(0.1, d.total * 0.01)) d.divergente = true;
    }
    m = T.match(/\b(?:KM|KH|HOD[OÔ0]METRO|ODOMETRO|QUILOMETRAGEM)\s*[:.]?\s*(\d{1,3}(?:\.\d{3})+|\d{4,7})\b/);
    if (m) d.km = String(m[1]).replace(/\D/g, '');
    var placas = [], rp = /\b([A-Z0-9]{3})[\s-]?([0-9OIBS][A-Z0-9][0-9OIBS]{2})\b/g;
    while ((m = rp.exec(T))) { var le = m[1].replace(/0/g, 'O').replace(/1/g, 'I').replace(/5/g, 'S').replace(/8/g, 'B'), nu = m[2], cor = nu[0].replace(/O/g, '0').replace(/I/g, '1').replace(/S/g, '5').replace(/B/g, '8') + nu[1] + nu.slice(2).replace(/O/g, '0').replace(/I/g, '1').replace(/S/g, '5').replace(/B/g, '8'); if (/^[A-Z]{3}$/.test(le)) placas.push(le + cor); }
    d.placas = placas;
    m = T.match(/CNPJ\s*[:.]?\s*(\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2})/); if (m) d.cnpj = m[1];
    var linhas = txt.split(/\n/).map(function (l) { return l.trim(); }).filter(function (l) { return l.length > 3 && /[A-Za-z]{3}/.test(l); });
    var p = linhas.filter(function (l) { return /AUTO\s*POSTO|POSTO|COMBUST|DERIVADOS|PETROL|LTDA|EIRELI|\bME\b/i.test(l) && !/CONSUMIDOR|CLIENTE|CARGAS/i.test(l); })[0] || linhas[0];
    if (p) d.posto = p.replace(/[^\wÀ-ú .&-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
    return d;
  }
  function unirDados(destino, novo) {
    if (!novo) return destino;
    ['data', 'posto', 'cnpj', 'km'].forEach(function (k) { if (!destino[k] && novo[k]) destino[k] = novo[k]; });
    if ((!destino.placas || !destino.placas.length) && novo.placas && novo.placas.length) destino.placas = novo.placas.slice();
    if (novo.conferido && (!destino.conferido || !destino.litros)) {
      destino.litros = novo.litros; destino.valorLitro = novo.valorLitro; destino.total = novo.total; destino.conferido = true; destino.divergente = false;
      destino.totalItemLido = novo.totalItemLido;
    } else if (novo.totalItemLido && novo.totalItemLido === destino.total) destino.totalItemLido = novo.totalItemLido;
    if (!destino.arla && novo.arla) destino.arla = novo.arla;
    if (novo.tipo && novo.tipo !== 'Arla32' && (!destino.tipo || destino.tipo === 'Arla32' || (destino.tipo === 'Diesel S500' && novo.tipo === 'Diesel S10'))) destino.tipo = novo.tipo;
    return destino;
  }
  function pontuar(d) {
    var s = 0; ['data', 'tipo', 'litros', 'valorLitro', 'total', 'km', 'posto'].forEach(function (k) { if (d[k]) s += 2; });
    if (d.placas && d.placas.length) s += 2; if (d.conferido) s += 8; if (d.divergente) s -= 3; return s;
  }

  /* ---------- Placa: aceita 1 caractere diferente ---------- */
  function dist(a, b) { if (a.length !== b.length) return 9; var n = 0; for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) n++; return n; }
  function escolherVeiculo(sel, placas) {
    if (!sel || !placas || !placas.length) return null;
    var melhor = null;
    Array.prototype.forEach.call(sel.options, function (o) {
      var alvo = N(o.value || o.text).slice(0, 7); if (alvo.length !== 7) return;
      placas.forEach(function (p) { var dd = dist(N(p), alvo); if (dd <= 1 && (!melhor || dd < melhor.d)) melhor = { o: o, d: dd }; });
    });
    return melhor;
  }

  /* ---------- Leitura com várias tentativas ---------- */
  function ler(contexto, aviso) {
    var worker, img;
    return carregarLib().then(function () { return contexto.obterImagem(); }).then(function (i) {
      img = i;
      return Tesseract.createWorker('por', 1, { workerPath: BASE + 'tesseract/worker.min.js', corePath: BASE + 'tesseract/tesseract-core-simd-lstm.wasm.js', langPath: BASE + 'tesseract' });
    }).then(function (w) {
      worker = w;
      var tentativas = [
        { g: 0, modo: 'nitido', psm: '4', area: [0, 1] },
        { g: 0, modo: 'binario', psm: '6', area: [.12, .44] },
        { g: 0, modo: 'nitido', psm: '6', area: [.12, .44] },
        { g: 0, modo: 'cinza', psm: '6', area: [.12, .44] },
        { g: 0, modo: 'cinza', psm: '4', area: [.15, .38] },
        { g: 0, modo: 'nitido', psm: '6', area: [.62, 1] },
        { g: 0, modo: 'cinza', psm: '6', area: [0, 1] },
        { g: 90, modo: 'binario', psm: '6', area: [0, 1] }, { g: 270, modo: 'binario', psm: '6', area: [0, 1] }, { g: 180, modo: 'binario', psm: '6', area: [0, 1] }
      ], melhor = null, combinado = {}, n = 0;
      function proxima() {
        if (n >= tentativas.length || (melhor && melhor.pontos >= 20)) return Promise.resolve(melhor);
        var t = tentativas[n++]; aviso('Lendo a foto... tentativa ' + n + ' de ' + tentativas.length);
        var base = canvasDe(img, t.g), c = t.area[0] || t.area[1] !== 1 ? recortar(base, t.area[0], t.area[1]) : base;
        c = tratar(c, t.modo);
        return worker.setParameters({ tessedit_pageseg_mode: t.psm, preserve_interword_spaces: '1' }).then(function () { return worker.recognize(c); }).then(function (r) {
          var txt = (r && r.data && r.data.text) || '', d = extrair(txt), pts = pontuar(d);
          unirDados(combinado, d);
          if (!melhor || pts > melhor.pontos) { if (melhor) melhor.canvas = null; melhor = { dados: d, pontos: pts, canvas: c }; }
          // As quatro primeiras leituras cobrem cupom inteiro, tabela e rodapé; só gira se ainda estiver fraca.
          if (n === 7 && pontuar(combinado) >= 16) n = tentativas.length;
          return proxima();
        });
      }
      return proxima().then(function () { if (!melhor) return null; melhor.dados = unirDados(combinado, melhor.dados); melhor.pontos = pontuar(melhor.dados); return melhor; });
    }).then(function (res) { if (worker) worker.terminate(); img = null; return res; }, function (e) { if (worker) worker.terminate(); throw e; });
  }

  /* ---------- Interpreta a resposta do Gemini (mesmo formato nas duas leituras) ---------- */
  var PROMPT_IA = 'Você lê cupons fiscais de abastecimento de combustível do Brasil.\n' +
    'Responda SOMENTE com um JSON, sem texto extra, no formato:\n' +
    '{"data":"AAAA-MM-DD ou vazio","posto":"razão social do posto ou vazio","cnpj":"CNPJ do posto ou vazio","placa":"placa do veículo sem traço ou vazio","km":número ou null,"tipo":"um de: Diesel S10, Diesel S500, Gasolina, Etanol, Arla32, ou vazio","litros":número ou null,"valorLitro":número ou null,"total":número ou null,"arla":{"litros":número,"valorLitro":número,"total":número} ou null}\n' +
    'Os campos tipo/litros/valorLitro/total são do combustível. Se o cupom também tiver ARLA 32, coloque o ARLA só em "arla". Se o cupom tiver apenas ARLA 32, use tipo Arla32 e deixe "arla" null.\n' +
    'BIODIESEL S10 ou DIESEL S10 = Diesel S10. A placa pode vir como "PLACA:" e o KM como "ODOM:" ou "KM:" no rodapé. Litros = QTD (ex.: 203,280 L), valorLitro = VL.UNIT, total = TOTAL da mesma linha; nunca use o Valor Total do cupom.\n' +
    'Use ponto como separador decimal. Leia a data e o ano exatamente como estão impressos no cupom, mesmo que o ano seja diferente do atual; não atualize o ano por conta própria. Não invente: deixe vazio/null o que não estiver legível.';
  function interpretarIA(x, canvas) {
    function n(v) { var k = typeof v === 'number' ? v : num(String(v || '')); return k > 0 ? k : 0; }
    var d = { data: /^\d{4}-\d{2}-\d{2}$/.test(x.data || '') ? x.data : '', posto: String(x.posto || '').trim(), cnpj: String(x.cnpj || '').trim(), placas: x.placa ? [N(x.placa)] : [], km: n(x.km) ? String(Math.round(n(x.km))) : '', tipo: String(x.tipo || '').trim(), litros: n(x.litros), valorLitro: n(x.valorLitro), total: n(x.total) };
    if (d.litros && d.valorLitro && d.total) { if (Math.abs(d.litros * d.valorLitro - d.total) <= Math.max(0.1, d.total * 0.005)) d.conferido = true; else d.divergente = true; }
    var xa = x.arla || x.ARLA || x.arla32 || x.Arla32;
    if (xa && n(xa.litros) && n(xa.total)) d.arla = { litros: n(xa.litros), valorLitro: n(xa.valorLitro) || Math.round(n(xa.total) / n(xa.litros) * 1000) / 1000, total: n(xa.total) };
    if (d.tipo === 'Arla32') d.arla = null;
    if (!d.litros && d.arla) { d.tipo = 'Arla32'; d.litros = d.arla.litros; d.valorLitro = d.arla.valorLitro; d.total = d.arla.total; d.arla = null; }
    d.totalItemLido = d.total; // Na resposta da IA, total é da linha do produto, não do rodapé.
    if (!d.litros && !d.total && !d.data) throw new Error('cupom não reconhecido');
    return { dados: d, canvas: canvas };
  }
  // Contexto exclusivo desta leitura: reaproveita conversão, imagem e JPEG sem guardar a foto.
  function criarContexto(arquivo, aviso) {
    var imagem, preparada;
    return {
      obterImagem: function () {
        if (!imagem) imagem = carregarImagem(arquivo, aviso);
        return imagem;
      },
      obterIA: function () {
        if (!preparada) preparada = this.obterImagem().then(function (img) {
          var k = Math.min(1, 1600 / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
          var canvas = document.createElement('canvas');
          canvas.width = Math.round((img.naturalWidth || img.width) * k); canvas.height = Math.round((img.naturalHeight || img.height) * k);
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          return { canvas: canvas, jpeg: canvas.toDataURL('image/jpeg', 0.85) };
        });
        return preparada;
      },
      liberar: function () { arquivo = null; imagem = null; preparada = null; }
    };
  }

  // O limite cobre rede e corpo da resposta. Uma resposta tardia nunca preenche o formulário.
  function comPrazo(tarefa, ms, mensagem) {
    return new Promise(function (ok, err) {
      var encerrada = false, controle = typeof AbortController === 'function' ? new AbortController() : null;
      var timer = setTimeout(function () {
        if (encerrada) return;
        encerrada = true;
        if (controle) controle.abort();
        err(new Error(mensagem));
      }, ms);
      Promise.resolve().then(function () { return tarefa(controle ? controle.signal : undefined); }).then(function (valor) {
        if (encerrada) return;
        encerrada = true; clearTimeout(timer); ok(valor);
      }, function (e) {
        if (encerrada) return;
        encerrada = true; clearTimeout(timer); err(e);
      });
    });
  }

  /* ---------- Leitura inteligente direta no Gemini, com a chave salva no aparelho ---------- */
  function chaveGemini() { try { return String(localStorage.getItem(CHAVE_LS) || '').trim(); } catch (e) { return ''; } }
  function lerGeminiDireto(contexto, aviso) {
    var chave = chaveGemini();
    if (!chave) return Promise.reject(new Error('sem chave do Gemini'));
    return contexto.obterIA().then(function (foto) {
      aviso('Lendo o cupom com o Gemini 2.5 Flash (limite de 35 s)...');
      var corpo = {
        contents: [{ parts: [
          { text: PROMPT_IA },
          { inline_data: { mime_type: 'image/jpeg', data: foto.jpeg.split(',')[1] } }
        ] }],
        generationConfig: {
          temperature: 0,
          responseMimeType: 'application/json',
          // Mantém raciocínio para a tabela e o rodapé, sem processamento aberto indefinidamente.
          thinkingConfig: { thinkingBudget: 1024 }
        }
      };
      // Modelo fixo, sem tentativas em cascata nem troca automática por modelos Lite/antigos.
      return comPrazo(function (signal) {
        return fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent', {
          method: 'POST', signal: signal,
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': chave }, body: JSON.stringify(corpo)
        }).then(function (r) {
          return r.json().catch(function () { return {}; }).then(function (j) {
            if (!r.ok) {
              var msg = (j && j.error && j.error.message) || '';
              if (r.status === 400 && /key|API_KEY/i.test(msg)) throw new Error('chave do Gemini inválida — confira a chave salva');
              if (r.status === 403) throw new Error('chave do Gemini sem permissão — confira a chave salva');
              if (r.status === 429) throw new Error('limite de leituras do Gemini atingido — tente de novo em instantes');
              throw new Error('Gemini não respondeu (' + r.status + ')');
            }
            var texto = '';
            try { texto = String(j.candidates[0].content.parts.filter(function (p) { return !p.thought; }).map(function (p) { return p.text || ''; }).join('')); } catch (e) { texto = ''; }
            var m = texto.match(/\{[\s\S]*\}/);
            if (!m) throw new Error('cupom não reconhecido');
            var obj; try { obj = JSON.parse(m[0]); } catch (e) { throw new Error('resposta do Gemini ilegível'); }
            return interpretarIA(obj, foto.canvas);
          });
        });
      }, 35000, 'Gemini excedeu 35 s de espera');
    });
  }

  /* ---------- Leitura inteligente (Gemini via Lovable), só para usuário logado ---------- */
  function lerIA(contexto, aviso) {
    if (!/^https?:$/.test(location.protocol)) return Promise.reject(new Error('sistema aberto fora da internet'));
    var u = window.firebase && firebase.auth && firebase.auth().currentUser;
    if (!u) return Promise.reject(new Error('faça login'));
    return contexto.obterIA().then(function (foto) {
      aviso('Lendo pela alternativa inteligente do Lovable (limite de 25 s)...');
      return comPrazo(function (signal) {
        return u.getIdToken().then(function (token) {
          if (signal && signal.aborted) throw new Error('leitura alternativa cancelada');
          // Fora do Lovable (ex.: frotamaster.com.br) usa o servidor publicado do Lovable.
          var base = /(\.lovable\.app|\.lovableproject\.com|localhost)$/.test(location.hostname) ? '' : 'https://project--db537476-20d3-42a5-90a4-7109290f0111.lovable.app';
          return fetch(base + '/api/public/ler-cupom', { method: 'POST', signal: signal, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ imagem: foto.jpeg }) });
        }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok || !j.dados) throw new Error({ LOGIN: 'faça login novamente', CREDITOS: 'créditos de IA esgotados', LIMITE: 'muitas leituras seguidas' }[j.erro] || 'sem resposta'); return j.dados; }); })
          .then(function (x) { return interpretarIA(x, foto.canvas); });
      }, 25000, 'leitura alternativa excedeu 25 s de espera');
    });
  }

  /* ---------- Conferir o ano antes de preencher, independentemente do leitor ---------- */
  function conferirAnoCupom(d) {
    var original = String(d.data || ''), partes = original.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    var atual = new Date().getFullYear();
    if (!partes || +partes[1] === atual) return Promise.resolve('');
    var corrigida = atual + '-' + partes[2] + '-' + partes[3];
    var teste = new Date(atual, +partes[2] - 1, +partes[3]);
    var valida = teste.getFullYear() === atual && teste.getMonth() === +partes[2] - 1 && teste.getDate() === +partes[3];
    return new Promise(function (resolver) {
      var dialogo = document.createElement('dialog');
      dialogo.className = 'border rounded shadow p-3';
      dialogo.style.cssText = 'max-width:480px;width:calc(100% - 32px);';
      dialogo.setAttribute('aria-labelledby', 'cFotoAnoTitulo');
      dialogo.setAttribute('aria-describedby', 'cFotoAnoTexto');
      dialogo.innerHTML = '<h2 id="cFotoAnoTitulo" class="h5">Atenção ao ano do cupom</h2>' +
        '<p id="cFotoAnoTexto">Data identificada: <strong>' + original.split('-').reverse().join('/') +
        '</strong>. O ano atual é <strong>' + atual + '</strong>.<br>Deseja corrigir apenas o ano, mantendo o dia e o mês?</p>' +
        (!valida ? '<p class="text-warning">Essa data não existe no ano atual. Se optar por corrigir, será necessário preencher a data manualmente no formulário, sem escolher outro dia automaticamente.</p>' : '') +
        '<div class="d-flex gap-2 flex-wrap"><button type="button" class="btn btn-primary" id="cFotoAnoCorrigir">Corrigir para o ano atual</button>' +
        '<button type="button" class="btn btn-outline-secondary" id="cFotoAnoManter" autofocus>Manter data original</button></div>';
      function finalizar(corrigir) {
        var nota;
        if (corrigir && valida) {
          d.data = corrigida;
          nota = 'Ano corrigido com sua confirmação: de ' + original.split('-').reverse().join('/') + ' para ' + corrigida.split('-').reverse().join('/') + '.';
        } else if (corrigir) {
          d.data = ''; d.dataRequerAjuste = true;
          nota = 'A data lida (' + original.split('-').reverse().join('/') + ') não existe em ' + atual + '. Preencha a data manualmente; nenhum outro dia foi escolhido.';
        } else {
          nota = 'Data original mantida por sua escolha: ' + original.split('-').reverse().join('/') + '. Ano atual: ' + atual + '.';
        }
        dialogo.close(); dialogo.remove(); resolver(nota);
      }
      document.body.appendChild(dialogo);
      dialogo.querySelector('#cFotoAnoCorrigir').onclick = function () { finalizar(true); };
      dialogo.querySelector('#cFotoAnoManter').onclick = function () { finalizar(false); };
      dialogo.addEventListener('cancel', function (evento) { evento.preventDefault(); finalizar(false); });
      dialogo.showModal();
    });
  }

  /* ---------- Preencher formulário e mostrar conferência ---------- */
  function br(v, casas) { return Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: casas || 2 }); }
  function totalCupomParaConferencia(d) {
    var temArlaSeparado = d.arla && d.tipo !== 'Arla32';
    // Se houve leitura separada de ARLA, só some a um total identificado como de um item.
    var principal = temArlaSeparado ? d.totalItemLido : (d.tipo === 'Arla32' && d.arla ? d.arla.total : d.total);
    var arla = temArlaSeparado ? d.arla.total : 0;
    if (!Number.isFinite(principal) || principal <= 0 || (temArlaSeparado && (!Number.isFinite(arla) || arla <= 0))) return 'Não foi possível calcular com os valores lidos';
    var centavos = Math.round(principal * 100) + Math.round(arla * 100);
    return 'R$ ' + br(centavos / 100);
  }
  function preencher(d) {
    var lidos = [], faltam = [], conferir = [];
    function set(id, v) { var c = el(id); if (!c) return; c.value = v; c.dispatchEvent(new Event('input', { bubbles: true })); c.dispatchEvent(new Event('change', { bubbles: true })); if (c._flatpickr) c._flatpickr.setDate(v, false); }
    var sel = el('cveiculo'), v = escolherVeiculo(sel, d.placas);
    if (v) { sel.value = v.o.value; sel.dispatchEvent(new Event('change', { bubbles: true })); lidos.push('Veículo: ' + v.o.text); if (v.d) conferir.push('placa lida com 1 caractere diferente'); }
    else faltam.push('veículo');
    if (d.data) { set('cdata', d.data); lidos.push('Data: ' + d.data.split('-').reverse().join('/')); }
    else { if (d.dataRequerAjuste) set('cdata', ''); faltam.push('data'); }
    if (d.tipo) { set('ctipo', d.tipo); if (el('ctipo') && el('ctipo').value !== d.tipo) conferir.push('tipo "' + d.tipo + '" não existe na lista'); else lidos.push('Combustível: ' + d.tipo); } else faltam.push('tipo de combustível');
    if (d.litros) { set('clitros', String(d.litros)); lidos.push('Litros: ' + br(d.litros, 3)); } else faltam.push('litros');
    if (d.valorLitro) { var vl = el('cvalorlitro'); if (vl) { vl.value = br(d.valorLitro, 3); vl.dispatchEvent(new Event('input', { bubbles: true })); } lidos.push('Valor/L: R$ ' + br(d.valorLitro, 3)); } else faltam.push('valor por litro');
    if (d.totalItemLido && d.arla && d.tipo !== 'Arla32') lidos.push('Total do combustível: R$ ' + br(d.totalItemLido));
    if (d.conferido) lidos.push('Conta conferida: litros × valor/L = total');
    if (d.divergente) conferir.push('litros × valor/L não bate com o valor lido');
    if (d.km) { set('ckm', d.km); lidos.push('KM: ' + d.km); } else faltam.push('KM atual');
    window.fmArlaPendente = null;
    if (window.fmLimparArla) window.fmLimparArla();
    if (d.arla && d.tipo !== 'Arla32') {
      set('carlaLitros', br(d.arla.litros, 3)); set('carlaValor', br(d.arla.valorLitro, 3));
      if (window.fmCalcArla) window.fmCalcArla();
      lidos.push('ARLA 32 no mesmo cupom: ' + br(d.arla.litros, 3) + ' L × R$ ' + br(d.arla.valorLitro, 3) + ' = R$ ' + br(d.arla.total) + ' — preenchido nos campos do ARLA; salva junto com o combustível');
    }
    if (d.posto) { set('cposto', d.posto); lidos.push('Posto: ' + d.posto + (d.cnpj ? ' (CNPJ ' + d.cnpj + ')' : '')); } else faltam.push('posto');
    var rotuloTotal = d.arla && d.tipo !== 'Arla32' ? 'Total do cupom (combustível + ARLA)' : 'Total do cupom';
    lidos.push(rotuloTotal + ': ' + totalCupomParaConferencia(d));
    return { lidos: lidos, faltam: faltam, conferir: conferir };
  }
  // Preenche o lançamento do ARLA 32 com os mesmos dados do cupom (veículo, data, KM, posto)
  window.fmPreencherArlaPendente = function () {
    var a = window.fmArlaPendente; if (!a) return;
    function set(id, v) { var c = el(id); if (!c) return; c.value = v; c.dispatchEvent(new Event('input', { bubbles: true })); c.dispatchEvent(new Event('change', { bubbles: true })); if (c._flatpickr) c._flatpickr.setDate(v, false); }
    if (a.veiculo) { var s = el('cveiculo'); if (s) { s.value = a.veiculo; s.dispatchEvent(new Event('change', { bubbles: true })); } }
    if (a.data) set('cdata', a.data);
    set('ctipo', 'Arla32');
    set('clitros', String(a.litros));
    var vl = el('cvalorlitro'); if (vl) { vl.value = br(a.valorLitro, 3); vl.dispatchEvent(new Event('input', { bubbles: true })); }
    if (a.km) set('ckm', a.km);
    if (a.posto) set('cposto', a.posto);
    var av = el('cFotoAviso'); if (av) av.textContent = 'Combustível lançado. O ARLA 32 do mesmo cupom foi preenchido (' + br(a.litros, 3) + ' L, R$ ' + br(a.total) + '). Confira e clique em Salvar.';
    var c = el('cveiculo'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  function esc(t) { return String(t).replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }); }
  function mostrar(r, canvas) {
    var box = el('cFotoResultado'); if (!box) return;
    var h = '<div style="display:flex;gap:12px;flex-wrap:wrap;align-items:flex-start;margin-top:8px">';
    if (canvas) { var prev = document.createElement('canvas'), k = 260 / Math.max(canvas.width, canvas.height); prev.width = Math.round(canvas.width * k); prev.height = Math.round(canvas.height * k); prev.getContext('2d').drawImage(canvas, 0, 0, prev.width, prev.height); h += '<img alt="Foto melhorada usada na leitura" src="' + prev.toDataURL('image/jpeg', 0.7) + '" style="max-width:260px;border:1px solid #ccc;border-radius:6px">'; }
    h += '<div class="small" style="flex:1;min-width:220px">';
    if (r.lidos.length) h += '<div class="text-success fw-semibold">Lido</div><ul class="mb-1">' + r.lidos.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
    if (r.conferir.length) h += '<div class="text-warning fw-semibold">Conferir</div><ul class="mb-1">' + r.conferir.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
    if (r.faltam.length) h += '<div class="text-danger fw-semibold">Não lido — completar</div><ul class="mb-1">' + r.faltam.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
    h += '<button type="button" class="btn btn-sm btn-outline-secondary" id="cFotoFechar">Fechar conferência</button></div></div>';
    box.innerHTML = h;
    el('cFotoFechar').onclick = function () { box.innerHTML = ''; };
  }

  /* ---------- Campo da chave do Gemini (fica salva só neste aparelho) ---------- */
  function montarChave(w) {
    var box = document.createElement('div');
    box.className = 'mt-2 p-2 border rounded';
    box.innerHTML = '<label class="form-label fw-semibold mb-1" for="cGeminiKey">🔑 Chave do Gemini (leitura inteligente do cupom)</label>' +
      '<div class="d-flex gap-2 flex-wrap">' +
      '<input type="password" id="cGeminiKey" class="form-control form-control-sm" style="max-width:340px" placeholder="Cole aqui a chave criada no Google AI Studio" autocomplete="off" data-nao-limpar>' +
      '<button type="button" class="btn btn-sm btn-primary" id="cGeminiKeySalvar">Salvar chave</button>' +
      '<button type="button" class="btn btn-sm btn-outline-danger" id="cGeminiKeyApagar">Apagar</button>' +
      '</div>' +
      '<div class="small text-muted mt-1" id="cGeminiKeyAviso"></div>' +
      '<div class="small text-muted">Crie a chave grátis em <b>aistudio.google.com</b> (botão "Get API key") com a sua conta Google. Ela fica salva só neste aparelho. Sem ela, o cupom é lido pelo leitor simples.</div>';
    w.appendChild(box);
    var inp = el('cGeminiKey'), aviso = el('cGeminiKeyAviso');
    function estado() {
      var tem = !!chaveGemini();
      aviso.textContent = tem ? 'Chave salva neste aparelho. A leitura inteligente está ativa.' : 'Nenhuma chave salva neste aparelho.';
      aviso.className = 'small mt-1 ' + (tem ? 'text-success' : 'text-muted');
    }
    el('cGeminiKeySalvar').onclick = function () {
      var v = String(inp.value || '').trim();
      if (v.length < 20) { aviso.textContent = 'Chave muito curta. Copie a chave inteira do Google AI Studio.'; aviso.className = 'small mt-1 text-danger'; return; }
      try { localStorage.setItem(CHAVE_LS, v); } catch (e) { aviso.textContent = 'Não foi possível salvar a chave neste aparelho.'; aviso.className = 'small mt-1 text-danger'; return; }
      inp.value = ''; estado();
    };
    el('cGeminiKeyApagar').onclick = function () {
      try { localStorage.removeItem(CHAVE_LS); } catch (e) {}
      inp.value = ''; estado();
    };
    estado();
  }

  function montar() {
    var form = el('c_idx'); if (!form || el('cFotoCupom')) return;
    var w = document.createElement('div'); w.className = 'mb-3';
    w.innerHTML = '<label class="form-label fw-semibold" for="cFotoCupom">📷 Ler foto do cupom de abastecimento</label>' +
      '<input type="file" id="cFotoCupom" accept="image/*,.heic,.heif,.pdf,application/pdf" class="form-control" data-nao-limpar>' +
      '<div id="cFotoAviso" class="small text-muted mt-1">Aceita JPG, PNG, WEBP, BMP, HEIC, HEIF e PDF (primeira página), até 20 MB. O arquivo é lido, preenche os campos para conferência e é descartado. Nada é salvo até clicar em Salvar.</div>' +
      '<div id="cFotoResultado" data-nao-limpar></div>';
    form.parentNode.insertBefore(w, form.nextSibling);
    montarChave(w);
    var inp = el('cFotoCupom'), aviso = function (t) { el('cFotoAviso').textContent = t; };
    inp.addEventListener('change', function () {
      var f = inp.files && inp.files[0]; if (!f) return;
      inp.disabled = true; el('cFotoResultado').innerHTML = '';
      var inicio = Date.now(), etapa = 'Preparando leitura...', contexto = criarContexto(f, progresso);
      function progresso(t) { etapa = t; atualizarProgresso(); }
      function atualizarProgresso() { aviso(etapa + ' • ' + Math.floor((Date.now() - inicio) / 1000) + ' s decorridos'); }
      atualizarProgresso();
      var relogio = setInterval(atualizarProgresso, 1000);
      // Valida/converte uma vez antes das alternativas. Erros de arquivo não iniciam novos leitores.
      contexto.obterImagem().then(function () {
        return (chaveGemini() ? lerGeminiDireto(contexto, progresso).catch(function (e) {
          console.warn('Gemini direto indisponível', e);
          progresso('Gemini: ' + ((e && e.message) || 'falhou') + ' — usando outra leitura...');
          return lerIA(contexto, progresso);
        }) : lerIA(contexto, progresso)).catch(function (e) {
          console.warn('Leitura IA indisponível', e);
          progresso('Leitura inteligente indisponível (' + (e && e.message || 'erro') + '). Usando a leitura local...');
          return ler(contexto, progresso);
        });
      }).then(function (res) {
        clearInterval(relogio);
        if (!res) throw new Error('sem resultado');
        var tempo = ((Date.now() - inicio) / 1000).toFixed(1).replace('.', ',');
        res.canvas = null;
        aviso('Leitura concluída. Confira a data do cupom, se solicitado.');
        return conferirAnoCupom(res.dados).then(function (notaData) {
          var r = preencher(res.dados);
          if (notaData) (res.dados.dataRequerAjuste ? r.conferir : r.lidos).push(notaData);
          mostrar(r, null);
          aviso((r.faltam.length || r.conferir.length ? 'Pré-lançamento preenchido. Confira os itens marcados, complete o que falta e clique em Salvar.' : 'Pré-lançamento preenchido. Confira os dados e clique em Salvar.') + ' Tempo de leitura: ' + tempo + ' s.');
          var c = el(res.dados.dataRequerAjuste ? 'cdata' : 'cveiculo');
          if (c) { c.scrollIntoView({ behavior: 'smooth', block: 'center' }); if (res.dados.dataRequerAjuste) c.focus(); }
        });
      }).catch(function (e) {
        clearInterval(relogio);
        console.warn('Foto combustível', e);
        var mensagens = {
          ARQUIVO_GRANDE:'O arquivo ultrapassa 20 MB. Reduza o tamanho e tente novamente.',
          FORMATO_INVALIDO:'Formato não aceito. Use JPG, JPEG, PNG, WEBP, BMP, HEIC, HEIF ou PDF.',
          HEIC_CONVERSAO:'Não foi possível converter esta foto HEIC/HEIF. Exporte-a como JPG e tente novamente.',
          PDF_CONVERSAO:'Não foi possível abrir este PDF. Verifique se ele não está protegido ou danificado.',
          PDF_VAZIO:'O PDF não possui páginas para leitura.',
          IMAGEM_INVALIDA:'A imagem está danificada ou não pôde ser aberta pelo navegador.'
        };
        aviso(mensagens[e && e.message] || 'O arquivo foi aberto, mas os dados do cupom não puderam ser reconhecidos. Fotografe somente o cupom, reto, próximo e com o rodapé legível, ou complete à mão.');
      })
        .then(function () { clearInterval(relogio); contexto.liberar(); inp.value = ''; f = null; inp.disabled = false; });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montar); else montar();
  setTimeout(montar, 1500);
})();
