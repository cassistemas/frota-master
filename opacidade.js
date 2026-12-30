(function (root) {
    'use strict';

    const MODULO = 'opacidade';
    const DIA = 86400000;
    const STATUS = {
        vigente: ['Vigente', 'success'],
        vencer: ['A vencer', 'warning'],
        vencido: ['Vencido', 'danger'],
        reprovado: ['Reprovado', 'danger']
    };
    const el = id => document.getElementById(id);
    const placa = valor => String(valor || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const esc = valor => String(valor ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const dataBR = valor => typeof valor === 'string' && valor ? valor.split('-').reverse().join('/') : '—';
    const hoje = () => {
        const d = new Date();
        return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
    };
    const dia = valor => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(valor || '')) return NaN;
        const ms = Date.parse(valor + 'T00:00:00Z');
        return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === valor ? ms / DIA : NaN;
    };
    function dataDigitada(valor) {
        const texto = valor.trim();
        const partes = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(texto) || /^(\d{2})(\d{2})(\d{4})$/.exec(texto);
        if (!partes || partes[3] === '0000') return '';
        const iso = `${partes[3]}-${partes[2]}-${partes[1]}`;
        return Number.isFinite(dia(iso)) ? iso : '';
    }
    function calcularVencimento(data, prazo) {
        if (!/^\d+$/.test(prazo)) return '';
        const dias = Number(prazo);
        const vencimento = dia(data) + dias;
        if (!Number.isSafeInteger(dias) || dias < 1 || !Number.isFinite(vencimento) || vencimento > dia('9999-12-31')) return '';
        return new Date(vencimento * DIA).toISOString().slice(0, 10);
    }
    const comparar = (a, b) => String(b.dataTeste || '').localeCompare(String(a.dataTeste || '')) ||
        String(b.criadoEm || '').localeCompare(String(a.criadoEm || '')) || String(b._rid || '').localeCompare(String(a._rid || ''));
    const dados = () => typeof db === 'undefined' ? {} : db;
    const testes = () => Array.isArray(dados()[MODULO]) ? dados()[MODULO] : [];
    const veiculos = () => Array.isArray(dados().veiculos) ? dados().veiculos.filter(v => v && placa(v.vplaca)) : [];
    const ativo = v => String(v.vstatus || '').trim().toUpperCase() !== 'VENDIDO';

    function situacao(teste, referencia = hoje()) {
        if (teste.resultado === 'reprovado') return 'reprovado';
        const dias = dia(teste.validade) - dia(referencia);
        if (dias < 0) return 'vencido';
        if (dias <= 30) return 'vencer';
        return 'vigente';
    }

    function alertas(registros, frota, referencia = hoje()) {
        const vistos = new Set();
        return registros.slice().sort(comparar).filter(t => {
            const veiculo = veiculoDoTeste(t, frota);
            if (!veiculo || !ativo(veiculo)) return false;
            const chave = identificador(veiculo) || placa(veiculo.vplaca);
            if (vistos.has(chave)) return false;
            vistos.add(chave);
            return situacao(t, referencia) !== 'vigente';
        });
    }

    function validar(teste, frota, anterior, referencia = hoje()) {
        if (!teste.placa || (!frota.some(v => placa(v.vplaca) === placa(teste.placa)) && placa(anterior?.placa) !== placa(teste.placa))) return 'Selecione um veículo cadastrado.';
        if (!Number.isFinite(dia(teste.dataTeste)) || teste.dataTeste > referencia) return 'Informe uma data de teste válida, até hoje.';
        if (!['aprovado', 'reprovado'].includes(teste.resultado)) return 'Selecione o resultado do teste.';
        if (teste.resultado === 'aprovado' && !teste.validade) return 'Informe a validade do teste aprovado.';
        if (teste.validade && (!Number.isFinite(dia(teste.validade)) || teste.validade < teste.dataTeste)) return 'A validade não pode ser anterior à data do teste.';
        return '';
    }

    const dataSalvamento = t => String(t._alteradoEm || t.criadoEm || '');
    const compararSalvamento = (a, b) => dataSalvamento(a).localeCompare(dataSalvamento(b));

    function filtrar(registros, filtros, referencia = hoje(), ordem = comparar) {
        return registros.filter(t => (!filtros.placa || placa(t.placa).includes(placa(filtros.placa))) &&
            (!filtros.situacao || situacao(t, referencia) === filtros.situacao) &&
            (!filtros.inicio || t.dataTeste >= filtros.inicio) && (!filtros.fim || t.dataTeste <= filtros.fim)).sort(ordem);
    }

    const podeAcessar = () => typeof usuarioLogado !== 'undefined' && !!usuarioLogado &&
        (usuarioLogado.tipo === 'admin' || usuarioLogado.permissoes?.veiculos === true);
    const identificador = v => String(v?._rid || v?.id || '');
    const veiculoDoTeste = (t, frota) => (t.veiculoId ? frota.find(v => identificador(v) === t.veiculoId) : null) ||
        frota.find(v => placa(v.vplaca) === placa(t.placa));
    const placaAtual = t => veiculoDoTeste(t, veiculos())?.vplaca || t.placa;
    const campos = ['placa', 'dataTeste', 'resultado', 'validade', 'laudo', 'empresa', 'medicao', 'observacoes'];
    const campo = chave => el('fmOp-' + chave);
    const camposFiltro = ['fPlaca', 'fSituacao', 'fInicio', 'fFim'];
    const limparFiltros = () => camposFiltro.forEach(chave => { campo(chave).value = ''; });
    // null acompanha a última página, inclusive se o histórico ainda estiver carregando.
    let pagina = null, edicao = null, salvando = false, falhaLeitura = false;

    function entradaData(chave, rotulo, ajuda, obrigatoria = false) {
        return `<label for="fmOp-${chave}" class="form-label">${rotulo}</label>
          <div class="input-group"><input type="text" id="fmOp-${chave}" class="form-control" inputmode="numeric" placeholder="DD/MM/AAAA" autocomplete="off" aria-describedby="fmOp-${ajuda}"${obrigatoria ? ' required' : ''} data-enter-ignore>
          <button type="button" id="fmOp-botao-${chave}" class="btn btn-outline-secondary" aria-label="Abrir calendário: ${rotulo}" aria-controls="fmOp-cal-${chave}" aria-expanded="false">Calendário</button></div>
          <input type="date" id="fmOp-cal-${chave}" class="form-control mt-1" aria-label="${rotulo} pelo calendário" data-enter-ignore hidden disabled>`;
    }

    function montar() {
        const painel = el('fmPainelOpacidade');
        if (el('fmOp-form')) return;
        painel.innerHTML = `
          <form id="fmOp-form" class="glass-container">
            <h4 id="fmTituloOpacidade">Controle de Opacidade</h4>
            <fieldset id="fmOp-campos" class="fm-op-grade" disabled>
              <div class="fm-op-linha fm-op-linha-teste">
                <div><label for="fmOp-placa" class="form-label">Veículo pela placa</label><select id="fmOp-placa" class="form-select" required></select></div>
                <div>${entradaData('dataTeste', 'Data do teste', 'formatoData', true)}<div id="fmOp-formatoData" class="form-text">Digite com ou sem barras.</div></div>
                <div><label for="fmOp-resultado" class="form-label">Resultado</label><select id="fmOp-resultado" class="form-select" required><option value="">Selecione</option><option value="aprovado">Aprovado</option><option value="reprovado">Reprovado</option></select></div>
                <div><label for="fmOp-prazo" class="form-label">Validade em dias (opcional)</label><input type="text" id="fmOp-prazo" class="form-control" inputmode="numeric" placeholder="Ex.: 30" autocomplete="off" aria-describedby="fmOp-ajudaPrazo" data-enter-ignore><div id="fmOp-ajudaPrazo" class="form-text">Contados a partir da data do teste.</div></div>
                <div>${entradaData('validade', 'Data de vencimento', 'ajudaValidade')}<div id="fmOp-ajudaValidade" class="form-text" aria-live="polite">Deixe o prazo em branco para informar a data manualmente.</div></div>
              </div>
              <div class="fm-op-linha fm-op-linha-laudo">
                <div><label for="fmOp-laudo" class="form-label">Número do laudo</label><input id="fmOp-laudo" class="form-control" maxlength="100"></div>
                <div><label for="fmOp-empresa" class="form-label">Empresa responsável</label><input id="fmOp-empresa" class="form-control" maxlength="150"></div>
                <div><label for="fmOp-medicao" class="form-label">Valor medido (com unidade)</label><input id="fmOp-medicao" class="form-control" maxlength="80"></div>
                <div><label for="fmOp-observacoes" class="form-label">Observações</label><textarea id="fmOp-observacoes" class="form-control" rows="2" maxlength="1000"></textarea></div>
              </div>
              <div class="d-flex flex-wrap gap-2 align-items-center justify-content-end">
                <div id="fmOp-retorno" class="me-auto" role="status" aria-atomic="true"></div>
                <button type="button" id="fmOp-cancelar" class="btn btn-outline-secondary">Cancelar</button><button id="fmOp-salvar" class="btn btn-primary" type="submit">Salvar</button>
              </div>
            </fieldset>
          </form>
          <div class="glass-container">
            <h5>Alertas de opacidade</h5><p class="small text-muted">Consideram o último teste de cada veículo ativo, com aviso até 30 dias antes do vencimento.</p>
            <div id="fmOp-alertas"></div>
          </div>
          <div class="glass-container">
            <h5>Histórico de testes</h5>
            <div class="row g-2 mb-3 align-items-end">
              <div class="col-sm"><label for="fmOp-fPlaca" class="form-label">Placa</label><input id="fmOp-fPlaca" class="form-control"></div>
              <div class="col-sm"><label for="fmOp-fSituacao" class="form-label">Situação</label><select id="fmOp-fSituacao" class="form-select"><option value="">Todas</option>${Object.entries(STATUS).map(([v, [nome]]) => `<option value="${v}">${nome}</option>`).join('')}</select></div>
              <div class="col-sm"><label for="fmOp-fInicio" class="form-label">Testes a partir de</label><input id="fmOp-fInicio" type="date" class="form-control"></div>
              <div class="col-sm"><label for="fmOp-fFim" class="form-label">Testes até</label><input id="fmOp-fFim" type="date" class="form-control"></div>
              <div class="col-sm-auto"><button id="fmOp-limpar" type="button" class="btn btn-outline-secondary">Limpar filtros</button></div>
            </div>
            <div class="table-responsive"><table class="table table-striped align-middle"><thead><tr><th>Placa</th><th>Data do teste</th><th>Validade</th><th>Resultado</th><th>Situação</th><th>Laudo</th><th>Empresa</th><th>Valor medido</th><th>Observações</th><th>Ações</th></tr></thead><tbody id="fmOp-lista"></tbody></table></div>
            <nav id="fmOp-paginacao" class="pro-pager" aria-label="Paginação do histórico de opacidade"></nav>
          </div>`;
        campo('form').addEventListener('submit', salvar);
        // Campos obrigatórios inválidos impedem o evento submit no navegador.
        campo('form').addEventListener('invalid', () => {
            mensagem('Teste não salvo. Confira os campos obrigatórios destacados no formulário.', 'danger');
        }, true);
        campo('cancelar').addEventListener('click', () => { limpar(); mensagem(''); });
        campo('resultado').addEventListener('change', atualizarValidade);
        ['dataTeste', 'prazo', 'validade'].forEach(chave => {
            const input = campo(chave);
            input.addEventListener('input', atualizarValidade);
            input.addEventListener('keydown', evento => {
                if (evento.key === 'Enter' && !evento.isComposing) evento.preventDefault();
            });
        });
        ['dataTeste', 'validade'].forEach(chave => {
            const input = campo(chave);
            const calendario = campo('cal-' + chave);
            const botao = campo('botao-' + chave);
            input.addEventListener('blur', () => {
                const data = dataDigitada(input.value);
                if (data) input.value = dataBR(data);
            });
            botao.addEventListener('click', () => {
                if (!calendario.hidden) { fecharCalendario(chave); return; }
                calendario.value = dataDigitada(input.value);
                calendario.hidden = false;
                calendario.disabled = false;
                botao.setAttribute('aria-expanded', 'true');
                calendario.focus();
                try { calendario.showPicker?.(); } catch { /* O seletor nativo continua disponível no campo. */ }
            });
            calendario.addEventListener('change', () => {
                if (!calendario.value) return;
                input.value = dataBR(calendario.value);
                fecharCalendario(chave);
                atualizarValidade();
                input.focus();
            });
            calendario.addEventListener('keydown', evento => {
                if (evento.key === 'Enter' && !evento.isComposing) evento.preventDefault();
            });
        });
        [...camposFiltro, 'placa', 'resultado'].forEach(chave => campo(chave).setAttribute('data-enter-ignore', ''));
        camposFiltro.forEach(chave => campo(chave).addEventListener('input', () => { pagina = 1; render(); }));
        campo('limpar').addEventListener('click', () => { limparFiltros(); pagina = null; render(); });
        campo('lista').addEventListener('click', evento => {
            const botao = evento.target.closest('button[data-id]');
            if (!botao || !pronto() || salvando) return;
            const teste = testes().find(t => t._rid === botao.dataset.id);
            if (!teste) return;
            if (botao.dataset.acao === 'editar') editar(teste);
            if (botao.dataset.acao === 'excluir' && root.confirm(`Excluir o teste de ${placaAtual(teste)} em ${dataBR(teste.dataTeste)}?`)) gravar('excluir', teste);
        });
    }

    const aberta = () => el('fmPainelOpacidade')?.hidden === false;
    const carregado = () => !!root.fmModuloCarregado?.(MODULO);
    const pronto = () => podeAcessar() && !falhaLeitura && carregado() && root.fmModuloCarregado?.('veiculos');
    function mensagem(texto, tom = 'info') {
        const retorno = campo('retorno');
        retorno.className = texto ? `me-auto alert alert-${tom} py-2 px-3 mb-0` : 'me-auto';
        retorno.textContent = texto;
    }
    function avisarGravacao(texto, tom) {
        mensagem(texto, tom);
        const cor = { info: '#0d6efd', success: '#198754', danger: '#dc3545' }[tom];
        if (typeof statusNuvem === 'function') statusNuvem(texto, cor);
    }
    function abrir() {
        if (!podeAcessar()) return;
        const painel = el('fmPainelOpacidade');
        montar();
        painel.hidden = false;
        limparFiltros();
        pagina = null;
        el('fmCadastroVeiculos').classList.add('hidden');
        fmAbaCadastros('veiculos', 'listaVeiculos');
        render();
        el('fmAbasCadastro-veiculos')?.querySelector('[aria-pressed="true"]')?.focus();
    }
    function fechar() {
        el('fmPainelOpacidade').hidden = true;
        el('fmCadastroVeiculos').classList.remove('hidden');
    }
    function fecharCalendario(chave) {
        const calendario = campo('cal-' + chave);
        calendario.hidden = true;
        calendario.disabled = true;
        campo('botao-' + chave).setAttribute('aria-expanded', 'false');
    }
    function atualizarValidade() {
        const prazo = campo('prazo').value.trim();
        const validade = campo('validade');
        const calculada = prazo !== '';
        campo('cal-dataTeste').max = hoje();
        campo('cal-validade').min = dataDigitada(campo('dataTeste').value);
        campo('botao-validade').disabled = calculada;
        if (calculada) {
            fecharCalendario('validade');
            const vencimento = calcularVencimento(dataDigitada(campo('dataTeste').value), prazo);
            validade.value = vencimento ? dataBR(vencimento) : '';
        } else if (validade.readOnly) {
            validade.value = '';
        }
        validade.readOnly = calculada;
        validade.required = !calculada && campo('resultado').value === 'aprovado';
        const ajuda = campo('ajudaValidade');
        const texto = calculada ? (validade.value ? `Vencimento calculado: ${validade.value}.` : 'Informe uma data do teste válida e um prazo em dias corridos.') :
            'Deixe o prazo em branco para informar a data manualmente.';
        if (ajuda.textContent !== texto) ajuda.textContent = texto;
    }
    function preencherPlacas(selecionada = campo('placa').value) {
        const opcoes = new Map(veiculos().map(v => [placa(v.vplaca), `${v.vplaca}${v.vmodelo ? ' — ' + v.vmodelo : ''}${ativo(v) ? '' : ' (inativo)'}`]));
        if (selecionada && !opcoes.has(selecionada)) opcoes.set(selecionada, selecionada + ' (fora do cadastro)');
        const html = '<option value="">Selecione a placa</option>' + Array.from(opcoes).sort(([a], [b]) => a.localeCompare(b)).map(([chave, nome]) => `<option value="${chave}">${esc(nome)}</option>`).join('');
        if (campo('placa').innerHTML !== html) campo('placa').innerHTML = html;
        campo('placa').value = selecionada;
    }
    function limpar() {
        edicao = null;
        campo('form').reset();
        ['dataTeste', 'validade'].forEach(fecharCalendario);
        atualizarValidade();
    }
    function editar(teste) {
        edicao = teste;
        ['dataTeste', 'validade'].forEach(fecharCalendario);
        preencherPlacas(placa(placaAtual(teste)));
        campo('prazo').value = '';
        campo('validade').readOnly = false;
        campos.filter(c => c !== 'placa').forEach(c => {
            campo(c).value = (c === 'dataTeste' || c === 'validade') && teste[c] ? dataBR(teste[c]) : teste[c] || '';
        });
        atualizarValidade();
        mensagem('Editando o teste de ' + placaAtual(teste) + '.');
        campo('placa').focus();
    }
    function textoAlerta(t, referencia) {
        const status = situacao(t, referencia);
        const info = status === 'reprovado' ? 'Reprovado — providencie um novo teste' :
            `${STATUS[status][0]} — validade: ${esc(dataBR(t.validade))}`;
        return `<div class="alerta-item ${status === 'vencer' ? 'alerta-atencao' : 'alerta-vencido'}"><b>${esc(placaAtual(t))}</b> · Opacidade: ${info}</div>`;
    }
    function marcarAlertas(lista) {
        if (!pronto()) return;
        const referencia = hoje();
        alertas(testes(), veiculos(), referencia).forEach(t => lista.push(textoAlerta(t, referencia)));
    }
    function historicoFiltrado(referencia, ordem = comparar) {
        const filtros = Object.fromEntries(['placa', 'situacao', 'inicio', 'fim'].map((c, i) => [c, campo(camposFiltro[i]).value]));
        const porId = new Map(veiculos().filter(identificador).map(v => [identificador(v), v.vplaca]));
        return filtrar(testes().map(t => ({...t, placa: porId.get(t.veiculoId) || t.placa})), filtros, referencia, ordem);
    }
    function linhasParaImpressao() {
        if (!aberta() || !campo('form') || !pronto()) return [];
        const referencia = hoje();
        return historicoFiltrado(referencia).map(t => [t.placa, dataBR(t.dataTeste), dataBR(t.validade),
            t.resultado === 'aprovado' ? 'Aprovado' : 'Reprovado', STATUS[situacao(t, referencia)][0],
            ...['laudo', 'empresa', 'medicao', 'observacoes'].map(c => t[c] || '—')]);
    }
    function render() {
        if (!aberta() || !el('fmOp-form')) return;
        preencherPlacas();
        atualizarValidade();
        const habilitado = pronto() && !salvando;
        campo('campos').disabled = !habilitado;
        const referencia = hoje();
        const avisos = [];
        marcarAlertas(avisos);
        campo('alertas').innerHTML = avisos.join('') || (falhaLeitura ? 'Não foi possível carregar os alertas.' :
            pronto() ? 'Nenhum alerta de opacidade.' : 'Carregando os testes e os veículos…');
        const lista = historicoFiltrado(referencia, compararSalvamento);
        const { porPagina, renderizarBarra } = root.FMPaginacaoUniversal;
        const paginas = Math.max(1, Math.ceil(lista.length / porPagina));
        if (pagina !== null) pagina = Math.max(1, Math.min(pagina, paginas));
        const atual = pagina ?? paginas;
        const desabilitado = habilitado ? '' : ' disabled';
        campo('lista').innerHTML = lista.slice((atual - 1) * porPagina, atual * porPagina).map(t => {
            const [nome, cor] = STATUS[situacao(t, referencia)];
            return `<tr><td>${esc(t.placa)}</td><td>${esc(dataBR(t.dataTeste))}</td><td>${esc(dataBR(t.validade))}</td><td>${t.resultado === 'aprovado' ? 'Aprovado' : 'Reprovado'}</td><td><span class="badge bg-${cor}${cor === 'warning' ? ' text-dark' : ''}">${nome}</span></td>${['laudo', 'empresa', 'medicao', 'observacoes'].map(c => `<td>${esc(t[c] || '—')}</td>`).join('')}<td><div class="d-flex gap-1"><button type="button" class="btn btn-sm btn-outline-primary" data-acao="editar" data-id="${esc(t._rid)}"${desabilitado}>Editar</button><button type="button" class="btn btn-sm btn-outline-danger" data-acao="excluir" data-id="${esc(t._rid)}"${desabilitado}>Excluir</button></div></td></tr>`;
        }).join('') || `<tr><td colspan="10">${falhaLeitura ? 'Não foi possível carregar os testes.' : pronto() ? 'Nenhum teste encontrado.' : 'Carregando…'}</td></tr>`;
        renderizarBarra(campo('paginacao'), lista.length, atual, destino => {
            pagina = destino === paginas ? null : destino;
            render();
        });
    }
    function salvamentoDados(operacao, teste) {
        const ref = dbCloud.collection('frota').doc(MODULO);
        return dbCloud.runTransaction(async tx => {
            const doc = await tx.get(ref);
            const remotos = doc.exists ? doc.data()?.dados : [];
            if (remotos != null && !Array.isArray(remotos)) throw new Error('O histórico no banco não está no formato esperado.');
            const lista = (remotos || []).slice();
            const agora = new Date().toISOString();
            if (operacao === 'incluir') lista.push({...teste, criadoEm: agora, _alteradoEm: agora});
            else {
                const i = lista.findIndex(t => t._rid === teste._rid);
                if (i < 0 || lista[i]._alteradoEm !== teste._alteradoEm) throw new Error('Este teste mudou em outro acesso. Confira o histórico e tente novamente.');
                const [anterior] = lista.splice(i, 1);
                if (operacao !== 'excluir') lista.push({...anterior, ...teste, _alteradoEm: agora});
            }
            tx.set(ref, {dados: lista, atualizadoEm: agora}, {merge: true});
            return lista;
        });
    }
    async function gravar(operacao, teste) {
        if (!pronto() || salvando) return;
        const sessao = usuarioLogado;
        const antes = testes();
        salvando = true;
        if (operacao === 'excluir') mensagem('Excluindo teste…');
        else avisarGravacao('Salvando teste de opacidade no banco…', 'info');
        render();
        let retorno, falhou = false;
        try {
            let lista;
            try {
                lista = await salvamentoDados(operacao, teste);
            } catch (erro) {
                if (usuarioLogado !== sessao || !campo('form')) return;
                console.error('Opacidade:', erro);
                falhou = true;
                const acao = operacao === 'excluir' ? 'excluir' : 'salvar';
                const detalhe = erro?.code === 'permission-denied' ? 'Sem permissão no banco.' :
                    (erro?.code ? 'Verifique a conexão e tente novamente.' : (erro?.message || 'Tente novamente.'));
                retorno = `Não foi possível ${acao} o teste de opacidade. ${detalhe}`;
            }
            if (usuarioLogado !== sessao || !campo('form')) return;
            if (!falhou) {
                if (testes() === antes) dados()[MODULO] = lista;
                if (operacao !== 'excluir') {
                    // Não deixe um filtro anterior esconder o teste que acabou de ser salvo.
                    if (!historicoFiltrado(hoje()).some(t => t._rid === teste._rid)) limparFiltros();
                    pagina = null;
                    lembrarEntrada();
                }
                if (operacao !== 'excluir' || edicao?._rid === teste._rid) limpar();
                retorno = operacao === 'excluir' ? 'Teste excluído.' : 'Teste de opacidade salvo com sucesso.';
            }
        } finally {
            salvando = false;
            render();
        }
        const tom = falhou ? 'danger' : 'success';
        if (operacao === 'excluir') mensagem(retorno, tom);
        else avisarGravacao(retorno, tom);
    }
    function salvar(evento) {
        evento.preventDefault();
        if (!pronto() || salvando) return;
        const teste = Object.fromEntries(campos.map(c => [c, campo(c).value.trim()]));
        teste.dataTeste = dataDigitada(teste.dataTeste);
        const referencia = hoje();
        if (!teste.dataTeste || teste.dataTeste > referencia) {
            mensagem('Informe uma data de teste válida, até hoje, no formato DD/MM/AAAA.', 'danger');
            campo('dataTeste').focus();
            return;
        }
        const prazo = campo('prazo').value.trim();
        if (prazo) {
            teste.validade = calcularVencimento(teste.dataTeste, prazo);
            if (!teste.validade) {
                mensagem('Informe um número inteiro positivo de dias que gere uma data de vencimento válida.', 'danger');
                campo('prazo').focus();
                return;
            }
        } else if (teste.validade) {
            teste.validade = dataDigitada(teste.validade);
            if (!teste.validade) {
                mensagem('Informe uma data de vencimento válida no formato DD/MM/AAAA.', 'danger');
                campo('validade').focus();
                return;
            }
        }
        const frota = veiculos();
        const v = frota.find(v => placa(v.vplaca) === teste.placa);
        const placaOriginal = edicao && teste.placa === placa(edicao.placa);
        if (v) teste.placa = v.vplaca;
        else if (placaOriginal) teste.placa = edicao.placa;
        teste.veiculoId = v ? identificador(v) : (placaOriginal ? edicao.veiculoId || '' : '');
        const erro = validar(teste, frota, edicao);
        if (erro) { mensagem(erro, 'danger'); return; }
        const agora = new Date().toISOString();
        gravar(edicao ? 'editar' : 'incluir', {...teste, _rid: edicao?._rid || fmNovoRegistroId(),
            criadoEm: edicao?.criadoEm || agora, _alteradoEm: edicao ? edicao._alteradoEm : agora});
    }
    function erroLeitura(erro) {
        const haviaFalha = falhaLeitura;
        falhaLeitura = erro;
        if (aberta() && campo('retorno')) {
            if (erro) mensagem('Não foi possível ler os testes no banco. Atualize a página para tentar novamente.', 'danger');
            else if (haviaFalha) mensagem('');
            render();
        }
    }
    function limparSessao() {
        falhaLeitura = false;
        pagina = null;
        edicao = null;
        if (aberta()) fechar();
        const painel = el('fmPainelOpacidade');
        if (painel) painel.replaceChildren();
    }
    function chaveEntrada() {
        const uid = typeof auth !== 'undefined' && auth.currentUser?.uid;
        return uid ? 'fmOpacidadeEntrada:' + uid : '';
    }
    function lembrarEntrada() {
        try {
            const chave = chaveEntrada();
            if (chave) root.localStorage.setItem(chave, '1');
        } catch { /* A última página continua acessível sem armazenamento local. */ }
    }
    function restaurarEntrada() {
        if (!podeAcessar()) return;
        try {
            const chave = chaveEntrada();
            if (!chave || root.localStorage.getItem(chave) !== '1') return;
        } catch { return; }
        if (!root.FMPaginacaoUniversal && document.readyState === 'loading') {
            const sessao = usuarioLogado;
            document.addEventListener('DOMContentLoaded', () => {
                if (usuarioLogado === sessao) restaurarEntrada();
            }, { once: true });
            return;
        }
        const link = document.querySelector('.sidebar a[data-module="veiculos"]');
        if (!link || !el('fmPainelOpacidade') || !root.FMPaginacaoUniversal) return;
        navegar('veiculos', link);
        abrir();
    }
    root.FMOpacidade = { situacao, alertas, validar, filtrar, podeAcessar, aberta, abrir, fechar, render, linhasParaImpressao, marcarAlertas, erroLeitura, limparSessao, restaurarEntrada };
})(typeof window === 'undefined' ? globalThis : window);
