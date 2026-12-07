/* Auxílio-combustível por competência, separado das diárias e de Custos. */
(function (root) {
  'use strict';
  const situacoes = ['Pendente', 'Enviadas RH', 'Pago'];
  const cancelado = 'Cancelado';
  const moeda = new Intl.NumberFormat('pt-BR', {style:'currency', currency:'BRL'});
  const nomeBR = new Intl.Collator('pt-BR');
  const mesValido = v => /^\d{4}-(0[1-9]|1[0-2])$/.test(v || '') && v.slice(0, 4) !== '0000';
  const ativa = r => situacoes.includes(r.status);
  const lancamentos = (lista, mes) => lista.filter(r => r.tipo === 'lancamento' && r.competencia === mes);
  const tarifa = (lista, mes) => lista.find(r => r.tipo === 'tarifa' && r.competencia === mes);
  const chaveMotorista = m => String(m._rid || m._fid || m.id || root.fmChaveNegocio('motoristas', m));
  function centavos(v) {
    const texto = String(v || '').trim().replace(/^R\$\s*/, '');
    const normal = texto.includes(',') && /^(?:\d+|\d{1,3}(?:\.\d{3})+),\d{1,2}$/.test(texto) ? texto.replace(/\./g, '').replace(',', '.') : texto;
    if (!/^\d+(?:\.\d{1,2})?$/.test(normal)) return NaN;
    const [reais, decimal = ''] = normal.split('.');
    const n = Number(reais) * 100 + Number((decimal + '00').slice(0, 2));
    return Number.isSafeInteger(n) ? n : NaN;
  }
  function diasDoMes(mes) {
    if (!mesValido(mes)) return [];
    const fim = new Date(mes + '-01T12:00:00Z');
    fim.setUTCMonth(fim.getUTCMonth() + 1, 0);
    return Array.from({length:fim.getUTCDate()}, (_, i) => mes + '-' + String(i + 1).padStart(2, '0'));
  }
  function totais(lista, mes) {
    const rate = tarifa(lista, mes)?.valorCentavos || 0;
    const t = {'Pendente':0, 'Enviadas RH':0, 'Pago':0, dias:0, total:0, aPagar:0};
    for (const r of lancamentos(lista, mes).filter(ativa)) {
      const valor = r.dias.length * rate;
      t.dias += r.dias.length;
      t[r.status] += valor;
      t.total += valor;
      if (r.status !== 'Pago') t.aPagar += valor;
    }
    return t;
  }
  // A mesma regra é reavaliada contra o documento servidor em cada tentativa da transação.
  function aplicar(lista, op) {
    const falha = mensagem => ({mensagem});
    const atualizar = (r, i) => ({dados:i < 0 ? lista.concat(r) : lista.map((x, j) => i === j ? r : x)});
    if (!mesValido(op.mes)) return falha('Selecione uma competência válida.');
    const regs = lancamentos(lista, op.mes), rate = tarifa(lista, op.mes);
    if (op.acao === 'tarifa') {
      if (!Number.isSafeInteger(op.valor) || op.valor <= 0 || op.valor > 99999999) return falha('Informe um valor diário entre R$ 0,01 e R$ 999.999,99.');
      if ((rate?.valorCentavos || 0) !== op.baseValor) return falha('O valor do mês foi atualizado. Confira o valor atual antes de salvar novamente.');
      if (rate?.valorCentavos === op.valor) return {dados:lista};
      if (regs.some(r => r.status === 'Pago' || r.status === 'Enviadas RH')) return falha('O valor diário só pode ser alterado quando não há lançamentos pagos ou enviados ao RH neste mês.');
      return atualizar({_rid:'mobilidade-tarifa-' + op.mes, tipo:'tarifa', competencia:op.mes, valorCentavos:op.valor, _alteradoEm:op.agora}, lista.indexOf(rate));
    }
    const r = op.id ? regs.find(x => x._rid === op.id) : null;
    if (op.id && (!r || !ativa(r) || r._alteradoEm !== op.versao)) return falha('O lançamento mudou. Confira a lista antes de tentar novamente.');
    if (op.acao === 'cancelar') {
      if (!r || r.status === 'Pago') return falha('Lançamentos pagos não podem ser cancelados.');
      return atualizar({...r, status:cancelado, canceladoEm:op.agora, valorCanceladoCentavos:r.dias.length * (rate?.valorCentavos || 0), _alteradoEm:op.agora}, lista.indexOf(r));
    }
    if (op.acao === 'status') {
      if (!r || !situacoes.includes(op.status)) return falha('Selecione um status válido.');
      return atualizar({...r, status:op.status, _alteradoEm:op.agora}, lista.indexOf(r));
    }
    if (op.acao !== 'salvar') return falha('Ação inválida.');
    if (!rate) return falha('Salve o valor diário desta competência primeiro.');
    if (!op.motoristaId || !op.motorista) return falha('Selecione um motorista cadastrado.');
    if (r && r.status === 'Pago') return falha('Lançamentos pagos não podem ser editados.');
    const dias = [...new Set(op.dias)].sort();
    if (!dias.length || dias.some(d => !diasDoMes(op.mes).includes(d))) return falha('Marque ao menos um dia válido desta competência.');
    if (regs.some(x => x !== r && ativa(x) && x.motoristaId === op.motoristaId)) return falha('Já existe um lançamento deste motorista no mês. Use Editar para acrescentar ou corrigir os dias.');
    return atualizar({...r, _rid:r ? r._rid : op.novoId, tipo:'lancamento', competencia:op.mes, motoristaId:op.motoristaId, motorista:op.motorista, dias, status:r ? r.status : 'Pendente', _alteradoEm:op.agora}, lista.indexOf(r));
  }
  const api = {centavos, diasDoMes, totais, aplicar};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document === 'undefined') return;
  root.FMMobilidade = api;
  const el = id => document.getElementById(id);
  const painel = () => el('diMobilidadeConteudo');
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
  const dinheiro = c => moeda.format(c / 100);
  const dataBR = d => d.split('-').reverse().join('/');
  const habilitado = () => typeof usuarioLogado !== 'undefined' && !!usuarioLogado && (usuarioLogado.tipo === 'admin' || usuarioLogado.permissoes?.diarias === true);
  const lista = () => typeof db !== 'undefined' && Array.isArray(db.mobilidade) ? db.mobilidade : [];
  const pronto = () => root.fmModuloCarregado?.('mobilidade') && root.fmModuloCarregado?.('motoristas');
  const anoMesLocal = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
  const cadastro = () => (db.motoristas || []).filter(m => String(m.motNome || '').trim()).slice().sort((a, b) => nomeBR.compare(a.motNome, b.motNome));
  const statusCor = {'Pendente':'critico','Enviadas RH':'info','Pago':'ok','Cancelado':'neutro'};
  let mes = '', edicao = null, baseValor = 0, ocupado = false, erroLeitura = false, versaoSessao = 0;
  const aviso = texto => { el('mb_aviso').textContent = texto; };
  const desativado = v => v ? ' disabled' : '';

  function montar() {
    if (el('mb_mes')) return;
    painel().innerHTML = `
      <p class="text-muted">Registre os dias trabalhados para calcular o auxílio-combustível. Esta aba não realiza pagamentos nem lança custos automaticamente.</p>
      <div id="mb_aviso" class="small mb-3" role="status" aria-live="polite"></div>
      <div class="glass-container">
        <h4>Competência e valor diário</h4>
        <div class="row g-3 align-items-end">
          <div class="col-12 col-sm-5 col-lg-3"><label class="form-label" for="mb_mes">Competência</label><input type="month" class="form-control" id="mb_mes" required></div>
          <div class="col"><form id="mb_tarifa_form"><div class="row g-2 align-items-end">
            <div class="col-12 col-sm-6 col-lg-5"><label class="form-label" for="mb_valor">Valor por dia (R$)</label><input id="mb_valor" class="form-control" inputmode="decimal" placeholder="Ex.: 25,00" maxlength="16" required aria-describedby="mb_valor_ajuda"></div>
            <div class="col-auto"><button id="mb_tarifa_salvar" class="btn btn-primary" type="submit">Salvar valor diário</button></div>
          </div></form></div>
        </div>
        <div id="mb_valor_ajuda" class="small text-muted mt-2"></div>
      </div>
      <form id="mb_form" class="glass-container" aria-labelledby="mb_titulo">
        <h4 id="mb_titulo">Novo lançamento</h4>
        <fieldset id="mb_campos">
          <div class="row g-3">
            <div class="col-12 col-lg-5"><label class="form-label" for="mb_motorista">Motorista</label><select id="mb_motorista" class="form-select" required></select></div>
            <fieldset class="col-12"><legend class="form-label fs-6">Dias trabalhados</legend><div id="mb_dias" class="d-grid gap-2" style="grid-template-columns:repeat(7,minmax(0,1fr));max-width:36rem"></div></fieldset>
          </div>
          <div id="mb_previa" class="small fw-semibold mt-3" aria-live="polite"></div>
          <div class="d-flex flex-wrap justify-content-end gap-2 mt-3"><button type="button" id="mb_descartar" class="btn btn-outline-secondary" hidden>Cancelar edição</button><button type="submit" class="btn btn-success">Salvar lançamento</button></div>
        </fieldset>
      </form>
      <div id="mb_totais" class="row g-3 mb-3"></div>
      <div class="glass-container"><h4>Lançamentos da competência</h4><div class="table-responsive"><table class="table align-middle" data-sem-relatorio>
        <thead><tr><th>Motorista</th><th>Dias trabalhados</th><th>Valor</th><th>Status</th><th>Ações</th></tr></thead><tbody id="mb_lista"></tbody>
      </table></div></div>`;
    el('mb_mes').addEventListener('change', trocarMes);
    el('mb_dias').addEventListener('change', renderPrevia);
    el('mb_tarifa_form').addEventListener('submit', prepararTarifa);
    el('mb_form').addEventListener('submit', salvarLancamento);
    el('mb_descartar').addEventListener('click', () => { limparEdicao(); aviso('Edição descartada.'); });
    el('mb_lista').addEventListener('change', alterarStatus);
    el('mb_lista').addEventListener('click', executarAcao);
  }

  function montarDias() {
    const dias = diasDoMes(mes);
    const rotulos = ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
    const inicio = dias.length ? new Date(dias[0] + 'T12:00:00Z').getUTCDay() : 0;
    el('mb_dias').innerHTML = rotulos.map(x => `<span class="text-center small text-muted" aria-hidden="true">${x}</span>`).join('') +
      '<span aria-hidden="true"></span>'.repeat(inicio) + dias.map(d => `<div class="text-center"><input class="btn-check" type="checkbox" id="mb_dia_${d}" value="${d}" autocomplete="off" aria-label="Dia trabalhado: ${dataBR(d)}"><label class="btn btn-sm btn-outline-primary w-100 px-0" for="mb_dia_${d}">${d.slice(-2)}</label></div>`).join('');
  }
  const diasMarcados = () => Array.from(el('mb_dias').querySelectorAll('input:checked'), c => c.value);
  function renderPrevia() {
    const n = diasMarcados().length;
    el('mb_previa').textContent = `${n} ${n === 1 ? 'dia marcado' : 'dias marcados'} · ${dinheiro(n * baseValor)}`;
  }
  function limparEdicao() {
    edicao = null;
    el('mb_motorista').value = '';
    el('mb_dias').querySelectorAll('input:checked').forEach(c => { c.checked = false; });
    render();
  }
  function trocarMes() {
    const novo = el('mb_mes').value;
    if (!mesValido(novo)) { el('mb_mes').value = mes; return; }
    if (novo === mes) return;
    mes = novo;
    baseValor = -1;
    montarDias();
    limparEdicao();
    aviso('');
  }
  function render() {
    if (!el('mb_mes') || painel().hidden || !habilitado()) return;
    const rate = tarifa(lista(), mes)?.valorCentavos || 0;
    if (rate !== baseValor) {
      baseValor = rate;
      el('mb_valor').value = rate ? (rate / 100).toFixed(2).replace('.', ',') : '';
    }
    const registros = lancamentos(lista(), mes).slice().sort((a, b) => Number(!ativa(a)) - Number(!ativa(b)) || nomeBR.compare(a.motorista, b.motorista));
    const travado = registros.some(r => r.status === 'Pago' || r.status === 'Enviadas RH');
    const podeGravar = pronto() && !ocupado;
    el('mb_mes').disabled = ocupado;
    el('mb_campos').disabled = !podeGravar || !rate;
    el('mb_valor').disabled = el('mb_tarifa_salvar').disabled = !podeGravar || travado;
    el('mb_valor_ajuda').textContent = erroLeitura ? 'Não foi possível carregar a Mobilidade no banco. Confira o acesso ou recarregue a página.' : !pronto() ? 'Aguardando carregamento do banco e do cadastro de motoristas…' : travado ? 'O valor do mês fica bloqueado quando há lançamentos enviados ao RH ou pagos.' : 'O mesmo valor se aplica a todos os motoristas deste mês.';
    el('mb_titulo').textContent = edicao ? 'Editar lançamento' : 'Novo lançamento';
    el('mb_descartar').hidden = !edicao;
    const sel = el('mb_motorista'), escolhido = sel.value || edicao?.motoristaId || '';
    const motoristas = new Map(cadastro().map(m => [chaveMotorista(m), m.motNome]));
    const historico = edicao && !motoristas.has(edicao.motoristaId);
    sel.innerHTML = '<option value="">Selecione um motorista cadastrado</option>' +
      [...motoristas].map(([id, nome]) => `<option value="${esc(id)}">${esc(nome)}</option>`).join('') +
      (historico ? `<option value="${esc(edicao.motoristaId)}">${esc(edicao.motorista)} (não está no cadastro)</option>` : '');
    sel.value = escolhido;
    renderPrevia();
    const t = totais(lista(), mes);
    el('mb_totais').innerHTML = [['Dias trabalhados',t.dias], ['Pendente',dinheiro(t.Pendente)], ['Enviadas RH',dinheiro(t['Enviadas RH'])], ['Pago',dinheiro(t.Pago)], ['Total a pagar',dinheiro(t.aPagar)], ['Total do mês',dinheiro(t.total)]].map(([nome, valor]) => `<div class="col-6 col-lg-4 col-xl-2"><div class="stat-card h-100"><h6>${nome}</h6><h4>${esc(valor)}</h4></div></div>`).join('');
    el('mb_lista').innerHTML = registros.map(r => {
      const id = esc(r._rid), desligado = desativado(!podeGravar), ativo = ativa(r);
      const valor = ativo ? r.dias.length * rate : r.valorCanceladoCentavos;
      const data = r.dias.map(dataBR).join(', ');
      const status = ativo ? `<select class="form-select form-select-sm fm-status-rapido fm-status-plantao fm-status-cor-${statusCor[r.status]}" data-mb-status="${id}" aria-label="Status de ${esc(r.motorista)}"${desligado}>${situacoes.map(s => `<option value="${esc(s)}"${s === r.status ? ' selected' : ''}>${s}</option>`).join('')}</select>` : '<span class="badge text-bg-secondary">Cancelado</span>';
      const acoes = ativo && r.status !== 'Pago' ? `<div class="d-flex flex-wrap gap-2"><button type="button" class="btn btn-sm btn-outline-primary" data-mb-acao="editar" data-id="${id}"${desligado}>Editar</button><button type="button" class="btn btn-sm btn-outline-danger" data-mb-acao="cancelar" data-id="${id}"${desligado}>Cancelar lançamento</button></div>` : '—';
      return `<tr><td>${esc(r.motorista)}</td><td><strong>${r.dias.length} ${r.dias.length === 1 ? 'dia' : 'dias'}</strong><div class="small text-muted">${esc(data)}</div></td><td class="text-nowrap">${dinheiro(valor)}</td><td>${status}</td><td>${acoes}</td></tr>`;
    }).join('') || `<tr><td colspan="5">${pronto() ? 'Nenhum lançamento nesta competência.' : 'Dados ainda não confirmados pelo banco.'}</td></tr>`;
  }
  function registro(id) { return lancamentos(lista(), mes).find(r => r._rid === id); }
  async function gravar(op, sucesso, depois) {
    if (!habilitado() || !pronto() || ocupado) { render(); return; }
    const atual = versaoSessao;
    const operacao = {...op, mes, agora:new Date().toISOString()};
    ocupado = true; render(); aviso('Salvando no banco…');
    try {
      const ref = dbCloud.collection('frota').doc('mobilidade');
      const resultado = await dbCloud.runTransaction(async tx => {
        const snap = await tx.get(ref);
        if (atual !== versaoSessao || !habilitado()) return {mensagem:'Entre no sistema para salvar a alteração.'};
        const dados = snap.data()?.dados;
        if (snap.exists && !Array.isArray(dados)) return {mensagem:'Não foi possível ler os lançamentos no banco. Nenhum dado foi alterado.'};
        const anterior = dados || [];
        const r = aplicar(anterior, operacao);
        if (r.dados && r.dados !== anterior) tx.set(ref, {dados:r.dados, atualizadoEm:operacao.agora}, {merge:true});
        return r;
      });
      if (atual !== versaoSessao) return;
      if (resultado.mensagem) { aviso(resultado.mensagem); return; }
      depois?.();
      aviso(sucesso);
    } catch (err) {
      if (atual !== versaoSessao) return;
      console.error('Mobilidade:', err);
      aviso(err.code === 'permission-denied' ? 'O banco não autorizou esta alteração. Confira seu acesso com o administrador.' : 'Não foi possível confirmar a alteração no banco. Confira sua conexão e tente novamente.');
    } finally {
      if (atual === versaoSessao) { ocupado = false; render(); }
    }
  }
  function prepararTarifa(e) {
    e.preventDefault();
    const valor = centavos(el('mb_valor').value);
    gravar({acao:'tarifa', valor, baseValor}, 'Valor diário salvo nesta competência.');
  }
  function salvarLancamento(e) {
    e.preventDefault();
    if (!habilitado() || !pronto() || ocupado) return;
    const selecionado = el('mb_motorista').value;
    const motorista = cadastro().find(m => chaveMotorista(m) === selecionado);
    if (!motorista && (!edicao || edicao.motoristaId !== selecionado)) { aviso('Selecione um motorista cadastrado.'); return; }
    if (!diasMarcados().length) { aviso('Marque ao menos um dia trabalhado.'); return; }
    gravar({acao:'salvar', id:edicao?._rid, versao:edicao?._alteradoEm, novoId:edicao ? '' : fmNovoRegistroId(), motoristaId:selecionado, motorista:motorista?.motNome || edicao?.motorista, dias:diasMarcados()}, 'Lançamento salvo.', limparEdicao);
  }
  function alterarStatus(e) {
    const s = e.target, r = registro(s.dataset.mbStatus);
    if (!r || !ativa(r) || r.status === s.value) return;
    gravar({acao:'status', id:r._rid, versao:r._alteradoEm, status:s.value}, 'Status atualizado.');
  }
  function executarAcao(e) {
    const b = e.target.closest('[data-mb-acao]');
    if (!b || ocupado || !pronto() || !habilitado()) return;
    const r = registro(b.dataset.id);
    if (!r || !ativa(r) || r.status === 'Pago') return;
    if (b.dataset.mbAcao === 'editar') {
      edicao = r;
      el('mb_motorista').value = '';
      el('mb_dias').querySelectorAll('input').forEach(c => { c.checked = r.dias.includes(c.value); });
      render(); aviso('');
      el('mb_motorista').focus();
    } else if (root.confirm('Cancelar o lançamento de ' + r.motorista + '? Ele ficará no histórico e sairá dos totais.')) {
      gravar({acao:'cancelar', id:r._rid, versao:r._alteradoEm}, 'Lançamento cancelado e mantido no histórico.', () => { if (edicao?._rid === r._rid) limparEdicao(); });
    }
  }
  api.abrir = function () {
    if (!habilitado() || !painel()) return;
    montar();
    if (!mes) { mes = anoMesLocal(); el('mb_mes').value = mes; montarDias(); }
    render();
  };
  api.render = render;
  api.erroLeitura = function (erro) { erroLeitura = erro; render(); };
  api.limparSessao = function () {
    versaoSessao++; mes = ''; edicao = null; baseValor = -1; ocupado = erroLeitura = false;
    if (painel()) painel().replaceChildren();
  };
})(typeof window !== 'undefined' ? window : globalThis);
