(function (root) {
    'use strict';
    const diaMs = 86400000;
    const hojeLocal = () => {
        const d = new Date();
        return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
    };
    const dia = (s) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return NaN;
        const ms = Date.parse(s + 'T00:00:00Z');
        return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === s ? ms / diaMs : NaN;
    };
    function centavos(s) {
        const v = String(s ?? '').trim().replace(/^R\$\s*/, '');
        if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(v)) return NaN;
        const [inteiro, decimal = ''] = v.replace(/\./g, '').split(',');
        const n = Number(inteiro) * 100 + Number(decimal.padEnd(2, '0'));
        return Number.isSafeInteger(n) ? n : NaN;
    }
    function calcular(r, hoje = hojeLocal()) {
        const inicio = dia(r.inicio), fim = Math.min(dia(hoje), r.fim ? dia(r.fim) : Infinity);
        const dias = Number.isFinite(fim - inicio) ? Math.max(0, fim - inicio + 1) : 0;
        const total = dias * r.valor;
        const adiantado = r.pagamentos.reduce((s, p) => s + (p.tipo === 'adiantamento' ? p.valor : 0), 0);
        const final = r.pagamentos.reduce((s, p) => s + (p.tipo === 'final' ? p.valor : 0), 0);
        const saldo = total - adiantado - final;
        const encerrado = !!r.fim && r.fim <= hoje;
        const status = r.inicio > hoje ? 'Programado' : !encerrado ? 'Em andamento' : saldo > 0 ? 'A pagar' : saldo < 0 ? 'Pago a maior' : 'Pago';
        return {dias, total, adiantado, final, saldo, encerrado, status};
    }
    function alterar(dados, op, hoje = hojeLocal()) {
        const registros = (dados.registros || []).slice();
        const i = registros.findIndex(r => r.id === op.id);
        const atual = registros[i];
        if (op.tipo === 'padrao') {
            if (!Number.isSafeInteger(op.valor) || op.valor < 0) throw new Error('Informe um valor padrão válido.');
            return {...dados, padrao: op.valor};
        }
        if (op.tipo === 'salvar') {
            if (op.edicao && (!atual || atual.rev !== op.rev)) throw new Error('O lançamento mudou no banco. Reabra-o antes de editar.');
            if (!op.edicao && atual) throw new Error('Este lançamento já foi gravado.');
            const r = {...op.registro, id:op.id, rev:(atual?.rev || 0) + 1, pagamentos:atual?.pagamentos || []};
            if (!r.nome || !r.placa || !Number.isFinite(dia(r.inicio)) || (r.fim && (!Number.isFinite(dia(r.fim)) || r.fim < r.inicio))) throw new Error('Confira o motorista, o veículo e o período.');
            if (!Number.isSafeInteger(r.valor) || r.valor <= 0) throw new Error('Informe um valor diário maior que zero.');
            if (r.pagamentos.some(p => p.tipo === 'final') && (r.inicio !== atual.inicio || r.fim !== atual.fim || r.valor !== atual.valor)) throw new Error('Remova o pagamento final antes de alterar o período ou o valor diário.');
            if (i < 0) registros.push(r); else registros[i] = r;
        } else {
            if (!atual || atual.rev !== op.rev) throw new Error('O lançamento mudou no banco. Abra-o novamente.');
            if (op.tipo === 'excluir') registros.splice(i, 1);
            else {
                let pagamentos = atual.pagamentos.slice();
                if (op.tipo === 'removerPagamento') pagamentos = pagamentos.filter(p => p.id !== op.pagamentoId);
                else if (op.tipo === 'pagamento') {
                    const resumo = calcular(atual, hoje);
                    const p = {...op.pagamento};
                    if (!Number.isFinite(dia(p.data)) || p.data > hoje) throw new Error('Informe uma data de pagamento válida, até hoje.');
                    if (p.tipo === 'final') {
                        if (!resumo.encerrado || p.data < atual.fim || resumo.saldo <= 0 || p.valor !== resumo.saldo) throw new Error('O pagamento final exige um período encerrado e deve quitar o saldo atualizado.');
                    } else if (p.tipo !== 'adiantamento' || !Number.isSafeInteger(p.valor) || p.valor <= 0) throw new Error('Informe um adiantamento maior que zero.');
                    pagamentos.push(p);
                } else throw new Error('Operação inválida.');
                registros[i] = {...atual, pagamentos, rev:atual.rev + 1};
            }
        }
        return {...dados, registros};
    }
    function custosEncerrados(registros, hoje = hojeLocal()) {
        const custos = [];
        for (const r of registros) {
            const inicio = dia(r.inicio), fim = dia(r.fim);
            if (!r.id || !r.placa || !Number.isFinite(inicio) || !Number.isFinite(fim) || fim < inicio || r.fim > hoje) continue;
            const total = (fim - inicio + 1) * r.valor;
            if (!Number.isSafeInteger(total) || total <= 0) continue;
            custos.push({
                id:'diaria-terceiro:' + r.id, origemChave:'diaria-terceiro:' + r.id,
                automatico:true, origem:'diarias_terceiros', categoria:'Diárias / Adicionais', tipo:'variavel',
                veiculo:r.placa, motorista:r.nome, data:r.fim, competencia:r.fim.slice(0, 7),
                descricao:'Diárias de motorista terceiro — ' + r.nome, valor:total / 100, status:'Realizado', rateio:'nao'
            });
        }
        return custos;
    }
    function linhasHistorico(pagamentos) {
        return pagamentos.slice().sort((a,b) => a.data.localeCompare(b.data)).map(p => ({
            data:p.data, tipo:p.tipo === 'final' ? 'Pagamento final' : 'Adiantamento', valor:p.valor
        }));
    }
    if (typeof module === 'object' && module.exports) module.exports = {dia, centavos, calcular, alterar, custosEncerrados, linhasHistorico};
    if (!root.document) return;
    const el = id => document.getElementById(id);
    const campo = nome => el('dt_' + nome);
    const valor = nome => campo(nome).value.trim();
    const painel = () => el('diTerceirosConteudo');
    const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const moeda = new Intl.NumberFormat('pt-BR', {style:'currency', currency:'BRL'});
    const numero = new Intl.NumberFormat('pt-BR', {minimumFractionDigits:2, maximumFractionDigits:2});
    const brl = c => moeda.format(c / 100);
    const dataBR = d => d ? d.split('-').reverse().join('/') : 'Em aberto';
    const idNovo = () => fmNovoRegistroId();
    const temAcesso = modulo => !!auth.currentUser && typeof usuarioLogado !== 'undefined' && !!usuarioLogado && (usuarioLogado.tipo === 'admin' || usuarioLogado.permissoes?.[modulo] === true);
    const permitido = () => temAcesso('diarias');
    const podeLerCustos = () => temAcesso('custos');
    const podeLer = () => permitido() || podeLerCustos();
    const placas = () => (db.veiculos || []).map(v => String(v.vplaca || '').trim()).filter(Boolean);
    const normal = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const placaChave = s => normal(s).replace(/[^a-z0-9]/g, '');
    const chaveMotorista = m => m._rid ? 'id:' + m._rid : 'cad:' + JSON.stringify([m.motNome, m.motCpf || '']);
    const motoristas = () => (db.motoristas || []).filter(m => String(m.motNome || '').trim());
    const estados = ['Programado','Em andamento','A pagar','Pago','Pago a maior'];
    function aviso(texto, erro = false, destino = 'aviso') {
        for (const id of ['aviso', 'avisoPagamento', 'avisoLista']) {
            const alvo = campo(id);
            alvo.textContent = id === destino ? texto : '';
            alvo.classList.toggle('text-danger', erro && !!alvo.textContent);
        }
    }
    let dados = {registros:[], padrao:0}, pronto = false, ocupado = false, erroLeitura = '', edicao = null, pagamento = null, historico = null, cancelarEscuta = null, sessao = 0;
    const ref = () => dbCloud.collection('frota').doc('diariasTerceiros');
    function ler(snap) {
        if (!snap.exists) return {registros:[], padrao:0};
        const d = snap.data()?.dados;
        if (!d || !Array.isArray(d.registros) || !Number.isSafeInteger(d.padrao)) throw new Error('Formato inesperado.');
        return d;
    }
    const podeGravar = () => permitido() && pronto && !ocupado && !erroLeitura && !!auth.currentUser;
    function atualizarGestao() {
        if (!podeLerCustos()) return;
        root.renderCustosFrota?.(true);
        root.renderResultadoFrota?.();
    }
    function escutar() {
        if (cancelarEscuta || !podeLer() || auth.currentUser.uid !== uid) return;
        const atual = sessao;
        cancelarEscuta = ref().onSnapshot({includeMetadataChanges:true}, snap => {
            if (atual !== sessao || !podeLer() || auth.currentUser.uid !== uid || snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
            try { dados = ler(snap); pronto = true; erroLeitura = ''; }
            catch (_) { pronto = false; erroLeitura = 'O banco retornou um formato inesperado. Nenhum dado foi alterado.'; }
            render();
            atualizarGestao();
        }, () => {
            if (atual !== sessao || !podeLer() || auth.currentUser.uid !== uid) return;
            pronto = false;
            erroLeitura = 'Não foi possível ler as diárias no banco. Confira sua conexão ou o acesso ao módulo.';
            cancelarEscuta = null;
            render();
        });
    }
    async function gravar(op, mensagem, depois, destino = op.tipo === 'pagamento' || op.tipo === 'removerPagamento' ? 'avisoPagamento' : 'aviso') {
        if (!podeGravar()) return;
        const atual = sessao, antes = dados;
        const notificar = (texto, erro = false) => aviso(texto, erro, destino);
        ocupado = true;
        notificar('Salvando no banco…');
        render();
        try {
            const destino = ref();
            const novo = await dbCloud.runTransaction(async tx => {
                const snap = await tx.get(destino);
                if (atual !== sessao || !permitido() || !auth.currentUser) throw new Error('Sessão encerrada.');
                let resultado;
                try { resultado = alterar(ler(snap), op); }
                catch (err) { err.validacaoDiarias = true; throw err; }
                tx.set(destino, {dados:resultado, atualizadoEm:new Date().toISOString()}, {merge:true});
                return resultado;
            });
            if (atual !== sessao || !permitido()) return;
            if (dados === antes) dados = novo;
            depois?.();
            const foraFiltro = op.tipo === 'salvar' && !op.edicao && render(op.id) === false;
            notificar(foraFiltro ? 'Lançamento salvo, mas não aparece nos filtros atuais.' : mensagem);
        } catch (err) {
            if (atual === sessao && permitido()) notificar(err.validacaoDiarias ? err.message : err.code === 'permission-denied' ? 'O banco não autorizou a alteração.' : 'Não foi possível confirmar a alteração no banco. Confira sua conexão.', true);
        } finally {
            if (atual === sessao) { ocupado = false; render(); }
        }
    }
    function input(id, rotulo, atributos = '', col = 'col-md-3') {
        return `<div class="${col}"><label class="form-label" for="dt_${id}">${rotulo}</label><input id="dt_${id}" class="form-control" ${atributos}></div>`;
    }
    function select(id, rotulo, opcoes) {
        return `<div class="col-md-3"><label class="form-label" for="dt_${id}">${rotulo}</label><select id="dt_${id}" class="form-select">${opcoes}</select></div>`;
    }
    function botao(texto, acao, classe = 'outline-secondary', atributos = '') {
        return `<button type="button" class="btn btn-${classe}" data-dt-acao="${acao}" ${atributos}>${texto}</button>`;
    }
    function montar() {
        painel().innerHTML = `
            <div class="glass-container">
                <h4>Diárias Mot. Terceiro</h4>
                <p class="text-muted">A contagem inclui o primeiro e o último dia. Sem data final, o valor acumula até hoje. Quando a viagem se encerra, o total entra no custo do veículo no mês do encerramento, mesmo que ainda haja saldo a pagar.</p>
                <div id="dt_conexao" class="text-muted small mb-2" role="status"></div>
                <details class="mb-3"><summary>Configurar valor diário padrão</summary>
                    <form id="dt_formPadrao" class="row g-2 align-items-end mt-1">
                        ${input('padrao', 'Valor padrão (R$)', 'inputmode="decimal" maxlength="18" placeholder="0,00"')}
                        <div class="col-auto"><button type="submit" class="btn btn-outline-primary" data-dt-gravar>Salvar padrão</button></div>
                        <small class="text-muted">Só preenche novos lançamentos. Deixe em branco para remover o padrão.</small>
                    </form>
                </details>
                <h5 id="dt_titulo">Novo lançamento</h5>
                <form id="dt_form" class="row g-3" autocomplete="off">
                    ${select('origem', 'Motorista do cadastro', '')}
                    ${input('nome', 'Nome do motorista', 'required maxlength="160"')}
                    ${input('cpf', 'CPF (opcional)', 'inputmode="numeric" maxlength="14"')}
                    ${input('tel', 'Telefone (opcional)', 'type="tel" maxlength="15"')}
                    ${input('placa', 'Veículo (placa)', 'list="dt_placas" required maxlength="20" placeholder="Busque pela placa"')}
                    ${input('inicio', 'Data inicial', 'type="date" required')}
                    ${input('fim', 'Data final (opcional)', 'type="date"')}
                    ${input('diaria', 'Valor por dia (R$)', 'inputmode="decimal" required maxlength="18" placeholder="0,00"')}
                    ${input('obs', 'Observações (opcional)', 'maxlength="400"', 'col-12')}
                    <datalist id="dt_placas"></datalist>
                    <div id="dt_previa" class="col-12 text-muted small" aria-live="polite"></div>
                    <div class="col-12 d-flex justify-content-end gap-2 flex-wrap">${botao('Cancelar','cancelar')}<button type="submit" class="btn btn-primary" data-dt-gravar>Salvar lançamento</button></div>
                </form>
                <div id="dt_aviso" class="mt-2" role="status" aria-live="polite"></div>
            </div>
            <div class="glass-container" id="dt_painelPagamento" hidden aria-labelledby="dt_tituloPagamento">
                <h5 id="dt_tituloPagamento" tabindex="-1">Pagamentos</h5>
                <p id="dt_resumoPagamento"></p>
                <ul id="dt_historico" class="list-group mb-3"></ul>
                <form id="dt_formPagamento" class="row g-2 align-items-end">
                    ${select('tipo', 'Tipo de pagamento', '<option value="adiantamento">Adiantamento</option><option value="final">Pagamento final</option>')}
                    ${input('dataPg', 'Data do pagamento', 'type="date" required')}
                    ${input('valorPg', 'Valor (R$)', 'inputmode="decimal" required maxlength="18"')}
                    <div class="col-auto"><button type="submit" class="btn btn-primary" data-dt-gravar>Registrar pagamento</button></div>
                </form>
                <p id="dt_avisoPagamento" role="status" class="mt-2 mb-0"></p>
                <small class="text-muted">O pagamento final fica disponível após o término do período e registra o saldo integral.</small>
                <div class="mt-2">${botao('Fechar pagamentos','fecharPagamento')}</div>
            </div>
            <dialog id="dt_painelHistorico" class="glass-container" aria-label="Histórico de pagamentos" style="margin:auto; width:min(32rem, calc(100% - 2rem)); max-height:80vh; overflow:auto">
                <button type="button" class="btn-close d-block ms-auto mb-2" data-dt-acao="fecharHistorico" aria-label="Fechar histórico" autofocus></button>
                <ul id="dt_historicoConsulta" class="list-group"></ul>
            </dialog>
            <div class="glass-container">
                <h5>Lançamentos</h5>
                <div class="row g-2 mb-3">
                    ${input('busca', 'Buscar motorista ou placa', 'type="search" placeholder="Nome ou placa"', 'col-md-4')}
                    ${select('status', 'Situação', '<option value="">Todas</option>' + estados.map(s => `<option>${s}</option>`).join(''))}
                    <div class="col-md-5 d-flex gap-2 align-items-end flex-wrap">${botao('Exportar Excel','excel','outline-success')}${botao('Exportar PDF','pdf','outline-dark')}</div>
                </div>
                <p id="dt_totais" class="fw-semibold" aria-live="polite"></p>
                <div id="dt_avisoLista" role="status"></div>
                <div class="table-responsive" role="region" aria-label="Diárias de motoristas terceiros" tabindex="0">
                    <table class="table table-hover align-middle"><thead><tr>${['Motorista','Veículo','Início','Fim','Dias','Valor/dia','Total','Adiantamentos','Pagamento final','Saldo','Situação','Ações'].map(s => `<th scope="col">${s}</th>`).join('')}</tr></thead><tbody id="dt_lista"></tbody></table>
                </div>
                <div id="dt_paginas"></div>
            </div>`;
        painel().oninput = onInput;
        painel().onchange = onChange;
        painel().onsubmit = onSubmit;
        painel().onclick = onClick;
        campo('painelHistorico').onclose = () => { historico = null; };
        limparForm();
    }
    function atualizarCadastros() {
        const origem = campo('origem'), selecionado = origem.value;
        const lista = motoristas().slice().sort((a,b) => a.motNome.localeCompare(b.motNome, 'pt-BR'));
        origem.innerHTML = '<option value="">Informar manualmente</option>' + lista.map(m => `<option value="${esc(chaveMotorista(m))}">${esc(m.motNome)}${m.motCpf ? ' (CPF final ' + esc(String(m.motCpf).replace(/\D/g,'').slice(-4)) + ')' : ''}</option>`).join('');
        const anterior = selecionado || (edicao?.motoristaId && !valor('nome') ? edicao.motoristaId : '');
        if (anterior && !lista.some(m => chaveMotorista(m) === anterior)) origem.add(new Option('Cadastro anterior (dados do lançamento)', anterior));
        origem.value = anterior;
        campo('placas').innerHTML = [...new Set(placas())].sort().map(p => `<option value="${esc(p)}"></option>`).join('');
    }
    function limparForm() {
        edicao = null;
        campo('form').reset();
        campo('origem').value = '';
        campo('nome').readOnly = false;
        campo('inicio').value = hojeLocal();
        campo('diaria').value = dados.padrao ? numero.format(dados.padrao / 100) : '';
        campo('titulo').textContent = 'Novo lançamento';
        previa();
    }
    function lerForm() {
        return {motoristaId:valor('origem'), nome:valor('nome'), cpf:valor('cpf'), tel:valor('tel'), placa:valor('placa'), inicio:valor('inicio'), fim:valor('fim'), valor:centavos(valor('diaria')), obs:valor('obs')};
    }
    function previa() {
        const r = lerForm(), hoje = hojeLocal();
        campo('fim').min = r.inicio;
        const valido = Number.isFinite(dia(r.inicio)) && (!r.fim || (Number.isFinite(dia(r.fim)) && r.fim >= r.inicio)) && Number.isSafeInteger(r.valor) && r.valor > 0;
        const res = valido ? calcular({...r, pagamentos:[]}, hoje) : null;
        campo('previa').textContent = res ? `${res.dias} dia(s) acumulado(s) · ${brl(res.total)} até ${dataBR(r.fim && r.fim < hoje ? r.fim : hoje)}` : 'Informe o período e o valor diário para calcular.';
    }
    function filtrados() {
        const busca = normal(valor('busca')), placa = placaChave(busca), status = valor('status'), hoje = hojeLocal();
        return dados.registros.map(r => ({r,s:calcular(r, hoje)})).filter(({r,s}) => (!busca || normal(r.nome).includes(busca) || (placa && placaChave(r.placa).includes(placa))) && (!status || s.status === status));
    }
    const colunas = ['Motorista','Veículo','Início','Fim','Dias','Valor/dia','Total','Adiantamentos','Pagamento final','Saldo','Situação'];
    function linha({r,s}, monetario = brl) {
        return [r.nome,r.placa,dataBR(r.inicio),dataBR(r.fim),s.dias,monetario(r.valor),monetario(s.total),monetario(s.adiantado),monetario(s.final),monetario(s.saldo),s.status];
    }
    function render(novoId) {
        if (!campo('form') || !permitido()) return;
        const antes = campo('conexao').dataset.pronto === '1';
        campo('conexao').dataset.pronto = pronto ? '1' : '0';
        campo('conexao').textContent = erroLeitura || (pronto ? '' : 'Aguardando confirmação do banco de dados…');
        if (pronto && !antes) {
            campo('padrao').value = dados.padrao ? numero.format(dados.padrao / 100) : '';
            if (!edicao && !valor('diaria') && dados.padrao) campo('diaria').value = numero.format(dados.padrao / 100);
            previa();
        }
        const lista = pronto ? filtrados() : [];
        const totals = lista.reduce((t, {s}) => [t[0]+s.total,t[1]+s.adiantado,t[2]+s.final,t[3]+Math.max(s.saldo,0),t[4]+Math.max(-s.saldo,0)], [0,0,0,0,0]);
        campo('totais').textContent = pronto ? `${lista.length} lançamento(s) · Total ${brl(totals[0])} · Adiantamentos ${brl(totals[1])} · Pagamentos finais ${brl(totals[2])} · A pagar ${brl(totals[3])} · Pago a maior ${brl(totals[4])}` : '';
        const pager = root.FMDiariasPaginacao;
        const barra = campo('paginas');
        const chave = JSON.stringify([valor('busca'), valor('status')]);
        const paginas = Math.max(1, Math.ceil(lista.length / (pager?.porPagina || 15)));
        const mostrarNovo = Boolean(novoId && lista.some(({r}) => r.id === novoId));
        const pagina = mostrarNovo ? paginas : barra?.chave === chave ? Math.min(barra.pagina || 1, paginas) : 1;
        if (barra) {
            barra.chave = chave;
            barra.pagina = pagina;
            pager?.montar(barra, pagina, paginas, destino => { barra.pagina = destino; render(); });
        }
        const visiveis = pager ? lista.slice((pagina - 1) * pager.porPagina, pagina * pager.porPagina) : lista;
        campo('lista').innerHTML = visiveis.length ? visiveis.map(item => {
            const attrs = `data-dt-id="${esc(item.r.id)}"`;
            const olho = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
            const marcarPago = item.s.status === 'A pagar' ? botao('Marcar como pago','marcarPago','outline-success btn-sm',attrs + ' data-dt-gravar') : '';
            return `<tr>${linha(item).slice(0, -1).map(c => `<td>${esc(c)}</td>`).join('')}<td>${esc(item.s.status)}${marcarPago ? `<div class="mt-1">${marcarPago}</div>` : ''}</td><td><div class="d-flex flex-wrap gap-1">${botao(olho,'verHistorico','outline-secondary btn-sm',attrs + ' aria-label="Ver histórico de pagamentos" title="Ver histórico de pagamentos" aria-haspopup="dialog"')}${botao('Pagamentos','pagamentos','outline-primary btn-sm',attrs)}${botao('Editar','editar','outline-secondary btn-sm',attrs)}${botao('Excluir','excluir','outline-danger btn-sm',attrs + ' data-dt-gravar')}</div></td></tr>`;
        }).join('') : `<tr><td colspan="12" class="text-muted">${pronto ? 'Nenhum lançamento encontrado.' : 'Lançamentos indisponíveis.'}</td></tr>`;
        renderHistorico();
        renderPagamento();
        painel().querySelectorAll('[data-dt-gravar]').forEach(b => { b.disabled = !podeGravar(); });
        painel().querySelectorAll('[data-dt-acao="pdf"], [data-dt-acao="excel"]').forEach(b => { b.disabled = !lista.length; });
        return mostrarNovo;
    }
    function renderHistorico() {
        const dialogo = campo('painelHistorico');
        if (!dialogo?.open) return;
        const r = pronto && dados.registros.find(r => r.id === historico);
        if (!r) { dialogo.close(); return; }
        campo('historicoConsulta').innerHTML = linhasHistorico(r.pagamentos).map(p =>
            `<li class="list-group-item">${esc(dataBR(p.data))} — ${p.tipo} — ${brl(p.valor)}</li>`
        ).join('') || '<li class="list-group-item text-muted">Nenhum pagamento registrado</li>';
    }
    function abrirHistorico(r) {
        const dialogo = campo('painelHistorico');
        historico = r.id;
        if (!dialogo.open) dialogo.showModal();
        renderHistorico();
    }
    function renderPagamento() {
        const r = pronto && dados.registros.find(r => r.id === pagamento);
        campo('painelPagamento').hidden = !r;
        if (!r) return;
        const s = calcular(r);
        campo('tituloPagamento').textContent = `Pagamentos — ${r.nome} · ${r.placa}`;
        campo('resumoPagamento').textContent = `Total ${brl(s.total)} · Já pago ${brl(s.adiantado + s.final)} · Saldo ${brl(s.saldo)}`;
        campo('tipo').options[1].disabled = !s.encerrado || s.saldo <= 0;
        campo('dataPg').max = hojeLocal();
        if (campo('tipo').value === 'final' && campo('tipo').options[1].disabled) {
            campo('tipo').value = 'adiantamento';
            campo('valorPg').value = '';
        }
        tipoPagamento(s, r);
        campo('historico').innerHTML = r.pagamentos.length ? r.pagamentos.slice().sort((a,b) => a.data.localeCompare(b.data)).map(p => `<li class="list-group-item d-flex justify-content-between align-items-center gap-2"><span>${esc(dataBR(p.data))} · ${p.tipo === 'final' ? 'Pagamento final' : 'Adiantamento'} · ${brl(p.valor)}</span>${botao('Remover','removerPagamento','outline-danger btn-sm',`data-dt-gravar data-dt-pg="${esc(p.id)}"`)}</li>`).join('') : '<li class="list-group-item text-muted">Nenhum pagamento registrado.</li>';
    }
    function tipoPagamento(s, r) {
        const final = valor('tipo') === 'final';
        campo('dataPg').min = final ? r.fim : '';
        campo('valorPg').readOnly = final;
        if (final) campo('valorPg').value = numero.format(s.saldo / 100);
    }
    function onInput(e) {
        const id = e.target.id;
        if (id === 'dt_cpf') root.mascaraCPF?.(e.target);
        if (id === 'dt_tel') root.mascaraTelefone?.(e.target);
        if (id === 'dt_busca') render();
        if (['dt_inicio','dt_fim','dt_diaria'].includes(id)) previa();
    }
    function preencherMotorista() {
        const m = motoristas().find(m => chaveMotorista(m) === valor('origem'));
        campo('nome').readOnly = !!m;
        campo('nome').value = m?.motNome || '';
        campo('cpf').value = m?.motCpf || '';
        campo('tel').value = m?.motTel || '';
        root.mascaraCPF?.(campo('cpf'));
        root.mascaraTelefone?.(campo('tel'));
        if (!m) campo('nome').focus();
    }
    function onChange(e) {
        if (['dt_padrao','dt_diaria','dt_valorPg'].includes(e.target.id) && e.target.value.trim()) {
            const c = centavos(e.target.value);
            if (Number.isSafeInteger(c)) e.target.value = brl(c);
        }
        if (e.target.id === 'dt_origem') preencherMotorista();
        if (e.target.id === 'dt_status') render();
        if (e.target.id === 'dt_tipo') {
            const r = dados.registros.find(r => r.id === pagamento);
            if (!r) return;
            campo('valorPg').value = '';
            tipoPagamento(calcular(r), r);
        }
    }
    function onSubmit(e) {
        e.preventDefault();
        if (!podeGravar()) return;
        if (e.target.id === 'dt_formPadrao') {
            const c = valor('padrao') ? centavos(valor('padrao')) : 0;
            gravar({tipo:'padrao', valor:c}, c ? 'Valor diário padrão salvo.' : 'Valor diário padrão removido.', () => {
                campo('padrao').value = c ? numero.format(c / 100) : '';
                if (!edicao && !valor('nome')) { campo('diaria').value = campo('padrao').value; previa(); }
            });
        } else if (e.target.id === 'dt_form') {
            const r = lerForm();
            const placa = placas().find(p => placaChave(p) === placaChave(r.placa));
            if (!placa && (!edicao || edicao.placa !== r.placa)) return aviso('Selecione uma placa do cadastro de veículos.', true);
            r.placa = placa || r.placa;
            gravar({tipo:'salvar', id:edicao?.id || idNovo(), rev:edicao?.rev, edicao:!!edicao, registro:r}, 'Lançamento salvo.', limparForm);
        } else if (e.target.id === 'dt_formPagamento') {
            const r = dados.registros.find(r => r.id === pagamento);
            if (!r) return;
            gravar({tipo:'pagamento', id:r.id, rev:r.rev, pagamento:{id:idNovo(), tipo:valor('tipo'), data:valor('dataPg'), valor:centavos(valor('valorPg'))}}, 'Pagamento registrado.', () => {
                campo('formPagamento').reset();
                campo('dataPg').value = hojeLocal();
            });
        }
    }
    function editar(r) {
        edicao = r;
        atualizarCadastros();
        if (r.motoristaId && !Array.from(campo('origem').options).some(o => o.value === r.motoristaId)) campo('origem').add(new Option('Cadastro anterior (dados do lançamento)', r.motoristaId));
        campo('origem').value = r.motoristaId;
        campo('nome').readOnly = !!r.motoristaId && motoristas().some(m => chaveMotorista(m) === r.motoristaId);
        ['nome','cpf','tel','placa','inicio','fim','obs'].forEach(k => { campo(k).value = r[k] || ''; });
        campo('diaria').value = numero.format(r.valor / 100);
        campo('titulo').textContent = 'Editar lançamento';
        aviso('');
        previa();
        campo('form').scrollIntoView({block:'start'});
        campo('origem').focus({preventScroll:true});
    }
    function onClick(e) {
        const b = e.target.closest('[data-dt-acao]');
        if (!b || !permitido() || ocupado) return;
        const a = b.dataset.dtAcao, r = dados.registros.find(r => r.id === (b.dataset.dtId || pagamento));
        if (a === 'cancelar') { limparForm(); aviso(''); }
        else if (a === 'fecharPagamento') { pagamento = null; renderPagamento(); }
        else if (a === 'fecharHistorico') campo('painelHistorico').close();
        else if (a === 'excel' || a === 'pdf') exportar(a);
        else if (r && pronto) {
            if (a === 'verHistorico') abrirHistorico(r);
            if (a === 'editar') editar(r);
            if (a === 'pagamentos') {
                pagamento = r.id;
                campo('formPagamento').reset();
                campo('dataPg').value = hojeLocal();
                render();
                campo('tituloPagamento').focus();
            }
            if (a === 'marcarPago' && podeGravar()) {
                const hoje = hojeLocal();
                const s = calcular(r, hoje);
                if (s.status === 'A pagar' && root.confirm(`Registrar ${brl(s.saldo)} como pagamento final das diárias de ${r.nome} (${r.placa}) em ${dataBR(hoje)}?`)) {
                    gravar({tipo:'pagamento', id:r.id, rev:r.rev, pagamento:{id:idNovo(), tipo:'final', data:hoje, valor:s.saldo}}, 'Pagamento final registrado.', undefined, 'avisoLista');
                }
            }
            if (a === 'excluir' && podeGravar() && root.confirm(`Excluir as diárias de ${r.nome} e todo o histórico de pagamentos deste lançamento?`)) {
                gravar({tipo:'excluir',id:r.id,rev:r.rev}, 'Lançamento excluído.', () => { if (edicao?.id === r.id) limparForm(); if (pagamento === r.id) pagamento = null; });
            }
            if (a === 'removerPagamento' && podeGravar() && root.confirm('Remover este pagamento e recalcular o saldo?')) {
                gravar({tipo:'removerPagamento',id:r.id,rev:r.rev,pagamentoId:b.dataset.dtPg}, 'Pagamento removido.');
            }
        }
    }
    function exportar(tipo) {
        const itens = filtrados();
        if (!pronto || !itens.length) return;
        try {
            const nome = 'diarias-motoristas-terceiros-' + hojeLocal();
            if (tipo === 'excel') {
                const x = root.XLSX;
                const livro = x.utils.book_new();
                const aba = x.utils.aoa_to_sheet([colunas, ...itens.map(item => linha(item, c => c / 100))]);
                for (let i = 1; i <= itens.length; i++) for (let j = 5; j <= 9; j++) aba[x.utils.encode_cell({r:i,c:j})].z = '"R$" #,##0.00';
                aba['!cols'] = [30,12,13,13,8,14,14,17,17,14,16].map(wch => ({wch}));
                x.utils.book_append_sheet(livro, aba, 'Diárias');
                x.writeFile(livro, nome + '.xlsx');
            } else {
                const pdf = new root.jspdf.jsPDF({orientation:'landscape'});
                pdf.text('Diárias de motoristas terceiros', 14, 16);
                pdf.setFontSize(10);
                pdf.text(`Posição em ${dataBR(hojeLocal())} | ${itens.length} lançamento(s)`, 14, 23);
                pdf.autoTable({head:[colunas], body:itens.map(item => linha(item)), startY:28, styles:{fontSize:8}});
                pdf.save(nome + '.pdf');
            }
            aviso('');
        } catch (_) { aviso('Não foi possível exportar o arquivo. Recarregue a página e tente novamente.', true); }
    }
    function abrir() {
        if (!painel() || !permitido()) return;
        if (!campo('form')) montar();
        atualizarCadastros();
        escutar();
        previa();
        render();
    }
    let uid = auth.currentUser?.uid || '', ultimoDia = hojeLocal();
    auth.onAuthStateChanged(user => {
        const prox = user?.uid || '';
        if (prox === uid && prox) return;
        uid = prox;
        sessao++;
        cancelarEscuta?.();
        cancelarEscuta = null;
        dados = {registros:[], padrao:0};
        pronto = ocupado = false;
        erroLeitura = '';
        edicao = pagamento = historico = null;
        campo('painelHistorico')?.close();
        if (painel()) painel().replaceChildren();
    });
    root.setInterval(() => {
        const diaAtual = hojeLocal();
        if (diaAtual === ultimoDia) return;
        ultimoDia = diaAtual;
        if (painel()?.hidden === false && permitido() && campo('form')) { previa(); render(); }
        if (pronto) atualizarGestao();
    }, 30000);
    function custos() {
        if (!podeLerCustos() || auth.currentUser.uid !== uid) return [];
        if (!erroLeitura) escutar();
        return pronto ? custosEncerrados(dados.registros) : [];
    }
    root.FMDiariasTerceiros = {abrir, custos};
})(typeof window === 'undefined' ? globalThis : window);
