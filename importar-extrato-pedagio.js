/* Extrato de pedágios: leitura local, consolidação por placa e confirmação explícita. */
(function () {
  'use strict';
  var grupos = [], divergencias = [], arquivo = '', salvando = null, mensagem = '', competencias = {}, datasResumo = {}, competenciasResumo = {}, cancelados = new Set(), resumosCancelados = new Set();
  var aguardandoBanco = 'Aguardando confirmação do banco';
  function el(id) { return document.getElementById(id); }
  function texto(v) { return String(v == null ? '' : v).trim(); }
  function normalizar(v) { return texto(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, ''); }
  function campo(row, cab, nomes) { for (var i = 0; i < nomes.length; i++) { var ix = cab.indexOf(nomes[i]); if (ix >= 0 && texto(row[ix])) return row[ix]; } return ''; }
  var datasDevolucao = {};
  function diaInformado(v) { return /^\d{4}-\d{2}-\d{2}$/.test(v || '') && data(v.split('-').reverse().join('/')) === v; }
  function mesDetalhe(d, g) { return (d.data || datasDevolucao[g.id] || '').slice(0,7); }
  function placa(v) { return texto(v).toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  function esc(v) { return texto(v).replace(/[&<>"']/g, function (c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function reais(c) { return (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); }
  function centavos(v) { if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 100) : NaN; var s = texto(v).replace(/[^\d,.-]/g, ''); if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); return s && Number.isFinite(Number(s)) ? Math.round(Number(s) * 100) : NaN; }
  function data(v, wb) {
    if (v instanceof Date && !isNaN(v)) return [v.getFullYear(), String(v.getMonth() + 1).padStart(2, '0'), String(v.getDate()).padStart(2, '0')].join('-');
    var s = texto(v), ano, mes, dia, m;
    // Datas do Excel podem vir como número mesmo com cellDates:true (célula sem formato de data).
    if (typeof v === 'number' || /^\d{5}(?:[.,]\d+)?$/.test(s)) {
      var serial = typeof v === 'number' ? v : Number(s.replace(',', '.'));
      if (!Number.isFinite(serial) || serial < 1 || serial >= 2958466 || !window.XLSX || !XLSX.SSF || !XLSX.SSF.parse_date_code) return '';
      var excel = XLSX.SSF.parse_date_code(serial, { date1904: !!(wb && wb.Workbook && wb.Workbook.WBProps && wb.Workbook.WBProps.date1904) });
      if (!excel) return '';
      ano = excel.y; mes = excel.m; dia = excel.d;
    } else if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?=$|[ T])/))) {
      dia = Number(m[1]); mes = Number(m[2]); ano = Number(m[3]);
    } else if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?=$|[ T])/))) {
      ano = Number(m[1]); mes = Number(m[2]); dia = Number(m[3]);
    } else return '';
    var d = new Date(ano, mes - 1, dia);
    return d.getFullYear() === ano && d.getMonth() + 1 === mes && d.getDate() === dia ? String(ano).padStart(4, '0') + '-' + String(mes).padStart(2, '0') + '-' + String(dia).padStart(2, '0') : '';
  }
  function erroCampo(aba, linha, nome, valor) {
    return new Error(aba + ', linha ' + linha + ': ' + nome + ' inválido(a). Valor lido: ' + (texto(valor) ? '"' + texto(valor).slice(0, 100) + '"' : '(vazio)') + '. Nenhum lançamento foi salvo.');
  }
  function coluna(row, cab, nome) { return row[cab.indexOf(nome)]; }
  function lerDevolucoes(wb, agrupados) {
    if (!wb.Sheets.OUTROS_SERVICOS) return [];
    var camposValor = ['VALOR','VALOR_TOTAL','VALOR_SERVICO','VALOR_CREDITO'], camposPlaca = ['PLACA','PLACA_VEICULO'];
    var aba = linhas(wb, 'OUTROS_SERVICOS', [camposPlaca, camposValor]), cab = aba.cab, ignoradas = 0;
    var vistos = new Set();
    aba.rows.forEach(function (row, i) {
      var linha = aba.numeros[i], valor = centavos(campo(row, cab, camposValor));
      if (!Number.isSafeInteger(valor)) throw new Error('Valor inválido em OUTROS_SERVICOS, linha ' + linha + '.');
      if (valor <= 0) { ignoradas++; return; }
      var p = placa(campo(row, cab, camposPlaca));
      if (!/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(p)) throw new Error('Devolução sem placa válida em OUTROS_SERVICOS, linha ' + linha + '. Confira antes de importar.');
      var raw = campo(row, cab, ['DATA','DATA_HORA','DATA_SERVICO','DATA_CREDITO','DATA_OCORRENCIA']), dia = data(raw, wb);
      if (texto(raw) && !dia) throw erroCampo('OUTROS_SERVICOS', linha, 'data', raw);
      var servico = texto(campo(row, cab, ['DESCRICAO','SERVICO','TIPO_SERVICO','DESCRICAO_SERVICO','MOTIVO','HISTORICO','TIPO']));
      var tag = texto(campo(row, cab, ['TAG','NUMERO_TAG'])), ref = texto(campo(row, cab, ['ID','REFERENCIA','PROTOCOLO','DOCUMENTO','TRANSACAO','CODIGO','NUMERO']));
      var original = {}; aba.cabOriginal.forEach(function (h, n) { original[h] = texto(row[n]); });
      var d = { placa:p, data:dia, dataHora:texto(raw), tag:tag, rodovia:'', praca:servico || 'Devolução da operadora', categoria:'Devolução de pedágio', natureza:'devolucao', servico:servico, referencia:ref, aba:'OUTROS_SERVICOS', linha:linha, original:original, centavos:-valor, valor:-valor / 100 };
      // Não usa nome do arquivo, número da linha ou data informada na prévia: reimportar não repete o crédito.
      d.chave = ['devolucao', p, d.dataHora, tag, normalizar(servico), ref, valor].join('|');
      if (vistos.has(d.chave)) throw new Error('Devoluções indistinguíveis em OUTROS_SERVICOS (linha ' + linha + '). Confira a referência para não duplicar abatimentos.');
      vistos.add(d.chave);
      var grupo = agrupados.get(p);
      if (!grupo) { grupo = { id:p, placa:p, meses:[], detalhes:[], cents:0 }; agrupados.set(p, grupo); }
      if (dia && grupo.meses.indexOf(dia.slice(0,7)) < 0) grupo.meses.push(dia.slice(0,7));
      grupo.detalhes.push(d); grupo.cents -= valor;
    });
    return ignoradas ? [ignoradas + ' linha(s) de OUTROS_SERVICOS com valor zero ou negativo não foram abatidas. Confira separadamente.'] : [];
  }
  function linhas(wb, nome, cabecalhos) {
    var sh = wb.Sheets[nome]; if (!sh) throw new Error('A aba ' + nome + ' não foi encontrada.');
    // Alguns extratos declaram !ref=A1 mesmo com milhares de células: expandir a área real.
    var keys = Object.keys(sh).filter(function (k) { return /^[A-Z]+\d+$/.test(k); });
    if (keys.length) {
      var maxR = 1, maxC = 0;
      keys.forEach(function (k) { var m = k.match(/^([A-Z]+)(\d+)$/), c = 0; for (var i = 0; i < m[1].length; i++) c = c * 26 + m[1].charCodeAt(i) - 64; maxR = Math.max(maxR, Number(m[2])); maxC = Math.max(maxC, c); });
      sh['!ref'] = 'A1:' + XLSX.utils.encode_cell({ r: maxR - 1, c: maxC - 1 });
    }
    // Mantém as linhas em branco para exibir a posição real da célula em caso de erro.
    var rows = XLSX.utils.sheet_to_json(sh, { header: 1, defval: '', raw: true, blankrows: true });
    var obrigatorios = cabecalhos.map(function (h) { return Array.isArray(h) ? h : [h]; });
    var faltam = obrigatorios, cab, i;
    for (i = 0; i < rows.length; i++) {
      cab = rows[i].map(normalizar);
      var ausentes = obrigatorios.filter(function (nomes) {
        return !nomes.some(function (h) { return cab.indexOf(h) >= 0; });
      });
      if (ausentes.length < faltam.length) faltam = ausentes;
      if (!ausentes.length) break;
    }
    if (i === rows.length) throw new Error('Colunas obrigatórias não encontradas na aba ' + nome + ': ' + faltam.map(function (nomes) { return nomes[0] === 'PRACA' ? 'PRAÇA' : nomes[0]; }).join(', ') + '. Nenhum lançamento foi salvo.');
    var resultado = { cab: cab, cabOriginal: rows[i].map(function (v) { return texto(v).toUpperCase(); }), rows: [], numeros: [] };
    for (i++; i < rows.length; i++) {
      if (!rows[i].some(function (v) { return texto(v); })) continue;
      resultado.rows.push(rows[i]);
      resultado.numeros.push(i + 1);
    }
    return resultado;
  }
  function chave(d) { return [placa(d.placa), d.dataHora, texto(d.tag), texto(d.rodovia).toUpperCase(), texto(d.praca).toUpperCase(), d.centavos].join('|'); }
  function referenciaResumo(d) { return [d.extrato, d.placa, d.categoria.toUpperCase()].join('|'); }
  function resumosExistentes() {
    var out = new Set();
    if (typeof db !== 'undefined' && Array.isArray(db.custos)) db.custos.forEach(function (c) {
      if (c.origem === 'pedagio_resumo' && c.referenciaResumo) out.add(c.referenciaResumo);
    });
    return out;
  }
  function chavesDoCusto(c) {
    if (c.origem !== 'pedagio_importado' || !Array.isArray(c.detalhesPedagio)) return [];
    return c.detalhesPedagio.map(function (d) {
      return d.chave || (d.dataHora && d.valor != null ? chave({ placa:c.veiculo, dataHora:d.dataHora, tag:d.tag, rodovia:d.rodovia, praca:d.praca, centavos:Math.round(Number(d.valor) * 100) }) : '');
    }).filter(Boolean);
  }
  function existentes() {
    var out = new Set();
    if (typeof db !== 'undefined' && Array.isArray(db.custos)) db.custos.forEach(function (c) {
      chavesDoCusto(c).forEach(function (ref) { out.add(ref); });
    });
    return out;
  }
  function duplicadosNoBanco(registro, custos) {
    var chavesNovas = new Set(chavesDoCusto(registro));
    return custos.filter(function (c) {
      if (c.id === registro.id) return true;
      if (registro.origem === 'pedagio_resumo') return c.origem === 'pedagio_resumo' && c.referenciaResumo === registro.referenciaResumo;
      return chavesDoCusto(c).some(function (ref) { return chavesNovas.has(ref); });
    });
  }
  function ler(wb, nomeArquivo) {
    var det = linhas(wb, 'PASSAGENS_PEDAGIO', ['PLACA','TAG','DATA','RODOVIA','PRACA','VALOR']);
    var resumo = linhas(wb, 'RESUMO_PASSAGENS_PEDAGIO', ['PLACA','CATEGORIA','PASSAGENS','VALOR']);
    var agrupados = new Map(), totais = new Map(), repetidos = new Set();
    det.rows.forEach(function (row, i) {
      var linha = det.numeros[i], p = placa(coluna(row, det.cab, 'PLACA')), raw = coluna(row, det.cab, 'DATA'), dia = data(raw, wb), rawValor = coluna(row, det.cab, 'VALOR'), valor = centavos(rawValor);
      if (!p) throw erroCampo('PASSAGENS_PEDAGIO', linha, 'placa', coluna(row, det.cab, 'PLACA'));
      if (!dia) throw erroCampo('PASSAGENS_PEDAGIO', linha, 'data', raw);
      if (!Number.isSafeInteger(valor) || valor <= 0) throw erroCampo('PASSAGENS_PEDAGIO', linha, 'valor', rawValor);
      var categoria = texto(coluna(row, det.cab, 'CATEGORIA')), d = { placa:p, data:dia, dataHora:texto(raw), tag:texto(coluna(row, det.cab, 'TAG')), rodovia:texto(coluna(row, det.cab, 'RODOVIA')), praca:texto(coluna(row, det.cab, 'PRACA')), categoria:categoria, centavos:valor, valor:valor / 100 };
      d.chave = chave(d);
      if (repetidos.has(d.chave)) throw new Error('Passagem repetida na planilha (linha ' + linha + ').');
      repetidos.add(d.chave);
      var key = p + '|' + categoria.toUpperCase(), sub = totais.get(key) || { count:0, cents:0 }; sub.count++; sub.cents += valor; totais.set(key, sub);
       var mes = dia.slice(0,7), id = p, grupo = agrupados.get(id);
       if (!grupo) { grupo = { id:id, placa:p, meses:[], detalhes:[], cents:0 }; agrupados.set(id, grupo); }
       if (grupo.meses.indexOf(mes) < 0) grupo.meses.push(mes);
      grupo.detalhes.push(d); grupo.cents += valor;
    });
    var alertas = [];
    resumo.rows.forEach(function (row) {
      var p = placa(coluna(row, resumo.cab, 'PLACA')), categoria = texto(coluna(row, resumo.cab, 'CATEGORIA'));
      if (!p) return;
      var n = Number(coluna(row, resumo.cab, 'PASSAGENS')), c = centavos(coluna(row, resumo.cab, 'VALOR'));
      if (!Number.isInteger(n) || !Number.isSafeInteger(c)) throw new Error('Resumo inválido para ' + p + '.');
      var key = p + '|' + categoria.toUpperCase(), detalhe = totais.get(key) || { count:0, cents:0 };
      if (n !== detalhe.count || c !== detalhe.cents) alertas.push({ placa:p, categoria:categoria, count:n - detalhe.count, cents:c - detalhe.cents });
      totais.delete(key);
    });
    totais.forEach(function (v, key) { alertas.push({ placa:key.split('|')[0], categoria:key.split('|')[1], count:-v.count, cents:-v.cents }); });
     // A referência usa o conteúdo do extrato, não o nome do arquivo: renomear não libera duplicatas.
     var assinatura = Array.from(repetidos).sort().join('\n') + '\n' + resumo.rows.map(function (r) { return [placa(coluna(r, resumo.cab, 'PLACA')), texto(coluna(r, resumo.cab, 'CATEGORIA')).toUpperCase(), coluna(r, resumo.cab, 'PASSAGENS'), centavos(coluna(r, resumo.cab, 'VALOR'))].join('|'); }).sort().join('\n');
     var hash = 2166136261;
     for (var j = 0; j < assinatura.length; j++) { hash ^= assinatura.charCodeAt(j); hash = Math.imul(hash, 16777619); }
     var numeroExtrato = texto(nomeArquivo).match(/^Extrato[_ -](\d+)(?:-\d+)?\.xlsx?$/i);
     alertas.forEach(function (d) { d.extrato = numeroExtrato ? 'extrato-' + numeroExtrato[1] : (hash >>> 0).toString(36); });
     var avisos = lerDevolucoes(wb, agrupados);
     return { grupos:Array.from(agrupados.values()).sort(function (a,b) { return a.placa.localeCompare(b.placa); }), divergencias:alertas, avisos:avisos };
  }
  function cadastro(p) {
    if (typeof db === 'undefined' || !Array.isArray(db.veiculos)) return null;
    return db.veiculos.find(function (v) { return placa(v.vplaca) === p; }) || null;
  }
  function pendentes(g) { var vistos = existentes(); return g.detalhes.filter(function (d) { return !vistos.has(d.chave); }); }
  function previa(g) {
    if (salvando && salvando.grupo === g.id) return salvando.previa;
    var detalhes = cancelados.has(g.id) ? [] : pendentes(g), bruto = 0, devolucoes = 0;
    detalhes.forEach(function (d) { if (d.natureza === 'devolucao') devolucoes -= d.centavos; else bruto += d.centavos; });
    var semData = detalhes.some(function (d) { return !d.data; }), dataOk = !semData || diaInformado(datasDevolucao[g.id]);
    var meses = Array.from(new Set(detalhes.map(function (d) { return mesDetalhe(d, g); }).filter(Boolean))).sort();
    return { detalhes:detalhes, bruto:bruto, devolucoes:devolucoes, liquido:bruto - devolucoes, semData:semData, dataOk:dataOk, meses:meses, mes:competencias[g.id] || (meses.length === 1 ? meses[0] : '') };
  }
  function desenhar() {
    var box = el('cusPedPrevia'); if (!box) return;
    var pend = grupos.map(previa).filter(function (x) { return x.detalhes.length; });
    var bruto = pend.reduce(function (s,x) { return s + x.bruto; },0), devolucoes = pend.reduce(function (s,x) { return s + x.devolucoes; },0);
    var resumo = el('cusPedResumo');
    resumo.className = salvando ? 'alert alert-info py-2 my-2' : 'cus-note';
    resumo.textContent = (mensagem ? mensagem + ' — ' : '') + arquivo + ' · ' + pend.length + ' pré-lançamento(s) por placa · Passagens: ' + reais(bruto) + ' · Devoluções: ' + reais(devolucoes) + ' · Líquido: ' + reais(bruto - devolucoes) + '.';
    var prontoBanco = typeof window.fmModuloCarregado === 'function' && window.fmModuloCarregado('custos') && window.fmModuloCarregado('veiculos');
    var bloqueado = salvando ? ' disabled' : '';
    el('cusPedArquivo').disabled = el('cusPedCancelarTodos').disabled = !!salvando;
    el('cusPedLinhas').innerHTML = grupos.map(function (g, i) {
      var x = previa(g); if (!x.detalhes.length) return '';
      var v = cadastro(g.placa), pronto = !!v && texto(v.vstatus).toUpperCase() !== 'VENDIDO', meses = x.meses, selecionado = x.mes;
      var celulaMes = meses.length === 1 ? esc(meses[0].slice(5) + '/' + meses[0].slice(0,4)) : '<select' + bloqueado + ' class="form-select form-select-sm" data-ped-competencia="' + i + '" aria-label="Competência de ' + esc(g.placa) + '"><option value="">Escolha o mês</option>' + meses.map(function (m) { return '<option value="' + m + '"' + (m === selecionado ? ' selected' : '') + '>' + m.slice(5) + '/' + m.slice(0,4) + '</option>'; }).join('') + '</select>';
      if (x.semData) celulaMes += '<label class="cus-mini">Data conferida das devoluções sem data<input' + bloqueado + ' type="date" class="form-control form-control-sm" data-ped-data-devolucao="' + i + '" value="' + esc(datasDevolucao[g.id] || '') + '"></label>';
      var passagens = x.detalhes.filter(function (d) { return d.natureza !== 'devolucao'; }).length, creditos = x.detalhes.length - passagens;
      var situacao = salvando && salvando.grupo === g.id ? aguardandoBanco : !prontoBanco ? 'Aguardando dados' : !v ? 'Veículo não cadastrado' : !pronto ? 'Veículo vendido' : !x.dataOk ? 'Informe a data das devoluções' : !selecionado ? 'Escolha a competência' : x.liquido < 0 ? 'Crédito líquido: reduzirá a despesa de pedágio' : 'Aguardando confirmação';
      return '<tr><td><b>' + esc(g.placa) + '</b></td><td>' + celulaMes + '</td><td>' + passagens + ' passagem(ns) · ' + creditos + ' devolução(ões)</td><td>' + reais(x.bruto) + '</td><td>' + reais(x.devolucoes) + '</td><td><b>' + reais(x.liquido) + '</b></td><td>' + situacao + '</td><td class="cus-history-actions">' + (prontoBanco && pronto && selecionado && x.dataOk ? '<button' + bloqueado + ' type="button" class="btn btn-primary btn-sm" data-ped-confirmar="' + i + '">Confirmar lançamento</button>' : '') + '<button' + bloqueado + ' type="button" class="btn btn-outline-secondary btn-sm" data-ped-cancelar="' + i + '">Cancelar</button></td></tr>';
    }).join('');
     var vistosResumo = resumosExistentes();
      var avisos = divergencias.filter(function (d, i) { return !resumosCancelados.has(i); });
      el('cusPedDivergencias').innerHTML = avisos.length ? '<strong>Diferenças do resumo para conferência:</strong> ' + avisos.map(function (d) { return esc(d.placa) + ' · ' + esc(d.categoria) + ' · ' + d.count + ' passagem(ns) · ' + reais(d.cents) + (vistosResumo.has(referenciaResumo(d)) ? ' (lançado)' : ''); }).join('; ') : 'Nenhuma diferença do resumo pendente nesta prévia.';
     el('cusPedResumoLinhas').innerHTML = divergencias.map(function (d, i) {
       var enviando = salvando && salvando.resumo === i;
       if (resumosCancelados.has(i) || d.count <= 0 || d.cents <= 0 || (!enviando && vistosResumo.has(referenciaResumo(d)))) return '';
       var v = cadastro(d.placa), pronto = !!v && texto(v.vstatus).toUpperCase() !== 'VENDIDO', dia = datasResumo[i] || '', mes = competenciasResumo[i] || (dia ? dia.slice(0,7) : '');
       var situacao = enviando ? aguardandoBanco : !prontoBanco ? 'Aguardando dados' : !v ? 'Veículo não cadastrado' : !pronto ? 'Veículo vendido' : !dia || !mes ? 'Informe data e competência' : 'Aguardando confirmação';
       return '<tr><td><b>' + esc(d.placa) + '</b></td><td>' + d.count + ' sem detalhe</td><td><b>' + reais(d.cents) + '</b></td><td><input' + bloqueado + ' type="date" class="form-control form-control-sm" data-ped-resumo-data="' + i + '" aria-label="Data conferida para ' + esc(d.placa) + '" value="' + esc(dia) + '"></td><td><input' + bloqueado + ' type="month" class="form-control form-control-sm" data-ped-resumo-mes="' + i + '" aria-label="Competência conferida para ' + esc(d.placa) + '" value="' + esc(mes) + '"></td><td>' + situacao + '</td><td class="cus-history-actions">' + (prontoBanco && pronto && dia && mes ? '<button' + bloqueado + ' type="button" class="btn btn-primary btn-sm" data-ped-resumo-confirmar="' + i + '">Confirmar lançamento</button>' : '') + '<button' + bloqueado + ' type="button" class="btn btn-outline-secondary btn-sm" data-ped-resumo-cancelar="' + i + '">Cancelar</button></td></tr>';
     }).join('');
     el('cusPedResumoConferencia').hidden = !el('cusPedResumoLinhas').innerHTML;
      el('cusPedCancelarTodos').hidden = !pend.length && !el('cusPedResumoLinhas').innerHTML;
      el('cusPedLinhas').closest('.cus-table-wrap').hidden = !pend.length;
    box.hidden = false;
  }
  async function gravar(registro, operacao) {
    if (window.FMOperacao && !window.FMOperacao.validar(db, 'custos', registro, null)) return;
    salvando = operacao;
    mensagem = 'Salvando no banco… ' + registro.veiculo + ': aguarde a confirmação.';
    desenhar();
    if (typeof window.statusNuvem === 'function') window.statusNuvem('Salvando no banco...', '#0d6efd');
    var confirmado = false, jaLancado = false;
    try {
      if (typeof window.fmSalvarPedagioImportado !== 'function') throw new Error('Gravação indisponível.');
      var resultado = await window.fmSalvarPedagioImportado(registro, function (custos) { return duplicadosNoBanco(registro, custos); });
      resultado.registros.forEach(function (custo) {
        if (!db.custos.some(function (c) { return c.id === custo.id; })) db.custos.push(custo);
      });
      confirmado = true;
      jaLancado = resultado.jaLancado;
      mensagem = registro.veiculo + (jaLancado ? ': o banco já tem itens deste lançamento. Confira o que restou na prévia antes de confirmar.' : ': lançamento confirmado no banco.');
    } catch (err) {
      var codigo = texto(err && err.code).split('/').pop();
      var limite = codigo === 'custos-limite' || /maximum allowed size|maximum size|document.{0,80}too (?:large|big)|1[,.]?048[,.]?576 bytes|larger than .{0,20} bytes/i.test(texto(err && err.message));
      console.error('Falha ao confirmar lançamento de pedágio:', err);
      var motivo = limite ? 'O armazenamento de Custos atingiu o limite de tamanho do banco. Os dados continuam na prévia.'
        : codigo === 'unauthenticated' ? 'Entre novamente no sistema para salvar.'
        : codigo === 'permission-denied' ? 'O banco recusou o acesso. Verifique sua permissão para gravar em Custos.'
        : codigo === 'custos-leitura' ? 'Não foi possível conferir o histórico de Custos. Atualize a página antes de tentar novamente.'
        : codigo === 'unavailable' || codigo === 'deadline-exceeded' ? 'Não foi possível confirmar a gravação. Verifique a conexão e tente novamente.'
        : 'O banco não confirmou a gravação. Os dados continuam na prévia; tente novamente.';
      mensagem = registro.veiculo + ': não foi possível salvar. ' + motivo;
    } finally {
      salvando = null;
    }
    desenhar();
    if (typeof window.statusNuvem === 'function') {
      if (!confirmado) window.statusNuvem('Não foi possível confirmar o pedágio no banco. Confira a prévia.', '#dc3545');
      else if (jaLancado) window.statusNuvem('O banco já tem itens deste lançamento. Confira a prévia.', '#fd7e14');
      else window.statusNuvem('Salvo e confirmado no banco de dados', '#198754');
    }
    if (confirmado && typeof window.renderCustosFrota === 'function') window.renderCustosFrota(true);
  }
  async function confirmarResumo(i) {
    if (salvando || typeof window.fmModuloCarregado !== 'function' || !window.fmModuloCarregado('custos') || !window.fmModuloCarregado('veiculos')) return;
    var d = divergencias[i];
    if (!d || resumosCancelados.has(i) || d.count <= 0 || d.cents <= 0 || typeof db === 'undefined' || !Array.isArray(db.custos)) return;
    var v = cadastro(d.placa), dia = datasResumo[i], mes = competenciasResumo[i] || (dia ? dia.slice(0,7) : ''), ref = referenciaResumo(d);
    if (!v || texto(v.vstatus).toUpperCase() === 'VENDIDO' || !/^\d{4}-\d{2}-\d{2}$/.test(dia || '') || data(dia.split('-').reverse().join('/')) !== dia || !/^\d{4}-(0[1-9]|1[0-2])$/.test(mes || '') || resumosExistentes().has(ref)) { desenhar(); return; }
    if (!confirm('O resumo indica ' + d.count + ' passagem(ns) de ' + v.vplaca + ' sem data ou praça detalhada. Conferiu que ' + reais(d.cents) + ' ainda não foi lançado? Salvar em ' + dia.split('-').reverse().join('/') + ', competência ' + mes.slice(5) + '/' + mes.slice(0,4) + '?')) return;
    var registro = { id:'cus-ped-res-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2,9), data:dia, competencia:mes, veiculo:v.vplaca, motorista:v.vmotorista || '', categoria:'Pedágio', tipo:'variavel', descricao:'Pedágio do resumo · ' + d.count + ' passagem(ns) sem detalhe', valor:d.cents / 100, parcelas:1, status:'Realizado', rateio:'nao', observacao:'Extrato ' + arquivo + ' · diferença do resumo sem data/praça das passagens; data do lançamento informada após conferência', origem:'pedagio_resumo', referenciaResumo:ref, atualizadoEm:new Date().toISOString() };
    await gravar(registro, { resumo:i });
  }
  async function confirmar(i) {
    if (salvando || typeof window.fmModuloCarregado !== 'function' || !window.fmModuloCarregado('custos') || !window.fmModuloCarregado('veiculos')) return;
    var g = grupos[i]; if (!g || cancelados.has(g.id) || typeof db === 'undefined' || !Array.isArray(db.custos)) return;
    var v = cadastro(g.placa), x = previa(g), detalhes = x.detalhes, mes = x.mes;
    if (!v || texto(v.vstatus).toUpperCase() === 'VENDIDO' || !detalhes.length || !x.dataOk || !mes || x.meses.indexOf(mes) < 0) { desenhar(); return; }
    var passagens = detalhes.filter(function (d) { return d.natureza !== 'devolucao'; }).length, creditos = detalhes.length - passagens;
    if (!confirm('Confirmar ' + v.vplaca + ' na competência ' + mes.slice(5) + '/' + mes.slice(0,4) + '?\nPassagens (' + passagens + '): ' + reais(x.bruto) + '\nDevoluções (' + creditos + '): -' + reais(x.devolucoes) + '\nCusto líquido: ' + reais(x.liquido) + (x.liquido < 0 ? '\nEste crédito reduzirá a despesa de pedágio já registrada; nenhum lançamento anterior será alterado.' : ''))) return;
    var registro = { id:'cus-ped-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2,9), data:mes + '-01', competencia:mes, veiculo:v.vplaca, motorista:v.vmotorista || '', categoria:'Pedágio', tipo:'variavel', descricao:'Pedágios ' + mes.slice(5) + '/' + mes.slice(0,4) + ' · ' + passagens + ' passagens · ' + creditos + ' devoluções', valor:x.liquido / 100, valorBrutoPedagio:x.bruto / 100, valorDevolucoesPedagio:x.devolucoes / 100, parcelas:1, status:'Realizado', rateio:'nao', observacao:'Extrato ' + arquivo + ' · conferido por placa · passagens ' + reais(x.bruto) + ' menos devoluções ' + reais(x.devolucoes), origem:'pedagio_importado', detalhesPedagio:detalhes.map(function (d) { var item = Object.assign({}, d); if (!item.data) { item.data = datasDevolucao[g.id]; item.dataInformada = true; } return item; }), atualizadoEm:new Date().toISOString() };
    await gravar(registro, { grupo:g.id, previa:x });
  }
  function iniciar() {
    var pane = el('cusPane-lancamentos'); if (!pane || el('cusPedArquivo')) return;
     var box = document.createElement('section'); box.className = 'cus-panel'; box.innerHTML = '<h5>Importar extrato de pedágios</h5><p class="cus-note">As devoluções positivas de OUTROS_SERVICOS (incluindo EIXO SUSPENSO) abatem o pedágio da mesma placa. Confira passagens, devoluções e custo líquido antes de confirmar. Recargas e saldos de outras abas não são importados.</p><label for="cusPedArquivo">Planilha de extrato (.xls ou .xlsx)</label><input id="cusPedArquivo" type="file" accept=".xlsx,.xls" class="form-control" data-nao-limpar="1"><div id="cusPedPrevia" hidden><p id="cusPedResumo" class="cus-note" aria-live="polite"></p><p id="cusPedAvisos" class="cus-note" aria-live="polite"></p><button id="cusPedCancelarTodos" type="button" class="btn btn-outline-secondary btn-sm">Cancelar todos</button><div class="cus-table-wrap"><table class="table cus-table" data-sem-relatorio="1"><thead><tr><th>Placa</th><th>Competência</th><th>Itens pendentes</th><th>Passagens (bruto)</th><th>Devoluções (abatimento)</th><th>Custo líquido</th><th>Situação</th><th>Ação</th></tr></thead><tbody id="cusPedLinhas"></tbody></table></div><p id="cusPedDivergencias" class="cus-note"></p><div id="cusPedResumoConferencia" hidden><div class="cus-table-wrap"><table class="table cus-table" data-sem-relatorio="1"><thead><tr><th>Placa</th><th>Resumo</th><th>Total</th><th>Data conferida</th><th>Competência</th><th>Situação</th><th>Ação</th></tr></thead><tbody id="cusPedResumoLinhas"></tbody></table></div></div></div>';
    pane.insertBefore(box, pane.firstChild);
    el('cusPedArquivo').addEventListener('change', function (ev) {
      var file = ev.target.files && ev.target.files[0]; if (!file) return;
       if (salvando) { ev.target.value = ''; return; }
       grupos = []; divergencias = []; mensagem = ''; competencias = {}; datasResumo = {}; competenciasResumo = {}; datasDevolucao = {}; cancelados = new Set(); resumosCancelados = new Set(); el('cusPedPrevia').hidden = true;
      if (!/\.xlsx?$/i.test(file.name) || file.size > 10 * 1024 * 1024) { alert('Selecione uma planilha Excel de até 10 MB.'); ev.target.value = ''; return; }
      file.arrayBuffer().then(function (buffer) {
        if (!window.XLSX) throw new Error('Leitor de Excel indisponível.');
         var result = ler(XLSX.read(buffer, { type:'array', cellDates:true }), file.name);
        if (!result.grupos.length) throw new Error('Nenhuma passagem ou devolução encontrada.');
        arquivo = file.name; grupos = result.grupos; divergencias = result.divergencias; el('cusPedAvisos').textContent = result.avisos.join(' '); desenhar();
      }).catch(function (err) { alert('Não foi possível ler o extrato: ' + err.message); }).finally(function () { ev.target.value = ''; });
    });
     box.addEventListener('click', function (ev) {
       if (salvando) return;
       var cancelar = ev.target.closest('[data-ped-cancelar]');
       if (cancelar) { var g = grupos[Number(cancelar.dataset.pedCancelar)]; if (g) { cancelados.add(g.id); desenhar(); } return; }
       var cancelarResumo = ev.target.closest('[data-ped-resumo-cancelar]');
       if (cancelarResumo) { resumosCancelados.add(Number(cancelarResumo.dataset.pedResumoCancelar)); desenhar(); return; }
       if (ev.target.closest('#cusPedCancelarTodos')) {
         if (!confirm('Cancelar todos os pré-lançamentos desta prévia? Nenhum lançamento salvo será alterado.')) return;
         grupos.forEach(function (g) { cancelados.add(g.id); });
         divergencias.forEach(function (d, i) { resumosCancelados.add(i); });
         desenhar(); return;
       }
       var btn = ev.target.closest('[data-ped-confirmar]'); if (btn) confirmar(Number(btn.dataset.pedConfirmar));
       var resumo = ev.target.closest('[data-ped-resumo-confirmar]'); if (resumo) confirmarResumo(Number(resumo.dataset.pedResumoConfirmar));
     });
     box.addEventListener('change', function (ev) { if (salvando) return; if (ev.target.matches('[data-ped-data-devolucao]')) { var grupo = grupos[Number(ev.target.dataset.pedDataDevolucao)]; if (grupo) { datasDevolucao[grupo.id] = ev.target.value; delete competencias[grupo.id]; } } else if (ev.target.matches('[data-ped-competencia]')) { var g = grupos[Number(ev.target.dataset.pedCompetencia)]; if (g) competencias[g.id] = ev.target.value; } else if (ev.target.matches('[data-ped-resumo-data]')) { var i = Number(ev.target.dataset.pedResumoData); datasResumo[i] = ev.target.value; if (!competenciasResumo[i]) competenciasResumo[i] = ev.target.value.slice(0,7); } else if (ev.target.matches('[data-ped-resumo-mes]')) competenciasResumo[Number(ev.target.dataset.pedResumoMes)] = ev.target.value; else return; desenhar(); });
    window.addEventListener('fmModulosCarregados', function () { if (grupos.length) desenhar(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})();