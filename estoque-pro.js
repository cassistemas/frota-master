/* =====================================================
   ESTOQUE PRO — Entrada / Saída sincronizadas
   ===================================================== */
(function () {
  "use strict";

  function itensPorPagina() {
    return (typeof PAGINACAO !== "undefined" && PAGINACAO && PAGINACAO.itensPorPagina) || 15;
  }
  var pag = { entrada: 1, saida: 1, saldo: 1 };
  var abaAtual = "entrada";

  function num(v) {
    if (typeof v === "number") return v;
    var t = String(v || "").trim();
    if (!t) return 0;
    var n = t.indexOf(",") >= 0
      ? t.replace("R$", "").replace(/\./g, "").replace(",", ".")
      : t.replace("R$", "");
    return parseFloat(n.replace(/[^\d.-]/g, "")) || 0;
  }
  function chave(nome) { return String(nome || "").trim().toLowerCase(); }
  function qtd(m) { return parseFloat(m.equantidade) || 0; }
  function moeda(v) { return typeof floatParaMoeda === "function" ? floatParaMoeda(v) : "R$ " + (Number(v) || 0).toFixed(2); }
  function nBR(v) { return (Number(v) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 2 }); }
  function dataBRx(v) { return typeof formatarDataBR === "function" ? formatarDataBR(v) : (v || "--"); }

  /* O sistema declara o banco com "let db" (escopo lexical global), portanto ele
     NAO existe em window.db. Sem isto o modulo lia um objeto vazio: os produtos
     ja cadastrados nao apareciam e os veiculos nao eram carregados. */
  function raiz() {
    try { if (typeof db !== "undefined" && db) return db; } catch (e) {}
    if (!window.db) window.db = {};
    return window.db;
  }
  window.dbEstoqueRaiz = raiz;

  function movimentos() { return lista(); }

  /* ---- persistência segura no banco de dados ---- */

  function extrairArray(valor, nomes) {
    if (Array.isArray(valor)) return valor;
    if (!valor || typeof valor !== "object") return [];
    for (var i = 0; i < nomes.length; i++) {
      if (Array.isArray(valor[nomes[i]])) return valor[nomes[i]];
    }
    return [];
  }

  function normalizarMovimento(m) {
    m = m || {};
    var item = m.eitem || m.item || m.nome || m.nomeProduto || m.produto || m.descricao || "";
    var tipo = String(m.etipo || m.tipo || m.movimento || "Entrada").toLowerCase();
    return Object.assign({}, m, {
      eitem: item,
      ecategoria: m.ecategoria || m.categoria || "",
      etipo: tipo.indexOf("sa") === 0 ? "Saída" : "Entrada",
      equantidade: m.equantidade != null ? m.equantidade : (m.quantidade != null ? m.quantidade : (m.estoqueAtual != null ? m.estoqueAtual : (m.saldo != null ? m.saldo : 0))),
      evalorunitario: m.evalorunitario != null ? m.evalorunitario : (m.valorunitario != null ? m.valorunitario : (m.valorUnitario != null ? m.valorUnitario : (m.valor != null ? m.valor : 0))),
      edata: m.edata || m.data || m.dataCadastro || "",
      efornecedor: m.efornecedor || m.fornecedor || "",
      elote: m.elote || m.lote || m.nf || "",
      eplaca: m.eplaca || m.placa || m.veiculo || "",
      eobservacoes: m.eobservacoes || m.observacoes || m.obs || ""
    });
  }

  function normalizarVeiculo(v) {
    v = v || {};
    return Object.assign({}, v, {
      vplaca: v.vplaca || v.placa || "",
      vmodelo: v.vmodelo || v.modelo || v.descricao || "",
      vstatus: v.vstatus || v.status || ""
    });
  }

  /* Identidade de um lançamento: SOMENTE lançamentos absolutamente iguais em
     todos os campos são considerados repetidos. Nunca apaga produtos diferentes. */
  function chaveMovimento(m) {
    m = m || {};
    if (m.eid || m._rid) return "id=" + String(m.eid || m._rid);
    var campos = Object.keys(m).filter(function (k) {
      return k.indexOf("_") !== 0 && k !== "eid";
    }).sort();
    var partes = campos.map(function (k) {
      var v = m[k];
      if (v === null || v === undefined) v = "";
      if (typeof v === "object") { try { v = JSON.stringify(v); } catch (e) { v = ""; } }
      return k + "=" + String(v).trim();
    });
    return partes.join("|");
  }
  window.chaveMovimentoEstoque = chaveMovimento;

  /* Junta duas listas sem repetir e sem perder nada. */
  function unirSemDuplicar(base, extras) {
    var vistos = {};
    (base || []).forEach(function (m) { vistos[chaveMovimento(m)] = true; });
    (extras || []).forEach(function (m) {
      var k = chaveMovimento(m);
      if (vistos[k]) return;
      vistos[k] = true;
      base.push(m);
    });
    return base;
  }

  function lista() {
    var raizDb = raiz();
    if (!Array.isArray(raizDb.estoque)) {
      raizDb.estoque = extrairArray(raizDb.estoque, ["dados", "estoque", "produtos", "movimentacoes"]);
    }
    if (raizDb.estoque.length && raizDb.estoque.some(function (m) { return !m.eitem && (m.item || m.nome || m.nomeProduto || m.produto || m.descricao); })) {
      raizDb.estoque = raizDb.estoque.map(normalizarMovimento).filter(function (m) { return !!m.eitem; });
    }
    return raizDb.estoque;
  }
  window.listaEstoque = lista;

  /* =====================================================
     INTEGRAÇÃO SAÍDA DE ESTOQUE -> MANUTENÇÕES
     Toda saída lançada em um veículo gera (e mantém atualizado) um registro
     no módulo Manutenções, somando automaticamente nos totais do módulo e
     do dashboard. O vínculo é feito pelo campo "eid" da movimentação.
     ===================================================== */
  function novoId() {
    return "est_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }
  window.estoqueNovoId = novoId;

  function listaManutencoes() {
    var base = raiz();
    if (!Array.isArray(base.manutencoes)) base.manutencoes = [];
    return base.manutencoes;
  }

  function kmVeiculo(placa) {
    var base = raiz();
    var vs = Array.isArray(base.veiculos) ? base.veiculos : [];
    for (var i = 0; i < vs.length; i++) {
      var p = vs[i].vplaca || vs[i].placa;
      if (String(p || "").trim().toUpperCase() === String(placa || "").trim().toUpperCase()) {
        return vs[i].vkm || vs[i].km || "";
      }
    }
    return "";
  }

  function sincronizarManutencoesEstoque() {
    var movs = lista();
    var mans = listaManutencoes();
    var idsAtivos = {};
    var alterouEstoque = false;
    var alterouManutencoes = false;

    var saidas = movs.filter(function (m) {
      return m.etipo === "Saída" && String(m.eplaca || "").trim() !== "";
    });

    saidas.forEach(function (s) {
      if (!s.eid) { s.eid = novoId(); alterouEstoque = true; }
      idsAtivos[s.eid] = true;
    });

    // remove lançamentos automáticos cuja saída não existe mais
    for (var i = mans.length - 1; i >= 0; i--) {
      if (mans[i] && mans[i].morigem === "estoque" && !mans[i].fmOrigemExcluida && !idsAtivos[mans[i].mestoqueid]) {
        mans.splice(i, 1);
        alterouManutencoes = true;
      }
    }

    saidas.forEach(function (s) {
      if (s.fmManutencaoExcluida) return;
      var total = (parseFloat(s.equantidade) || 0) * num(s.evalorunitario);
      if (s.etotal != null) total = num(s.etotal) || total;
      var existente = null;
      for (var j = 0; j < mans.length; j++) {
        if (mans[j] && mans[j].morigem === "estoque" && mans[j].mestoqueid === s.eid) { existente = mans[j]; break; }
      }
      var dados = {
        mveiculo: s.eplaca,
        mdata: s.edata || new Date().toISOString().slice(0, 10),
        mcompetencia: s.ecompetencia || "",
        mkm: s.epneukm || (existente && existente.mkm) || kmVeiculo(s.eplaca) || "",
        mvalor: moeda(total),
        mnf: s.elote || "",
        mfornecedor: (existente && existente.mfornecedor) || "Estoque interno",
        mservico: "Estoque: " + (s.eitem || "item") + " — " + nBR(parseFloat(s.equantidade) || 0) +
          " un x " + moeda(num(s.evalorunitario)) +
          (s.eresponsavel ? " (resp.: " + s.eresponsavel + ")" : ""),
        morigem: "estoque",
        mestoqueid: s.eid,
        mpneuid: s.epneuid || ""
      };
      if (existente) {
        for (var k in dados) {
          if (!Object.prototype.hasOwnProperty.call(dados, k)) continue;
          if (existente[k] !== dados[k]) {
            existente[k] = dados[k];
            alterouManutencoes = true;
          }
        }
      } else {
        mans.push(dados);
        alterouManutencoes = true;
      }
    });

    if (alterouManutencoes) {
      try {
        if (typeof salvarNuvem === "function") salvarNuvem(["manutencoes"]);
      } catch (e) { console.error(e); }
    }

    try {
      if (typeof renderModulo === "function") renderModulo("manutencoes");
      if (typeof atualizarDashboardManutencoes === "function") atualizarDashboardManutencoes();
      if (typeof renderDashboard === "function") renderDashboard();
    } catch (e) {}

    return alterouEstoque || alterouManutencoes;
  }
  window.sincronizarManutencoesEstoque = sincronizarManutencoesEstoque;

  function logado() {
    try { return !!(window.auth && auth.currentUser); } catch (e) { return false; }
  }

  var salvamentoPendente = false;

  function gravarNuvem() {
    if (!logado()) { salvamentoPendente = true; return; }
    if (typeof window.fmModuloCarregado === "function" && !window.fmModuloCarregado("estoque")) {
      salvamentoPendente = true;
      try { if (typeof fmFilaAdicionar === "function") fmFilaAdicionar(["estoque"]); } catch (e) {}
      return;
    }
    salvamentoPendente = false;
    // Usa o mesmo gravador dos demais módulos. Havia duas rotinas escrevendo o
    // array inteiro de Estoque, o que permitia uma resposta antiga vencer.
    var p = typeof salvarNuvem === "function" ? salvarNuvem(["estoque"]) : Promise.resolve(false);
    return Promise.resolve(p).then(function (ok) {
      salvamentoPendente = ok === false;
      return ok;
    }, function (err) {
      console.error("Erro ao salvar estoque na nuvem:", err);
      var msg = (err && err.message ? err.message : String(err));
      if (/permission|insufficient|unauthenticated/i.test(msg)) {
        // sessão ainda não autenticada: tenta novamente após o login
        salvamentoPendente = true;
        return false;
      }
      alert("Não foi possível salvar o estoque na nuvem: " + msg +
        "\nOs dados ficaram salvos neste navegador.");
      return false;
    });
  }

  // Quando o usuário faz login, envia o que ficou pendente.
  function observarLogin() {
    try {
      if (window.auth && typeof auth.onAuthStateChanged === "function") {
        auth.onAuthStateChanged(function (u) {
          if (u && salvamentoPendente) gravarNuvem();
        });
        return;
      }
    } catch (e) {}
    setTimeout(observarLogin, 1000);
  }
  observarLogin();

  function persistir(semSincronizar) {
    if (!semSincronizar) sincronizarManutencoesEstoque();
    try {
      if (typeof carimbarRegistros === "function") carimbarRegistros();
      return gravarNuvem();
    } catch (err) {
      console.error(err);
      return false;
    }
  }
  window.persistirEstoque = persistir;



  /* Compatibilidade antiga desativada: somente a importação explícita pode
     incorporar dados de versões anteriores. */
  function carregarCompatibilidade() {
    alert("A leitura de cadastros antigos foi desativada para evitar duplicações. Use Importar Backup.");
  }
  window.carregarDadosAnterioresEstoque = carregarCompatibilidade;
  // A compatibilidade legada permanece disponível apenas por ação manual.
  // Executá-la durante a abertura podia preencher a memória antes do snapshot.

  // Cópias antigas não voltam automaticamente ao banco. Use Importar Backup.
  function restaurarBackupLocal() {
    alert("A recuperação pelo cache foi desativada. Importe um arquivo de backup para atualizar o banco com segurança.");
  }
  window.recuperarEstoqueLocal = restaurarBackupLocal;
  // A recuperacao local agora e somente manual. Executa-la em toda abertura
  // fazia lancamentos antigos voltarem depois de ja corrigidos no banco.

  /* ---- posição de estoque por item ---- */
  function posicaoEstoque(ignorarIndice) {
    var mapa = {};
    movimentos().forEach(function (m, i) {
      if (ignorarIndice != null && i === Number(ignorarIndice)) return;
      var k = chave(m.eitem);
      if (!k) return;
      if (!mapa[k]) mapa[k] = { item: String(m.eitem).trim(), categoria: m.ecategoria || "", entradas: 0, saidas: 0, valorEntradas: 0, minimo: 0 };
      if (m.ecategoria) mapa[k].categoria = m.ecategoria;
      if (num(m.eestoqueminimo) > 0) mapa[k].minimo = num(m.eestoqueminimo);
      if (m.etipo === "Saída") mapa[k].saidas += qtd(m);
      else { mapa[k].entradas += qtd(m); mapa[k].valorEntradas += qtd(m) * num(m.evalorunitario); }
    });
    Object.keys(mapa).forEach(function (k) {
      var it = mapa[k];
      it.saldo = it.entradas - it.saidas;
      it.custoMedio = it.entradas > 0 ? it.valorEntradas / it.entradas : 0;
      it.valorSaldo = Math.max(0, it.saldo) * it.custoMedio;
    });
    return mapa;
  }
  window.posicaoEstoque = posicaoEstoque;

  function saldoDoItem(nome, ignorarIndice) {
    var p = posicaoEstoque(ignorarIndice)[chave(nome)];
    return p ? p.saldo : 0;
  }
  window.saldoEstoqueItem = saldoDoItem;

  /* ---- abas ---- */
  window.estoqueTab = function (aba) {
    abaAtual = aba;
    ["entrada", "saida", "saldo"].forEach(function (a) {
      var pane = document.getElementById("estPane_" + a);
      if (pane) pane.classList.toggle("hidden", a !== aba);
      var btn = document.querySelector('.est-tab[data-est-tab="' + a + '"]');
      if (btn) btn.classList.toggle("active", a === aba);
    });
    renderModulo("estoque");
  };

  /* ---- filtros ---- */
  function normPlaca(p) { return String(p || "").toUpperCase().replace(/[^A-Z0-9]/g, ""); }
  function completarOpcoesFiltro() {
    var cat = document.getElementById("filtroEstoqueCategoria");
    if (cat) {
      var tem = {}; Array.prototype.forEach.call(cat.options, function (o) { tem[o.value || o.text] = 1; });
      movimentos().forEach(function (m) { var c = String(m.ecategoria || "").trim(); if (c && !tem[c]) { tem[c] = 1; var o = document.createElement("option"); o.textContent = c; cat.appendChild(o); } });
    }
    var vs = document.getElementById("filtroEstoqueVeiculo");
    if (vs) {
      var atual = vs.value, mapa = {};
      var vv = raiz().veiculos; if (!Array.isArray(vv)) vv = [];
      vv.forEach(function (v) { var p = v && (v.vplaca || v.placa); if (p) mapa[normPlaca(p)] = String(p).toUpperCase() + (v.vmodelo ? " - " + v.vmodelo : ""); });
      movimentos().forEach(function (m) { var k = normPlaca(m.eplaca); if (k && !mapa[k]) mapa[k] = String(m.eplaca).toUpperCase(); });
      var chaves = Object.keys(mapa).sort();
      var html = '<option value="">Todos os veículos</option>' + chaves.map(function (k) { return '<option value="' + k + '">' + mapa[k].replace(/</g, "&lt;") + "</option>"; }).join("");
      if (vs.getAttribute("data-html") !== html) { vs.innerHTML = html; vs.setAttribute("data-html", html); vs.value = atual; }
    }
  }
  function filtro() {
    try { completarOpcoesFiltro(); } catch (e) {}
    return {
      item: (document.getElementById("filtroEstoqueItem") || {}).value || "",
      cat: (document.getElementById("filtroEstoqueCategoria") || {}).value || "",
      veic: (document.getElementById("filtroEstoqueVeiculo") || {}).value || "",
      sit: (document.getElementById("filtroEstoqueSituacao") || {}).value || "",
      ini: (document.getElementById("filtroEstoqueIni") || {}).value || "",
      fim: (document.getElementById("filtroEstoqueFim") || {}).value || ""
    };
  }
  function filtrados(tipo) {
    var f = filtro(), termo = f.item.trim().toLowerCase();
    return movimentos().map(function (m, i) { return { mov: m, i: i }; }).filter(function (x) {
      var m = x.mov;
      var eTipo = m.etipo === "Saída" ? "Saída" : "Entrada";
      var texto = [m.eitem, m.efornecedor, m.eresponsavel, m.elote, m.eobservacoes, m.eplaca, m.ecategoria].join(" ").toLowerCase();
      return eTipo === tipo &&
        (!termo || texto.indexOf(termo) >= 0) &&
        (!f.cat || m.ecategoria === f.cat) &&
        (!f.veic || tipo !== "Saída" || normPlaca(m.eplaca) === f.veic) &&
        (!f.ini || (m.edata || "") >= f.ini) &&
        (!f.fim || (m.edata || "") <= f.fim);
    });
  }

  function mostrarMovimentoSalvo(tipo, obj, gravacao) {
    return Promise.resolve(gravacao).then(function (ok) {
      if (ok !== true) return;
      var visiveis = filtrados(tipo);
      if (!visiveis.some(function (x) { return (x.mov.eid || x.mov._rid) === obj.eid; })) {
        alert('O lançamento foi salvo, mas não aparece nos filtros atuais.');
        return;
      }
      pag[tipo === 'Saída' ? 'saida' : 'entrada'] = Math.max(1, Math.ceil(visiveis.length / itensPorPagina()));
      renderModulo('estoque');
    }, function () { /* A falha já é tratada pelo gravador de Estoque. */ });
  }

  /* ---- selects / datalist ---- */
  function preencherSelectVeiculos(id) {
    var sel = document.getElementById(id);
    if (!sel) return;
    var veiculos = raiz().veiculos;
    if (!Array.isArray(veiculos)) {
      veiculos = extrairArray(veiculos, ["dados", "veiculos"]);
      raiz().veiculos = veiculos;
    }
    if (!Array.isArray(veiculos) || !veiculos.length) {
      return;
    }
    veiculos = veiculos.map(normalizarVeiculo).filter(function (v) { return !!v.vplaca; });
    var atual = sel.value;
    sel.innerHTML = '<option value="">Veículo...</option>' +
      veiculos
        .filter(function (v) { return String(v.vstatus || "").toUpperCase() !== "VENDIDO"; })
        .map(function (v) { return '<option value="' + v.vplaca + '">' + v.vplaca + " - " + (v.vmodelo || "") + "</option>"; })
        .join("");
    if (atual) sel.value = atual;
  }
  window.recarregarVeiculosEstoque = function () { preencherSelectVeiculos("splaca"); };

  function preencherItensSaida() {
    var sel = document.getElementById("sitem");
    if (!sel) return;
    var atual = sel.value;
    var pos = posicaoEstoque();
    var itens = Object.keys(pos).map(function (k) { return pos[k]; })
      .sort(function (a, b) { return a.item.localeCompare(b.item, "pt-BR"); });
    sel.innerHTML = '<option value="">Selecione o item...</option>' + itens.map(function (it) {
      var zero = it.saldo <= 0;
      return '<option value="' + it.item.replace(/"/g, "&quot;") + '"' + (zero ? " disabled" : "") + ">" +
        it.item + " — saldo: " + nBR(it.saldo) + (zero ? " (sem estoque)" : "") + "</option>";
    }).join("");
    if (atual) sel.value = atual;

    var dl = document.getElementById("estoqueItensCadastrados");
    if (dl) dl.innerHTML = itens.map(function (it) { return '<option value="' + it.item.replace(/"/g, "&quot;") + '">'; }).join("");
  }

  window.atualizarSaldoItemSaida = function () {
    var sel = document.getElementById("sitem");
    var hint = document.getElementById("saldoItemSaida");
    var btn = document.getElementById("btnSalvarSaidaEstoque");
    if (!sel || !hint) return;
    if (window.FMPneusFrota && window.FMPneusFrota.atualizarSaidaForm) window.FMPneusFrota.atualizarSaidaForm();
    var idx = (document.getElementById("s_idx") || {}).value;
    var nome = sel.value;
    var totEl = document.getElementById("stotalcampo");
    if (totEl) {
      var posT = nome ? (posicaoEstoque(idx === "" ? null : idx)[chave(nome)] || { custoMedio: 0 }) : { custoMedio: 0 };
      var qT = parseFloat((document.getElementById("squantidade") || {}).value) || 0;
      totEl.value = nome && qT > 0 ? "Total: " + moeda(qT * (posT.custoMedio || 0)) : "";
      totEl.title = "Quantidade × custo médio do item";
    }
    if (!nome) {
      hint.className = "est-hint";
      hint.textContent = "Selecione um item para ver o saldo disponível.";
      if (btn) btn.disabled = false;
      return;
    }
    var pos = posicaoEstoque(idx === "" ? null : idx)[chave(nome)] || { saldo: 0, custoMedio: 0 };
    var q = parseFloat((document.getElementById("squantidade") || {}).value) || 0;
    if (pos.saldo <= 0) {
      hint.className = "est-hint danger";
      hint.textContent = "Sem estoque disponível para este item. Registre uma entrada primeiro.";
      if (btn) btn.disabled = true;
      return;
    }
    if (q > pos.saldo) {
      hint.className = "est-hint danger";
      hint.textContent = "Quantidade acima do saldo. Disponível: " + nBR(pos.saldo) + ".";
      if (btn) btn.disabled = true;
      return;
    }
    hint.className = "est-hint ok";
    hint.textContent = "Disponível: " + nBR(pos.saldo) + " • custo médio " + moeda(pos.custoMedio) +
      (q > 0 ? " • saldo após a saída: " + nBR(pos.saldo - q) : "");
    if (btn) btn.disabled = false;
  };

  /* ---- salvar ENTRADA ---- */
  window.salvarEstoque = function () {
    var item = (document.getElementById("eitem").value || "").trim();
    var quantidade = parseFloat(document.getElementById("equantidade").value) || 0;
    var valorUnitario = num(document.getElementById("evalorunitario").value);
    if (!item || quantidade <= 0) { alert("Informe o item e uma quantidade maior que zero."); return; }
    var idx = document.getElementById("e_idx").value;
    var anterior = idx !== "" ? lista()[Number(idx)] : null;
    if (anterior && anterior.epneuid) {
      alert('Esta entrada está vinculada a um pneu. Faça as alterações pelo módulo Pneus para preservar o histórico.'); return;
    }
    var obj = Object.assign({}, anterior || {}, {
      eitem: item,
      ecategoria: document.getElementById("ecategoria").value,
      etipo: "Entrada",
      equantidade: quantidade,
      evalorunitario: valorUnitario,
      edata: document.getElementById("edata").value || new Date().toISOString().slice(0, 10),
      ecompetencia: document.getElementById("ecompetencia").value,
      efornecedor: document.getElementById("efornecedor").value.trim(),
      elote: document.getElementById("elote").value.trim(),
      eestoqueminimo: num(document.getElementById("eestoqueminimo").value),
      eobservacoes: document.getElementById("eobservacoes").value.trim(),
      eplaca: "",
      etotal: quantidade * valorUnitario
    });
    obj.eid = (idx !== "" && lista()[Number(idx)] && (lista()[Number(idx)].eid || lista()[Number(idx)]._rid)) || novoId();
    if (idx !== "") {
      // editar entrada não pode deixar saldo negativo
      var saldoSem = saldoDoItem(item, idx);
      if (saldoSem + quantidade < 0) { alert("Esta alteração deixaria o saldo negativo."); return; }
      lista()[Number(idx)] = obj;
    } else {
      lista().push(obj);
    }
    var gravacao = persistir();
    limparFormEstoqueEntrada();
    renderModulo("estoque");
    if (typeof renderDashboard === "function") renderDashboard();
    if (idx === "") return mostrarMovimentoSalvo('Entrada', obj, gravacao);
  };

  /* ---- salvar SAÍDA ---- */
  window.salvarSaidaEstoque = function () {
    var item = (document.getElementById("sitem").value || "").trim();
    var quantidade = parseFloat(document.getElementById("squantidade").value) || 0;
    var idx = document.getElementById("s_idx").value;
    if (!item) { alert("Selecione o item que sairá do estoque."); return; }
    if (quantidade <= 0) { alert("Informe uma quantidade maior que zero."); return; }

    var pos = posicaoEstoque(idx === "" ? null : idx)[chave(item)] || { saldo: 0, custoMedio: 0, categoria: "" };
    if (pos.saldo <= 0) { alert("Item sem estoque. Não é possível registrar saída de " + item + "."); return; }
    if (quantidade > pos.saldo) {
      alert("Saldo insuficiente para " + item + ". Disponível: " + nBR(pos.saldo) + ".");
      return;
    }

    var anterior = idx !== "" ? lista()[Number(idx)] : null;
    var obj = Object.assign({}, anterior || {}, {
      eitem: item,
      ecategoria: pos.categoria || "",
      etipo: "Saída",
      equantidade: quantidade,
      evalorunitario: pos.custoMedio,
      edata: document.getElementById("sdata").value || new Date().toISOString().slice(0, 10),
      ecompetencia: document.getElementById("scompetencia").value,
      efornecedor: "",
      elote: document.getElementById("slote").value.trim(),
      eresponsavel: document.getElementById("sresponsavel").value.trim(),
      eobservacoes: document.getElementById("sobservacoes").value.trim(),
      eplaca: document.getElementById("splaca").value || "",
      etotal: quantidade * pos.custoMedio,
      eid: (idx !== "" && lista()[Number(idx)] && (lista()[Number(idx)].eid || lista()[Number(idx)]._rid)) || novoId()
    });
    if (window.FMOperacao && !window.FMOperacao.validar(db, 'estoque', obj, anterior)) return false;
    var ponte = window.FMPneusFrota;
    if (!ponte || !ponte.prepararSaidaEstoque) {
      alert('A integração de pneus ainda não está disponível. Recarregue a página antes de registrar a saída.'); return;
    }
    var planoPneu = ponte.prepararSaidaEstoque(obj, anterior);
    if (planoPneu.erro) { alert(planoPneu.erro); return; }
    if (planoPneu.pneu && !confirm('Confirmar instalação do pneu ' + planoPneu.pneu.pnumero + '?\n\nPlaca: ' + obj.eplaca + '\nData: ' + dataBRx(obj.edata) + '\nPosição: ' + planoPneu.pneu.pposicao + '\nKM instalação: ' + planoPneu.pneu.pkminstalacao + '\nValor: ' + moeda(obj.etotal) + '\n\nSerá registrada uma saída de 1 unidade e o pneu passará de Estoque para Em Uso, com seus históricos.')) return false;
    if (planoPneu.pneu && !ponte.aplicarSaidaEstoque(planoPneu, obj)) {
      alert('O cadastro do pneu mudou. Revise a saída antes de confirmar novamente.'); return;
    }
    if (idx !== "") lista()[Number(idx)] = obj;
    else lista().push(obj);

    var gravacao = persistir();
    var gravacaoPneus = planoPneu.pneu && typeof salvarNuvem === 'function' ? salvarNuvem(['pneus','eventosPneus']) : true;
    if (planoPneu.pneu && typeof renderModulo === 'function') renderModulo('pneus');
    if (planoPneu.pneu && typeof window.renderResultadoFrota === 'function') window.renderResultadoFrota();
    if (planoPneu.pneu && typeof window.renderCustosFrota === 'function') window.renderCustosFrota();
    limparFormEstoqueSaida();
    renderModulo("estoque");
    if (typeof renderDashboard === "function") renderDashboard();
    if (idx === "") return mostrarMovimentoSalvo('Saída', obj, Promise.all([gravacao, gravacaoPneus]).then(function (resultados) {
      return resultados.every(function (ok) { return ok === true; });
    }));
  };

  /* ---- limpar formulários ---- */
  window.limparFormEstoqueEntrada = function () {
    ["eitem", "ecategoria", "equantidade", "evalorunitario", "edata", "ecompetencia", "efornecedor", "elote", "eestoqueminimo", "eobservacoes", "e_idx"]
      .forEach(function (id) { var el = document.getElementById(id); if (el) el.value = ""; });
    if (typeof window.fmSincronizarValoresBuscasCadastro === "function") window.fmSincronizarValoresBuscasCadastro();
  };
  window.limparFormEstoqueSaida = function () {
    ["sitem", "squantidade", "sdata", "scompetencia", "splaca", "sresponsavel", "slote", "sobservacoes", "s_idx"]
      .forEach(function (id) { var el = document.getElementById(id); if (el) el.value = ""; });
    if (typeof window.fmSincronizarValoresBuscasCadastro === "function") window.fmSincronizarValoresBuscasCadastro();
    atualizarSaldoItemSaida();
  };

  /* ---- editar / excluir ---- */
  window.editarEstoque = function (i) {
    var m = movimentos()[i];
    if (!m) return;
    if (m.epneuid) {
      alert('Esta movimentação pertence ao histórico de um pneu. Use o módulo Pneus para registrar alterações sem perder os vínculos.'); return;
    }
    if (m.etipo === "Saída") {
      estoqueTab("saida");
      preencherItensSaida();
      document.getElementById("s_idx").value = i;
      document.getElementById("sitem").value = m.eitem || "";
      document.getElementById("squantidade").value = m.equantidade == null ? "" : m.equantidade;
      document.getElementById("sdata").value = m.edata || "";
      document.getElementById("scompetencia").value = m.ecompetencia || "";
      document.getElementById("splaca").value = m.eplaca || "";
      document.getElementById("sresponsavel").value = m.eresponsavel || "";
      document.getElementById("slote").value = m.elote || "";
      document.getElementById("sobservacoes").value = m.eobservacoes || "";
      atualizarSaldoItemSaida();
    } else {
      estoqueTab("entrada");
      document.getElementById("e_idx").value = i;
      document.getElementById("eitem").value = m.eitem || "";
      document.getElementById("ecategoria").value = m.ecategoria || "";
      document.getElementById("equantidade").value = m.equantidade == null ? "" : m.equantidade;
      document.getElementById("evalorunitario").value = moeda(num(m.evalorunitario));
      document.getElementById("edata").value = m.edata || "";
      document.getElementById("ecompetencia").value = m.ecompetencia || "";
      document.getElementById("efornecedor").value = m.efornecedor || "";
      document.getElementById("elote").value = m.elote || "";
      document.getElementById("eestoqueminimo").value = m.eestoqueminimo == null ? "" : m.eestoqueminimo;
      document.getElementById("eobservacoes").value = m.eobservacoes || "";
    }
    if (typeof window.fmSincronizarValoresBuscasCadastro === "function") window.fmSincronizarValoresBuscasCadastro();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  window.excluirEstoque = function (i) {
    var m = movimentos()[i];
    if (!m) return;
    if (m.epneuid) {
      alert('Esta movimentação está vinculada a um pneu e não pode ser excluída isoladamente. Registre a retirada ou outra movimentação no módulo Pneus para preservar o estoque e o histórico.'); return;
    }
    if (m.etipo !== "Saída") {
      var restante = movimentos().filter(function (x, j) { return j !== i; });
      var ent = 0, sai = 0;
      restante.forEach(function (x) {
        if (chave(x.eitem) !== chave(m.eitem)) return;
        if (x.etipo === "Saída") sai += qtd(x); else ent += qtd(x);
      });
      if (ent - sai < 0) {
        alert("Não é possível excluir esta entrada: existem saídas registradas que dependem dela.");
        return;
      }
    }
    if (typeof window.fmExcluirVinculado === 'function') return window.fmExcluirVinculado('estoque', i);
    if (!confirm("Excluir esta movimentação?")) return;
    lista().splice(i, 1);
    persistir();
    renderModulo("estoque");
    if (typeof renderDashboard === "function") renderDashboard();
  };

  window.novaSaidaDoItem = function (nome) {
    limparFormEstoqueSaida();
    estoqueTab("saida");
    preencherItensSaida();
    var sel = document.getElementById("sitem");
    if (sel) sel.value = nome;
    atualizarSaldoItemSaida();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  window.aplicarFiltrosEstoque = function () { pag.entrada = 1; pag.saida = 1; pag.saldo = 1; renderModulo("estoque"); };
  window.limparFiltrosEstoque = function () {
    ["filtroEstoqueItem", "filtroEstoqueCategoria", "filtroEstoqueVeiculo", "filtroEstoqueSituacao", "filtroEstoqueIni", "filtroEstoqueFim"]
      .forEach(function (id) { var el = document.getElementById(id); if (el) el.value = ""; });
    pag.entrada = 1; pag.saida = 1; pag.saldo = 1;
    renderModulo("estoque");
  };

  /* ---- paginação no padrão dos outros módulos ---- */
  window.estoquePagina = function (tipo, p) {
    pag[tipo] = Math.max(1, Number(p) || 1);
    renderModulo("estoque");
  };
  window.estoqueMudarPagina = function (tipo, direcao) {
    window.estoquePagina(tipo, (pag[tipo] || 1) + Number(direcao));
  };

  function pager(tipo, total, containerId) {
    var el = document.getElementById(containerId);
    if (!el) return;
    var porPagina = itensPorPagina();
    var totalPag = Math.max(1, Math.ceil(total / porPagina));
    if (pag[tipo] > totalPag) pag[tipo] = totalPag;
    if (pag[tipo] < 1) pag[tipo] = 1;
    var atual = pag[tipo];
    var ini = "estoquePagina('" + tipo + "',";
    el.innerHTML =
      '<div class="paginacao-global">' +
        '<button ' + (atual === 1 ? "disabled" : "") + ' onclick="' + ini + '1)">&lt;&lt; Primeira</button>' +
        '<button ' + (atual === 1 ? "disabled" : "") + " onclick=\"estoqueMudarPagina('" + tipo + "',-1)\">&lt; Anterior</button>" +
        '<div class="pagina-info">Página ' + atual + " de " + totalPag + "</div>" +
        '<button ' + (atual === totalPag ? "disabled" : "") + " onclick=\"estoqueMudarPagina('" + tipo + "',1)\">Próxima &gt;</button>" +
        '<button ' + (atual === totalPag ? "disabled" : "") + ' onclick="' + ini + totalPag + ')">Última &gt;&gt;</button>' +
      "</div>";
  }

  /* ---- render ---- */
  function renderEstoquePro() {
    preencherItensSaida();
    preencherSelectVeiculos("splaca");
    if (window.FMPneusFrota && window.FMPneusFrota.atualizarSaidaForm) window.FMPneusFrota.atualizarSaidaForm();

    var pos = posicaoEstoque();
    var lista = Object.keys(pos).map(function (k) { return pos[k]; })
      .sort(function (a, b) { return a.item.localeCompare(b.item, "pt-BR"); });

    var totEnt = 0, totSai = 0, valor = 0, zerados = 0;
    lista.forEach(function (it) {
      totEnt += it.entradas; totSai += it.saidas; valor += it.valorSaldo;
      if (it.saldo <= 0) zerados++;
    });
    var cards = {
      estoqueItens: lista.length,
      estoqueSaldo: nBR(totEnt - totSai),
      estoqueEntradas: nBR(totEnt),
      estoqueSaidas: nBR(totSai),
      estoqueValor: moeda(valor),
      estoqueZerados: zerados
    };
    Object.keys(cards).forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.textContent = cards[id];
    });

    // tabela entradas
    var ent = filtrados("Entrada");
    pager("entrada", ent.length, "pagEstoqueEntradas");
    var iniE = (pag.entrada - 1) * itensPorPagina();
    var tbE = document.getElementById("listaEstoqueEntradas");
    if (tbE) {
      tbE.innerHTML = ent.length ? ent.slice(iniE, iniE + itensPorPagina()).map(function (x) {
        var m = x.mov;
        return '<tr><td><b>' + (m.eitem || "--") + "</b></td><td>" + (m.ecategoria || "--") + "</td><td>" + dataBRx(m.edata) +
          "</td><td>" + nBR(m.equantidade) + "</td><td>" + moeda(num(m.evalorunitario)) +
          "</td><td><b>" + moeda(qtd(m) * num(m.evalorunitario)) + "</b></td><td>" + (m.efornecedor || "--") +
          "</td><td>" + (m.elote || "--") + "</td><td>" + (m.eobservacoes || "--") +
          '</td><td><button class="btn-edit" onclick="editarEstoque(' + x.i + ')">✎</button>' +
          '<button class="btn-del" onclick="excluirEstoque(' + x.i + ')">✕</button></td></tr>';
      }).join("") : '<tr><td colspan="10" class="text-center text-muted">Nenhuma entrada registrada</td></tr>';
    }

    // tabela saídas
    var sai = filtrados("Saída");
    pager("saida", sai.length, "pagEstoqueSaidas");
    var iniS = (pag.saida - 1) * itensPorPagina();
    var tbS = document.getElementById("listaEstoqueSaidas");
    if (tbS) {
      tbS.innerHTML = sai.length ? sai.slice(iniS, iniS + itensPorPagina()).map(function (x) {
        var m = x.mov;
        return '<tr><td><b>' + (m.eitem || "--") + "</b></td><td>" + (m.ecategoria || "--") + "</td><td>" + dataBRx(m.edata) +
          "</td><td>" + nBR(m.equantidade) + "</td><td>" + moeda(num(m.evalorunitario)) +
          "</td><td><b>" + moeda(qtd(m) * num(m.evalorunitario)) + "</b></td><td>" + (m.eplaca || "--") +
          "</td><td>" + (m.eresponsavel || "--") + "</td><td>" + (m.elote || "--") + "</td><td>" + (m.eobservacoes || "--") +
          '</td><td><button class="btn-edit" onclick="editarEstoque(' + x.i + ')">✎</button>' +
          '<button class="btn-del" onclick="excluirEstoque(' + x.i + ')">✕</button></td></tr>';
      }).join("") : '<tr><td colspan="11" class="text-center text-muted">Nenhuma saída registrada</td></tr>';
    }

    // posição
    var f = filtro(), termo = f.item.trim().toLowerCase();
    var listaPos = lista.filter(function (it) {
      var sit = it.saldo <= 0 ? "sem" : (it.minimo > 0 && it.saldo <= it.minimo ? "baixo" : "ok");
      return (!termo || it.item.toLowerCase().indexOf(termo) >= 0) && (!f.cat || it.categoria === f.cat) && (!f.sit || f.sit === sit);
    });
    pager("saldo", listaPos.length, "pagEstoqueSaldo");
    var iniP = (pag.saldo - 1) * itensPorPagina();
    var tbP = document.getElementById("listaEstoqueSaldo");
    if (tbP) {
      tbP.innerHTML = listaPos.length ? listaPos.slice(iniP, iniP + itensPorPagina()).map(function (it) {
        var badge = it.saldo <= 0
          ? '<span class="badge bg-danger">Sem estoque</span>'
          : (it.minimo > 0 && it.saldo <= it.minimo
            ? '<span class="badge bg-warning text-dark">Estoque baixo</span>'
            : '<span class="badge bg-success">Disponível</span>');
        var nomeSeguro = it.item.replace(/'/g, "\\'");
        return "<tr><td><b>" + it.item + "</b></td><td>" + (it.categoria || "--") + "</td><td>" + nBR(it.entradas) +
          "</td><td>" + nBR(it.saidas) + "</td><td><b>" + nBR(it.saldo) + "</b></td><td>" + moeda(it.custoMedio) +
          "</td><td>" + moeda(it.valorSaldo) + "</td><td>" + badge +
          '</td><td><button class="btn btn-sm btn-outline-primary" ' + (it.saldo <= 0 ? "disabled" : "") +
          " onclick=\"novaSaidaDoItem('" + nomeSeguro + "')\">Dar saída</button></td></tr>";
      }).join("") : '<tr><td colspan="9" class="text-center text-muted">Nenhum item cadastrado</td></tr>';
    }

    var cont = document.getElementById("contFiltro_estoque");
    if (cont) {
      var filtrando = f.item || f.cat || f.ini || f.fim;
      cont.textContent = filtrando ? ent.length + " entrada(s) e " + sai.length + " saída(s) encontradas" : "";
    }
  }

  function instalar() {
    if (typeof window.renderModulo !== "function") return false;
    var anterior = window.renderModulo;
    window.renderModulo = function (modulo) {
      if (modulo === "estoque") {
        try { renderEstoquePro(); } catch (e) { console.error(e); }
        return;
      }
      return anterior.apply(this, arguments);
    };
    return true;
  }

  /* Saídas antigas (ou lançadas antes desta atualização) também passam a
     aparecer nas manutenções: verificamos pendências e sincronizamos. */
  function pendenciasManutencao() {
    try {
      var mans = listaManutencoes();
      return lista().some(function (m) {
        if (m.fmManutencaoExcluida || m.etipo !== "Saída" || !String(m.eplaca || "").trim()) return false;
        if (!m.eid) return true;
        return !mans.some(function (x) {
          return x && x.morigem === "estoque" && x.mestoqueid === m.eid;
        });
      });
    } catch (e) { return false; }
  }

  function conciliar() {
    // Nunca crie/remova manutencoes usando listas ainda parciais. Aguarde a
    // confirmacao do banco para Estoque e Manutencoes nesta sessao.
    if (typeof window.fmModuloCarregado === "function" &&
        (!window.fmModuloCarregado("estoque") || !window.fmModuloCarregado("manutencoes"))) return;
    if (!pendenciasManutencao()) return;
    try {
      sincronizarManutencoesEstoque();
      persistir(true);
    } catch (e) { console.error(e); }
  }
  window.fmConciliarManutencoesEstoque = conciliar;

  function iniciar() {
    instalar();
    try { renderEstoquePro(); } catch (e) { /* db pode não estar pronto */ }
  }

  if (document.readyState === "complete" || document.readyState === "interactive") setTimeout(iniciar, 0);
  else document.addEventListener("DOMContentLoaded", iniciar);
  window.addEventListener("load", function () {
    [300, 1500, 3000, 5000].forEach(function (t) {
      setTimeout(function () {
        try { renderEstoquePro(); } catch (e) {}
        conciliar();
      }, t);
    });
  });

})();

/* Valor total automático na Entrada do estoque (quantidade × valor unitário) */
(function () {
  function num(v) {
    var s = String(v == null ? "" : v).replace(/[^\d,.-]/g, "");
    if (s.indexOf(",") >= 0) s = s.replace(/\./g, "").replace(",", ".");
    return parseFloat(s) || 0;
  }
  window.atualizarTotalEntradaEstoque = function () {
    var tot = document.getElementById("etotalcampo");
    if (!tot) return;
    var q = num((document.getElementById("equantidade") || {}).value);
    var u = num((document.getElementById("evalorunitario") || {}).value);
    tot.value = q > 0 && u > 0 ? "Total: " + (q * u).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "";
    tot.title = "Quantidade × valor unitário";
  };
  document.addEventListener("input", function (e) {
    if (e.target && (e.target.id === "equantidade" || e.target.id === "evalorunitario")) setTimeout(window.atualizarTotalEntradaEstoque, 0);
  }, true);
  document.addEventListener("click", function () { setTimeout(window.atualizarTotalEntradaEstoque, 120); }, true);
})();
